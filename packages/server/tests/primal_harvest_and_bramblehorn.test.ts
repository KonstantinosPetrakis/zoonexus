import { getChampionArchetype, ITEM_CATALOG_BY_ID, ITEM_MECHANICS_BY_ID } from '@zoonexus/content';
import {
  applyBramblehornShred,
  applyComputedChampionStats,
  applyDamage,
  BRAMBLEHORN_BUFF_ID,
  BRAMBLEHORN_SHOCKWAVE_COOLDOWN_SEC,
  BRAMBLEHORN_SHOCKWAVE_DAMAGE_MULT,
  BRAMBLEHORN_SHOCKWAVE_WINDUP_SEC,
  BRAMBLEHORN_SHRED_DEBUFF_ID,
  BRAMBLEHORN_SHRED_MAX_STACKS,
  BRAMBLEHORN_SHRED_RANGED_STACKS,
  BRAMBLEHORN_SHRED_SHOCKWAVE_STACKS,
  computeFullChampionStats,
  createGameWorld,
  GameEntity,
  GameEventBus,
  getMinionStatsAtGameTime,
  getStatusBadge,
  HarvestValleyMapProvider,
  hasStatusBadge,
  PRIMAL_HARVEST_DURATION_SECONDS,
  PRIMAL_HARVEST_MINION_BONUSES,
  RecentCombatTracker,
} from '@zoonexus/shared';
import { describe, expect, it, vi } from 'vitest';
import { EconomyManager } from '../src/economy/economy_manager';
import { JungleCampManager } from '../src/jungle/jungle_camp_manager';
import { MinionWaveSpawner } from '../src/minions/wave_spawner';
import { buildEntitySnapshots } from '../src/room/snapshot_builder';

