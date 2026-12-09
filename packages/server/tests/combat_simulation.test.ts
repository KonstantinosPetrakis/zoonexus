import { describe, expect, it } from 'vitest';
import {
  HARVEST_VALLEY_OBJECTIVES,
  calculateMitigatedDamage,
  calculateRespawnTimeSeconds,
  isObjectiveActive,
  computeChampionStats,
  MAGE_BASELINE_ARCHETYPE,
  GameEntity,
  createGameWorld,
  applyDamage,
  RecentCombatTracker,
  mobaToMeters,
  setWorldDamageObserver,
} from '@zoonexus/shared';
import { TurretCombatController } from '../src/combat/turret_combat_controller';
import { buildEntitySnapshots } from '../src/room/snapshot_builder';

describe('Authoritative Combat & Objective System Simulation', () => {
  it('correctly calculates mitigated physical damage against turret armor', () => {
    // Outer turret has 40 armor
    const turretArmor = HARVEST_VALLEY_OBJECTIVES.red_top_turret.armor;
    expect(turretArmor).toBe(40);

    const rawKikichaAD = 52;
    const damage = calculateMitigatedDamage({ rawAmount: rawKikichaAD, type: 'physical' }, turretArmor, 0);

    // 52 * (100 / (100 + 40)) = 52 * (100/140) = ~37.14
    expect(damage).toBeCloseTo(37.14, 1);
  });

  it('correctly tracks objective unlocking through lane destruction', () => {
    const destroyed = new Set<string>();

    // Initial state: only outer active
    expect(isObjectiveActive('red_top_turret', destroyed)).toBe(true);
    expect(isObjectiveActive('red_top_inhibitor_turret', destroyed)).toBe(false);

    // Destroy outer turret
    destroyed.add('red_top_turret');
    expect(isObjectiveActive('red_top_turret', destroyed)).toBe(false);
    expect(isObjectiveActive('red_top_inhibitor_turret', destroyed)).toBe(true);
    expect(isObjectiveActive('red_top_inhibitor', destroyed)).toBe(false);

    // Destroy inhibitor turret
    destroyed.add('red_top_inhibitor_turret');
    expect(isObjectiveActive('red_top_inhibitor_turret', destroyed)).toBe(false);
    expect(isObjectiveActive('red_top_inhibitor', destroyed)).toBe(true);

    // Nexus turret is still inactive until inhibitor falls
    expect(isObjectiveActive('red_nexus_turret', destroyed)).toBe(false);

    // Destroy inhibitor
    destroyed.add('red_top_inhibitor');
    expect(isObjectiveActive('red_top_inhibitor', destroyed)).toBe(false);
    expect(isObjectiveActive('red_nexus_turret', destroyed)).toBe(true);

    // If inhibitor respawns (after 5 minutes), nexus turret becomes re-locked
    destroyed.delete('red_top_inhibitor');
    expect(isObjectiveActive('red_nexus_turret', destroyed)).toBe(false);
  });

  it('scales death timers linearly from 10s at 0m to 30s at 30m', () => {
    expect(calculateRespawnTimeSeconds(0)).toBe(10);
    expect(calculateRespawnTimeSeconds(300)).toBe(13); // 5 minutes: 10 + (300/1800)*20 = 13.33 -> 13
    expect(calculateRespawnTimeSeconds(900)).toBe(20); // 15 minutes: 10 + 10 = 20
    expect(calculateRespawnTimeSeconds(1800)).toBe(30); // 30 minutes: 10 + 20 = 30
    expect(calculateRespawnTimeSeconds(2500)).toBe(30); // Capped at 30
  });

  it('rejects target when objective is inactive', () => {
    const destroyed = new Set<string>();
    // Player cannot attack red_top_inhibitor_turret while red_top_turret is alive
    const targetIsActive = isObjectiveActive('red_top_inhibitor_turret', destroyed);
    expect(targetIsActive).toBe(false);
  });

  it('verifies turret attack stats and champion damage mitigation', () => {
    const turret = HARVEST_VALLEY_OBJECTIVES.red_top_turret;
    expect(turret.attackDamage).toBe(152);
    expect(turret.attackRange).toBe(775);
    expect(turret.attackSpeed).toBe(0.83);

    // Kikicha has 22 armor
    const kikichaArmor = 22;
    const mitigatedTurretDamage = calculateMitigatedDamage(
      { rawAmount: turret.attackDamage, type: 'physical' },
      kikichaArmor,
      0
    );

    // 152 * (100 / (100 + 22)) = 152 * (100 / 122) = ~124.59
    expect(mitigatedTurretDamage).toBeCloseTo(124.59, 1);
  });

  it('correctly handles stop command and ignores input when dead', () => {
    interface TestPlayerState {
      targetMove: { x: number; z: number } | null;
      targetEntityId: number | null;
      isDead: boolean;
    }

    const processCommand = (
      player: TestPlayerState,
      command: { type: 'move' | 'attack' | 'stop'; target?: { x: number; z: number }; targetEntityId?: number }
    ) => {
      if (player.isDead) {
        player.targetMove = null;
        player.targetEntityId = null;
        return;
      }
      if (command.type === 'move' && command.target) {
        player.targetEntityId = null;
        player.targetMove = command.target;
      } else if (command.type === 'attack' && command.targetEntityId !== undefined) {
        player.targetMove = null;
        player.targetEntityId = command.targetEntityId;
      } else if (command.type === 'stop') {
        player.targetMove = null;
        player.targetEntityId = null;
      }
    };

    const player: TestPlayerState = {
      targetMove: null,
      targetEntityId: null,
      isDead: false,
    };

    // 1. Move command sets target
    processCommand(player, { type: 'move', target: { x: 10, z: 20 } });
    expect(player.targetMove).toEqual({ x: 10, z: 20 });

    // 2. Stop command clears movement
    processCommand(player, { type: 'stop' });
    expect(player.targetMove).toBeNull();
    expect(player.targetEntityId).toBeNull();

    // 3. Attack sets targetEntityId
    processCommand(player, { type: 'attack', targetEntityId: 42 });
    expect(player.targetEntityId).toBe(42);

    // 4. Dying clears targeting and ignores subsequent move commands
    player.isDead = true;
    processCommand(player, { type: 'move', target: { x: 50, z: 50 } });
    expect(player.targetMove).toBeNull();
    expect(player.targetEntityId).toBeNull();
  });

  it('correctly concludes match with Victory and Defeat when a Nexus is destroyed', () => {
    // 1. Red Nexus destruction -> Blue team wins
    const redNexusVictim = {
      id: 901,
      team: 'red' as const,
      objectiveState: {
        id: 'red_nexus',
        type: 'nexus' as const,
        team: 'red' as const,
        isActive: true,
        destroyed: false,
      },
      position: { x: 117.25, z: -3.8, yVisual: 3 },
    };

    const determineWinner = (target: typeof redNexusVictim) => {
      const destroyedNexusTeam = target.objectiveState.team;
      const winningTeam: 'blue' | 'red' = destroyedNexusTeam === 'blue' ? 'red' : 'blue';
      return {
        winningTeam,
        destroyedNexusTeam,
        phase: 'POST_GAME' as const,
      };
    };

    const redDestroyedResult = determineWinner(redNexusVictim);
    expect(redDestroyedResult.winningTeam).toBe('blue');
    expect(redDestroyedResult.destroyedNexusTeam).toBe('red');
    expect(redDestroyedResult.phase).toBe('POST_GAME');

    // 2. Blue Nexus destruction -> Red team wins
    const blueNexusVictim = {
      id: 902,
      team: 'blue' as const,
      objectiveState: {
        id: 'blue_nexus',
        type: 'nexus' as const,
        team: 'blue' as const,
        isActive: true,
        destroyed: false,
      },
      position: { x: -118.42, z: -3.19, yVisual: 3 },
    };

    const blueDestroyedResult = determineWinner(blueNexusVictim);
    expect(blueDestroyedResult.winningTeam).toBe('red');
    expect(blueDestroyedResult.destroyedNexusTeam).toBe('blue');
    expect(blueDestroyedResult.phase).toBe('POST_GAME');
  });

  it('rejects player input and freezes gameplay loop when in POST_GAME phase', () => {
    let phase: 'IN_GAME' | 'POST_GAME' = 'IN_GAME';
    let tickCount = 0;
    let playerTargetMove: { x: number; z: number } | null = null;

    const handleInput = (input: { x: number; z: number }) => {
      if (phase !== 'IN_GAME') return;
      playerTargetMove = input;
    };

    const stepSimulation = () => {
      if (phase === 'POST_GAME') return;
      tickCount++;
    };

    // While IN_GAME: inputs are accepted, ticks advance
    handleInput({ x: 25, z: 35 });
    expect(playerTargetMove).toEqual({ x: 25, z: 35 });
    stepSimulation();
    expect(tickCount).toBe(1);

    // Nexus dies: transition to POST_GAME
    phase = 'POST_GAME';

    // Inputs now ignored, ticks frozen
    handleInput({ x: 99, z: 99 });
    expect(playerTargetMove).toEqual({ x: 25, z: 35 }); // Unchanged
    stepSimulation();
    expect(tickCount).toBe(1); // Frozen
  });

  it('passively regenerates health and mana for Kikicha based on LeBlanc per-level stats', () => {
    // Level 1 stats
    const statsLvl1 = computeChampionStats(MAGE_BASELINE_ARCHETYPE, 1);
    expect(statsLvl1.healthRegenPer5s).toBe(7.5);
    expect(statsLvl1.manaRegenPer5s).toBe(8.0);

    const champEntity: GameEntity = {
      id: 1,
      health: { current: 300, max: statsLvl1.maxHealth }, // 300 / 598 HP
      mana: { current: 200, max: statsLvl1.maxMana },     // 200 / 400 MP
      stats: {
        attackDamage: statsLvl1.attackDamage,
        abilityPower: 0,
        armor: statsLvl1.armor,
        magicResist: statsLvl1.magicResist,
        moveSpeed: statsLvl1.moveSpeed,
        healthRegenPer5s: statsLvl1.healthRegenPer5s,
        manaRegenPer5s: statsLvl1.manaRegenPer5s,
      },
    };

    // Simulate 5 seconds at dt = 1.0s
    for (let i = 0; i < 5; i++) {
      const hpPerSec = champEntity.stats!.healthRegenPer5s! / 5;
      const mpPerSec = champEntity.stats!.manaRegenPer5s! / 5;
      champEntity.health!.current = Math.min(champEntity.health!.max, champEntity.health!.current + hpPerSec * 1.0);
      champEntity.mana!.current = Math.min(champEntity.mana!.max, champEntity.mana!.current + mpPerSec * 1.0);
    }

    // In 5s at level 1, recovers exactly 7.5 HP and 8.0 MP
    expect(champEntity.health!.current).toBeCloseTo(307.5, 2);
    expect(champEntity.mana!.current).toBeCloseTo(208.0, 2);

    // Now test scaling at Level 18
    const statsLvl18 = computeChampionStats(MAGE_BASELINE_ARCHETYPE, 18);
    expect(statsLvl18.healthRegenPer5s).toBe(16.85);
    expect(statsLvl18.manaRegenPer5s).toBe(21.6);

    champEntity.stats!.healthRegenPer5s = statsLvl18.healthRegenPer5s;
    champEntity.stats!.manaRegenPer5s = statsLvl18.manaRegenPer5s;
    champEntity.health!.max = statsLvl18.maxHealth;
    champEntity.mana!.max = statsLvl18.maxMana;

    // Simulate 5 seconds at Level 18
    for (let i = 0; i < 5; i++) {
      const hpPerSec = champEntity.stats!.healthRegenPer5s! / 5;
      const mpPerSec = champEntity.stats!.manaRegenPer5s! / 5;
      champEntity.health!.current = Math.min(champEntity.health!.max, champEntity.health!.current + hpPerSec * 1.0);
      champEntity.mana!.current = Math.min(champEntity.mana!.max, champEntity.mana!.current + mpPerSec * 1.0);
    }

    // In 5s at level 18, recovers an additional 16.85 HP and 21.6 MP
    expect(champEntity.health!.current).toBeCloseTo(307.5 + 16.85, 2);
    expect(champEntity.mana!.current).toBeCloseTo(208.0 + 21.6, 2);
  });

  it('allows tier-locked invulnerable turrets (isActive=false) to still attack enemies in range', () => {
    const world = createGameWorld();
    const def = HARVEST_VALLEY_OBJECTIVES.blue_top_inhibitor_turret;
    const lockedInhibTurret: GameEntity = {
      id: 1,
      team: 'blue',
      position: { x: -133.36, z: 46.87, yVisual: 3.0 },
      health: { current: def.maxHealth, max: def.maxHealth },
      objectiveState: {
        id: def.id,
        type: def.type,
        team: 'blue',
        lane: 'top',
        isActive: false, // Outer turret still alive -> invulnerable/untargetable
        destroyed: false,
      },
      autoAttack: {
        attackRange: mobaToMeters(def.attackRange),
        attackDamage: def.attackDamage,
        cooldownRemaining: 0,
        attackSpeed: def.attackSpeed,
        projectileSpeed: mobaToMeters(def.projectileSpeed),
      },
    };

    const redDiver: GameEntity = {
      id: 2,
      team: 'red',
      champion: { championId: 'kikicha' },
      position: { x: -130.0, z: 46.87, yVisual: 3.0 },
      health: { current: 1000, max: 1000 },
    };

    world.add(lockedInhibTurret);
    world.add(redDiver);

    // Locked turret remains invulnerable to incoming damage
    const dmg = applyDamage(lockedInhibTurret, { rawAmount: 500, type: 'physical' }, world, redDiver);
    expect(dmg.finalDamage).toBe(0);
    expect(lockedInhibTurret.health!.current).toBe(def.maxHealth);

    // Locked turret still acquires target and fires a turret projectile
    const controller = new TurretCombatController();
    const tracker = new RecentCombatTracker();
    let nextId = 100;
    controller.step(world, 1 / 30, 10, tracker, () => nextId++);

    expect(lockedInhibTurret.combatTarget?.targetEntityId).toBe(redDiver.id);
    const projectiles = world.entities.filter((e) => e.projectile?.sourceId === lockedInhibTurret.id);
    expect(projectiles).toHaveLength(1);
  });

  it('notifies world damage observer with physical, magic, and true damage on players and dummies', () => {
    const world = createGameWorld();
    const attacker: GameEntity = {
      id: 1,
      team: 'blue',
      champion: { championId: 'kikicha' },
      position: { x: 0, z: 0, yVisual: 0 },
      health: { current: 600, max: 600 },
    };
    const dummy: GameEntity = {
      id: 2,
      team: 'red',
      champion: { championId: 'dummy', isPracticeDummy: true },
      practiceDummy: { spawnTeam: 'blue', lastDamagedSimSec: -Infinity },
      position: { x: 3, z: 0, yVisual: 0 },
      health: { current: 1000, max: 1000 },
      stats: { attackDamage: 0, abilityPower: 0, armor: 0, magicResist: 0, moveSpeed: 0 },
    };
    world.add(attacker);
    world.add(dummy);

    const observed: Array<{ targetId: number; sourceId?: number; amount: number; type: string; crit?: boolean }> = [];
    setWorldDamageObserver(world, (target, source, damage, result) => {
      observed.push({
        targetId: target.id,
        sourceId: source?.id ?? damage.sourceEntityId,
        amount: Math.round(result.finalDamage),
        type: damage.type,
        crit: damage.isCritical,
      });
    });

    applyDamage(dummy, { rawAmount: 120, type: 'physical', isCritical: true, sourceEntityId: attacker.id }, world, attacker);
    applyDamage(dummy, { rawAmount: 240, type: 'magic', sourceEntityId: attacker.id }, world, attacker);
    applyDamage(attacker, { rawAmount: 75, type: 'true', sourceEntityId: 99 }, world);
    setWorldDamageObserver(world, undefined);

    expect(observed).toEqual([
      { targetId: 2, sourceId: 1, amount: 120, type: 'physical', crit: true },
      { targetId: 2, sourceId: 1, amount: 240, type: 'magic', crit: undefined },
      { targetId: 1, sourceId: 99, amount: 75, type: 'true', crit: undefined },
    ]);
  });

  it('emits remaining champion respawn timer in snapshots while dead', () => {
    const world = createGameWorld();
    const now = Date.now();
    const deadChamp: GameEntity = {
      id: 5,
      team: 'blue',
      champion: { championId: 'kikicha' },
      position: { x: 0, z: 0, yVisual: 0 },
      health: { current: 0, max: 600 },
      deathState: { isDead: true, respawnAt: now + 12000, respawnRemainingSec: 11.4 },
    };
    const livingChamp: GameEntity = {
      id: 6,
      team: 'blue',
      champion: { championId: 'kikicha' },
      position: { x: 2, z: 0, yVisual: 0 },
      health: { current: 600, max: 600 },
      deathState: { isDead: false, respawnAt: 0 },
    };
    world.add(deadChamp);
    world.add(livingChamp);

    const snaps = buildEntitySnapshots(world, [], null, 300, now);
    expect(snaps.find((s) => s.id === 5)?.respawnTimerRemainingMs).toBe(11400);
    expect(snaps.find((s) => s.id === 6)?.respawnTimerRemainingMs).toBeUndefined();
  });
});