describe('Primal Harvest Buff & Bramblehorn Mechanics', () => {
  const setupWorld = async () => {
    const world = createGameWorld();
    const provider = new HarvestValleyMapProvider();
    const map = await provider.loadMap('harvest_valley');
    const combatTracker = new RecentCombatTracker();
    const eventBus = new GameEventBus();
    const jungleManager = new JungleCampManager();
    jungleManager.initialize();

    let nextId = 100;
    const nextEntityId = () => nextId++;

    return { world, map, combatTracker, eventBus, jungleManager, nextEntityId };
  };

  it('triggers Bramblehorn aggro, resists CC, executes periodic shockwave AoE + shred, and lingers corpses on death', async () => {
    const { world, map, combatTracker, eventBus, jungleManager, nextEntityId } = await setupWorld();

    // Spawn all camps at 600s so Bramblehorn (initialSpawnSeconds = 600) is active
    jungleManager.step(world, 1.0, 600, nextEntityId, map, combatTracker, vi.fn());
    const bramblehorn = world.entities.find((e) => e.monster?.monsterType === 'vilemaw');
    expect(bramblehorn).toBeDefined();
    if (!bramblehorn || !bramblehorn.position || !bramblehorn.monster || !bramblehorn.health) return;

    const champ: GameEntity = {
      id: nextEntityId(),
      team: 'blue',
      position: { x: bramblehorn.position.x + 3.0, z: bramblehorn.position.z, yVisual: 0 },
      champion: { championId: 'kikicha' },
      health: { current: 2500, max: 2500 },
      stats: { attackDamage: 120, abilityPower: 0, armor: 80, magicResist: 40, moveSpeed: 340 },
      progression: { level: 11, currentXP: 0, targetXP: 1000 },
    };
    world.add(champ);

    // Apply CC to Bramblehorn before provoking: should be stripped by epic boss immunity
    bramblehorn.crowdControl = {
      type: 'charm',
      duration: 1.5,
      remainingDuration: 1.5,
      expiresAt: Date.now() + 1500,
      sourceEntityId: champ.id,
    };

    const aggroIds: number[] = [];
    const shockwaveStarts: number[] = [];
    const spellEvents: string[] = [];

    // Attack Bramblehorn to provoke the pit
    applyDamage(bramblehorn, { rawAmount: 100, type: 'physical' }, world, champ);

    jungleManager.step(world, 0.1, 601.1, nextEntityId, map, combatTracker, vi.fn(), undefined, undefined, {
      onMonsterAggro: (m) => aggroIds.push(m.id),
      onShockwaveStart: (m) => shockwaveStarts.push(m.id),
      onSpellEvent: (evt) => spellEvents.push(evt.type),
    });

    expect(aggroIds).toEqual([bramblehorn.id]);
    expect(shockwaveStarts).toEqual([bramblehorn.id]);
    expect(spellEvents).toContain('ground_aoe_start');
    expect(bramblehorn.crowdControl).toBeUndefined();

    // Advance past shockwave windup to detonate AoE
    const hpBeforeSlam = champ.health!.current;
    jungleManager.step(
      world,
      BRAMBLEHORN_SHOCKWAVE_WINDUP_SEC + 0.05,
      602,
      nextEntityId,
      map,
      combatTracker,
      vi.fn(),
      undefined,
      undefined,
      {
        onShockwaveStart: (m) => shockwaveStarts.push(m.id),
        onSpellEvent: (evt) => spellEvents.push(evt.type),
      }
    );

    const shredDebuff = champ.activeDebuffs?.find((d) => d.id === BRAMBLEHORN_SHRED_DEBUFF_ID);
    expect(shredDebuff?.value).toBe(BRAMBLEHORN_SHRED_SHOCKWAVE_STACKS);
    expect(champ.health!.current).toBeLessThan(hpBeforeSlam);
    expect(spellEvents).toContain('dash_impact');
    expect(bramblehorn.monster.shockwaveCooldownRemaining).toBe(BRAMBLEHORN_SHOCKWAVE_COOLDOWN_SEC);
    expect(
      (bramblehorn.autoAttack?.attackDamage ?? 120) * BRAMBLEHORN_SHOCKWAVE_DAMAGE_MULT
    ).toBeGreaterThan(120);

    // Kill Bramblehorn and verify corpse linger instead of instant world removal
    jungleManager.handleMonsterDeath(bramblehorn, champ, world, 603, eventBus, vi.fn());
    expect(bramblehorn.deathState?.isDead).toBe(true);
    expect(bramblehorn.deathState?.corpseDespawnRemainingSec).toBeCloseTo(1.9, 2);
    expect(world.entities).toContain(bramblehorn);
  });

  it('stacks and caps bramblehorn_shred in stat calculator and snapshots', () => {
    const target: GameEntity = {
      id: 1,
      team: 'blue',
      position: { x: 0, z: 0, yVisual: 0 },
      champion: { championId: 'kikicha' },
      progression: { level: 6, currentXP: 0, targetXP: 700 },
      health: { current: 1000, max: 1000 },
      stats: { attackDamage: 60, abilityPower: 0, armor: 80, magicResist: 50, moveSpeed: 340 },
    };

    const archetype = getChampionArchetype('kikicha');
    const baseComputed = computeFullChampionStats({
      entity: target,
      archetype,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });
    applyBramblehornShred(target, BRAMBLEHORN_SHRED_RANGED_STACKS, 50);
    expect(target.activeDebuffs?.find((d) => d.id === BRAMBLEHORN_SHRED_DEBUFF_ID)?.value).toBe(
      BRAMBLEHORN_SHRED_RANGED_STACKS
    );

    for (let i = 0; i < 10; i++) {
      applyBramblehornShred(target, BRAMBLEHORN_SHRED_SHOCKWAVE_STACKS, 50);
    }
    expect(target.activeDebuffs?.find((d) => d.id === BRAMBLEHORN_SHRED_DEBUFF_ID)?.value).toBe(
      BRAMBLEHORN_SHRED_MAX_STACKS
    );

    const shreddedComputed = computeFullChampionStats({
      entity: target,
      archetype,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });
    expect(shreddedComputed.armor).toBeCloseTo(baseComputed.armor - BRAMBLEHORN_SHRED_MAX_STACKS, 4);
    expect(shreddedComputed.magicResist).toBeCloseTo(
      baseComputed.magicResist - BRAMBLEHORN_SHRED_MAX_STACKS,
      4
    );

    const world = createGameWorld();
    world.add(target);
    const snap = buildEntitySnapshots(world, [], null, 100, Date.now())[0];
    expect(getStatusBadge(snap?.statusEffects, 'bramblehorn_shred')?.stacks).toBe(
      BRAMBLEHORN_SHRED_MAX_STACKS
    );
  });

  it('awards 180s Primal Harvest only to living allies and spawns empowered minions with bonus stats & snapshot flags', async () => {
    const { world, map, eventBus, nextEntityId } = await setupWorld();
    const economy = new EconomyManager();
    const onPrimalHarvestAwarded = vi.fn();
    economy.setItemHooks({ onPrimalHarvestAwarded });
    economy.initialize(world, eventBus, () => false, vi.fn());

    const livingKiller: GameEntity = {
      id: nextEntityId(),
      team: 'blue',
      position: { x: 0, z: 0, yVisual: 0 },
      champion: { championId: 'kikicha' },
      progression: { level: 9, currentXP: 0, targetXP: 1000 },
      health: { current: 1200, max: 1200 },
      stats: { attackDamage: 80, abilityPower: 0, armor: 40, magicResist: 35, moveSpeed: 340 },
      autoAttack: {
        attackRange: 9.9,
        attackDamage: 80,
        cooldownRemaining: 0,
        attackSpeed: 0.7,
        windupDuration: 0.25,
      },
      wallet: { currentGold: 0, totalGoldEarned: 0, passiveGoldDebt: 0 },
    };
    const deadAlly: GameEntity = {
      id: nextEntityId(),
      team: 'blue',
      position: { x: 2, z: 0, yVisual: 0 },
      champion: { championId: 'kikicha' },
      progression: { level: 9, currentXP: 0, targetXP: 1000 },
      health: { current: 0, max: 1200 },
      deathState: { isDead: true, respawnAt: 700 },
      stats: { attackDamage: 80, abilityPower: 0, armor: 40, magicResist: 35, moveSpeed: 340 },
      wallet: { currentGold: 0, totalGoldEarned: 0, passiveGoldDebt: 0 },
    };
    world.add(livingKiller);
    world.add(deadAlly);

    const archetype = getChampionArchetype('kikicha');
    const baseStats = computeFullChampionStats({
      entity: livingKiller,
      archetype,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });

    eventBus.emit('monster:kill', {
      gameTime: 620,
      victimId: 999,
      killerId: livingKiller.id,
      campId: 'vilemaw_pit',
      monsterId: 'vilemaw',
      monsterType: 'vilemaw',
      monsterLevel: 9,
      isEpicBoss: true,
      position: { x: 0, z: 65 },
    });

    expect(onPrimalHarvestAwarded).toHaveBeenCalledTimes(1);
    expect(onPrimalHarvestAwarded).toHaveBeenCalledWith('blue', [livingKiller]);

    const buff = livingKiller.buffs?.find((b) => b.id === BRAMBLEHORN_BUFF_ID);
    expect(buff).toBeDefined();
    expect(buff?.remainingDuration).toBe(PRIMAL_HARVEST_DURATION_SECONDS);
    expect(deadAlly.buffs?.some((b) => b.id === BRAMBLEHORN_BUFF_ID)).toBeFalsy();

    applyComputedChampionStats({
      entity: livingKiller,
      archetype,
      catalog: ITEM_CATALOG_BY_ID,
      mechanicsById: ITEM_MECHANICS_BY_ID,
    });
    expect(livingKiller.autoAttack?.attackSpeed ?? 0).toBeGreaterThan(baseStats.attackSpeed ?? 0);

    // Spawn empowered minion wave for blue team and compare with unbuffed red team
    const spawner = new MinionWaveSpawner();
    const spawned = spawner.checkSpawn(80, world, nextEntityId, map, (team) => team === 'blue');
    const blueMelee = spawned.find((m) => m.team === 'blue' && m.minion?.type === 'melee');
    const redMelee = spawned.find((m) => m.team === 'red' && m.minion?.type === 'melee');
    expect(blueMelee?.minion?.isPrimalHarvest).toBe(true);
    expect(redMelee?.minion?.isPrimalHarvest).toBeFalsy();

    const normalMinionStats = getMinionStatsAtGameTime('melee', 80, false);
    const empoweredMinionStats = getMinionStatsAtGameTime('melee', 80, true);
    expect(empoweredMinionStats.attackDamage).toBe(
      normalMinionStats.attackDamage + PRIMAL_HARVEST_MINION_BONUSES.melee.attackDamage
    );
    expect(empoweredMinionStats.armor).toBe(
      normalMinionStats.armor + PRIMAL_HARVEST_MINION_BONUSES.melee.armor
    );
    expect(blueMelee?.stats?.armor).toBe(empoweredMinionStats.armor);
    expect(blueMelee?.health?.max).toBe(empoweredMinionStats.maxHealth);

    // Verify projectile + unit snapshot fields
    const blueRanged = spawned.find((m) => m.team === 'blue' && m.minion?.type === 'ranged')!;
    const proj: GameEntity = {
      id: nextEntityId(),
      team: 'blue',
      position: { x: blueRanged.position!.x, z: blueRanged.position!.z, yVisual: 1 },
      projectile: {
        sourceId: blueRanged.id,
        targetId: redMelee!.id,
        speed: 12,
        damage: 25,
        damageType: 'physical',
      },
    };
    world.add(proj);

    const snaps = buildEntitySnapshots(world, [], map, 620, Date.now());
    const champSnap = snaps.find((s) => s.id === livingKiller.id);
    const meleeSnap = snaps.find((s) => s.id === blueMelee!.id);
    const projSnap = snaps.find((s) => s.id === proj.id);

    expect(hasStatusBadge(champSnap?.statusEffects, 'primal_harvest')).toBe(true);
    expect(getStatusBadge(champSnap?.statusEffects, 'primal_harvest')?.remainingSec).toBe(
      PRIMAL_HARVEST_DURATION_SECONDS
    );
    expect(meleeSnap?.isEmpowered).toBe(true);
    expect(hasStatusBadge(meleeSnap?.statusEffects, 'primal_harvest_minion_melee')).toBe(true);
    expect(projSnap?.minionType).toBe('ranged');
    expect(projSnap?.sourceEntityId).toBe(blueRanged.id);
    expect(projSnap?.isEmpowered).toBe(true);
  });

  it('exposes held West and East altar passives on living team champions in snapshots', () => {
    const world = createGameWorld();

    world.add({
      id: 1,
      position: { x: -60, z: -19, yVisual: 0 },
      altarState: {
        id: 'altar_west',
        state: 'LOCKED_POST_CAPTURE',
        controllingTeam: 'blue',
        capturingTeam: null,
        captureProgress: 1,
        lockoutRemainingSec: 90,
        radius: 12,
      },
    });
    world.add({
      id: 2,
      position: { x: 59, z: -20, yVisual: 0 },
      altarState: {
        id: 'altar_east',
        state: 'LOCKED_POST_CAPTURE',
        controllingTeam: 'red',
        capturingTeam: null,
        captureProgress: 1,
        lockoutRemainingSec: 90,
        radius: 10,
      },
    });

    const blueChamp: GameEntity = {
      id: 10,
      team: 'blue',
      position: { x: 0, z: 0, yVisual: 0 },
      health: { current: 500, max: 500 },
      champion: { championId: 'kikicha' },
    };
    const redChamp: GameEntity = {
      id: 11,
      team: 'red',
      position: { x: 5, z: 0, yVisual: 0 },
      health: { current: 500, max: 500 },
      champion: { championId: 'kikicha' },
    };
    const deadBlueChamp: GameEntity = {
      id: 12,
      team: 'blue',
      position: { x: -5, z: 0, yVisual: 0 },
      health: { current: 0, max: 500 },
      deathState: { isDead: true, respawnAt: Date.now() + 10000 },
      champion: { championId: 'kikicha' },
    };
    world.add(blueChamp);
    world.add(redChamp);
    world.add(deadBlueChamp);

    const snaps = buildEntitySnapshots(world, [], null, 200, Date.now());
    const blueSnap = snaps.find((s) => s.id === 10);
    const redSnap = snaps.find((s) => s.id === 11);
    const deadSnap = snaps.find((s) => s.id === 12);

    expect(hasStatusBadge(blueSnap?.statusEffects, 'west_altar')).toBe(true);
    expect(hasStatusBadge(blueSnap?.statusEffects, 'east_altar')).toBe(false);
    expect(hasStatusBadge(redSnap?.statusEffects, 'west_altar')).toBe(false);
    expect(hasStatusBadge(redSnap?.statusEffects, 'east_altar')).toBe(true);
    expect(deadSnap?.statusEffects).toBeUndefined();
  });

  it('auto-emits registered PASSIVE_STATUS_REGISTRY buffs in activeBadges via one unified path', () => {
    const world = createGameWorld();
    const champ: GameEntity = {
      id: 20,
      team: 'blue',
      position: { x: 0, z: 0, yVisual: 0 },
      health: { current: 500, max: 500 },
      champion: { championId: 'kikicha' },
      buffs: [
        {
          id: 'awakened_dragon',
          duration: 6,
          remainingDuration: 4.24,
          expiresAt: Date.now() + 4240,
          value: 0.5,
        },
        {
          id: 'primal_harvest',
          duration: 180,
          remainingDuration: 120,
          expiresAt: Date.now() + 120000,
          value: 0.3,
        },
      ],
    };
    world.add(champ);

    const snaps = buildEntitySnapshots(world, [], null, 200, Date.now());
    const snap = snaps.find((s) => s.id === 20);
    expect(snap?.statusEffects?.activeBadges).toEqual([
      { id: 'awakened_dragon', remainingSec: 4.2 },
      { id: 'primal_harvest', remainingSec: 120 },
    ]);
  });
});
