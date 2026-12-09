import { describe, expect, it } from 'vitest';
import {
  createGameWorld,
  EntityAnimationEvent,
  GameEntity,
  MapDefinition,
  RecentCombatTracker,
  SpellVisualEvent,
} from '@zoonexus/shared';
import { PlayerCombatController, PlayerCombatSession } from '../src/combat/player_combat_controller';
import { buildEntitySnapshots } from '../src/room/snapshot_builder';
import { SpellController } from '../src/spells/spell_controller';
import { filterAnimationEventsForTeam } from '../src/vision/snapshot_filter';
import { TeamVisibilityView } from '../src/vision/vision_manager';

const testMap: MapDefinition = {
  id: 'anim_test_map',
  name: 'Anim Test Map',
  bounds: { min: { x: -100, z: -100 }, max: { x: 100, z: 100 } },
  floors: [{ floor: 1, elevation: 0, polygon: [] }],
  platforms: [],
  ramps: [],
  walls: [],
  staticObstacles: [],
  spawns: [],
  landmarks: [],
};

describe('Server Animation Events & FoW Filtering', () => {
  it('emits attack windup start once at windup initiation before projectile release', () => {
    const world = createGameWorld();
    const combat = new PlayerCombatController();
    const tracker = new RecentCombatTracker();
    let nextId = 100;

    const attacker: GameEntity = {
      id: 1,
      position: { x: 0, yVisual: 0, z: 0 },
      team: 'blue',
      champion: { championId: 'kikicha' },
      stats: {
        attackDamage: 55,
        abilityPower: 0,
        armor: 22,
        magicResist: 30,
        moveSpeed: 340,
        attackSpeed: 0.658,
      },
      autoAttack: {
        attackRange: 9.45,
        attackDamage: 55,
        cooldownRemaining: 0,
        attackSpeed: 0.658,
        projectileSpeed: 30.6,
        windupDuration: 0.2,
      },
    };
    const target: GameEntity = {
      id: 2,
      position: { x: 4, yVisual: 0, z: 0 },
      team: 'red',
      health: { current: 500, max: 500 },
      champion: { championId: 'kikicha' },
    };
    world.add(attacker);
    world.add(target);

    const session: PlayerCombatSession = {
      entityId: 1,
      targetEntityId: 2,
    };

    const windups: Array<{ attackerId: number; windupSec: number; cycleSec: number }> = [];
    const onWindup = (att: GameEntity, _tgt: GameEntity, windupSec: number, cycleSec: number) => {
      windups.push({ attackerId: att.id, windupSec, cycleSec });
    };

    // Tick 1: starts windup (0.20s)
    combat.step(
      world,
      [session],
      null,
      testMap,
      0.033,
      1,
      tracker,
      () => nextId++,
      () => {},
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      onWindup
    );
    expect(windups).toHaveLength(1);
    expect(windups[0]!.windupSec).toBeCloseTo(0.2, 4);

    // Tick 2 (still in windup): must NOT re-emit
    combat.step(
      world,
      [session],
      null,
      testMap,
      0.033,
      1.033,
      tracker,
      () => nextId++,
      () => {},
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      onWindup
    );
    expect(windups).toHaveLength(1);
  });

  it('emits cast animation cues for Q, W, E, and R spells', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    let nextId = 50;

    const caster: GameEntity = {
      id: 10,
      position: { x: 0, yVisual: 0, z: 0 },
      team: 'blue',
      champion: { championId: 'kikicha' },
      health: { current: 600, max: 600 },
      mana: { current: 800, max: 800 },
      stats: { attackDamage: 55, abilityPower: 0, armor: 22, magicResist: 30, moveSpeed: 340 },
    };
    const enemy: GameEntity = {
      id: 11,
      position: { x: 5, yVisual: 0, z: 2 },
      team: 'red',
      health: { current: 600, max: 600 },
      champion: { championId: 'kikicha' },
    };
    world.add(caster);
    world.add(enemy);
    spellCtrl.initializeChampionSpells(caster, 'kikicha', 6);
    caster.championSpells!.slots.Q.rank = 1;
    caster.championSpells!.slots.W.rank = 1;
    caster.championSpells!.slots.E.rank = 1;
    caster.championSpells!.slots.R.rank = 1;

    const casts: Array<{ slot: string; hasTargetPos: boolean }> = [];
    const onCast = (_c: GameEntity, slot: 'Q' | 'W' | 'E' | 'R', targetPos?: { x: number; z: number }) => {
      casts.push({ slot, hasTargetPos: Boolean(targetPos) });
    };

    spellCtrl.castSpell(caster, 'Q', world, () => nextId++, testMap, undefined, 11, undefined, undefined, undefined, undefined, undefined, onCast);
    spellCtrl.castSpell(caster, 'W', world, () => nextId++, testMap, { x: 4, z: 4 }, undefined, undefined, undefined, undefined, undefined, undefined, onCast);
    spellCtrl.castSpell(caster, 'E', world, () => nextId++, testMap, undefined, undefined, undefined, undefined, undefined, undefined, undefined, onCast);
    spellCtrl.castSpell(caster, 'R', world, () => nextId++, testMap, { x: 6, z: 0 }, undefined, undefined, undefined, undefined, undefined, undefined, onCast);

    expect(casts).toEqual([
      { slot: 'Q', hasTargetPos: true },
      { slot: 'W', hasTargetPos: true },
      { slot: 'E', hasTargetPos: false },
      { slot: 'R', hasTargetPos: true },
    ]);
  });

  it('filters animationEvents strictly by team visibility to prevent FoW leaks', () => {
    const events: EntityAnimationEvent[] = [
      { entityId: 1, trigger: 'emote_dance' },
      { entityId: 2, trigger: 'attack', targetPos: { x: 10, z: 10 } },
    ];
    const mockVis: TeamVisibilityView = {
      team: 'blue',
      observers: [],
      revealZones: [],
      canSeePoint: () => false,
      canSeeEntity: (e) => e.id === 1,
      canSeeEntityId: (id) => id === 1,
    };

    const filtered = filterAnimationEventsForTeam(events, mockVis);
    expect(filtered).toEqual([{ entityId: 1, trigger: 'emote_dance' }]);
  });

  it('runs per-spell castTimeSeconds windup before firing Q and blocks movement during cast', () => {
    const world = createGameWorld();
    const spellCtrl = new SpellController();
    const combat = new PlayerCombatController();
    const tracker = new RecentCombatTracker();
    let nextId = 200;

    const caster: GameEntity = {
      id: 20,
      position: { x: 0, yVisual: 0, z: 0 },
      team: 'blue',
      champion: { championId: 'kikicha' },
      health: { current: 600, max: 600 },
      mana: { current: 500, max: 500 },
      stats: { attackDamage: 55, abilityPower: 0, armor: 22, magicResist: 30, moveSpeed: 340 },
    };
    const enemy: GameEntity = {
      id: 21,
      position: { x: 6, yVisual: 0, z: 0 },
      team: 'red',
      health: { current: 600, max: 600 },
      champion: { championId: 'kikicha' },
    };
    world.add(caster);
    world.add(enemy);
    spellCtrl.initializeChampionSpells(caster, 'kikicha', 1);
    caster.championSpells!.slots.Q.rank = 1;

    const animCues: Array<{ slot: string; castTimeSec?: number }> = [];
    const started = spellCtrl.startSpellCast(
      caster,
      'Q',
      world,
      () => nextId++,
      testMap,
      undefined,
      21,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      (_c, slot, _pos, castTimeSec) => animCues.push({ slot, castTimeSec })
    );

    expect(started).toBe(true);
    expect(caster.activeCastState).toBeDefined();
    expect(caster.activeCastState?.duration).toBeCloseTo(0.25, 4);
    expect(animCues).toEqual([{ slot: 'Q', castTimeSec: 0.25 }]);
    // Projectile must NOT spawn before cast time completes
    expect(world.entities.some((e) => e.projectile?.spellId === 'kikicha_q')).toBe(false);

    // Snapshot exposes active cast state for HUD loading bar
    const snaps = buildEntitySnapshots(world, [], testMap, 0, Date.now());
    expect(snaps.find((s) => s.id === 20)?.cast).toEqual({
      slot: 'Q',
      spellName: 'Shadowfang',
      elapsed: 0,
      duration: 0.25,
    });

    // Movement is locked during activeCastState
    const session: PlayerCombatSession = {
      entityId: 20,
      targetMove: { x: 0, z: 10 },
    };
    combat.step(world, [session], null, testMap, 0.1, 1, tracker, () => nextId++, () => {});
    expect(caster.position?.z).toBe(0);

    // Complete 0.25s cast time -> executes Q without re-triggering animation
    let completedSlot: string | null = null;
    spellCtrl.step(world, 0.15, testMap, () => {});
    expect(caster.activeCastState?.elapsed).toBeCloseTo(0.15, 4);
    spellCtrl.step(world, 0.15, testMap, () => {}, undefined, undefined, (c, cast) => {
      completedSlot = cast.slot;
      spellCtrl.castSpell(
        c,
        cast.slot,
        world,
        () => nextId++,
        testMap,
        cast.targetPos,
        cast.targetEntityId,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        (_cc, slot) => animCues.push({ slot }),
        { skipAnimationCallback: true, bypassCcCheck: true }
      );
    });

    expect(completedSlot).toBe('Q');
    expect(caster.activeCastState).toBeUndefined();
    expect(animCues).toHaveLength(1);
    expect(world.entities.some((e) => e.projectile?.spellId === 'kikicha_q')).toBe(true);
  });

  it('populates projectile sourceChampionId/isEmpowered in snapshots and spellId on W/R SpellVisualEvents', () => {
    const world = createGameWorld();
    const combat = new PlayerCombatController();
    const spellCtrl = new SpellController();
    const tracker = new RecentCombatTracker();
    let nextId = 300;

    const caster: GameEntity = {
      id: 30,
      position: { x: 0, yVisual: 0, z: 0 },
      team: 'blue',
      champion: { championId: 'kikicha' },
      health: { current: 600, max: 600 },
      mana: { current: 500, max: 500 },
      stats: {
        attackDamage: 55,
        abilityPower: 0,
        armor: 22,
        magicResist: 30,
        moveSpeed: 340,
        attackSpeed: 0.658,
      },
      autoAttack: {
        attackRange: 9.45,
        attackDamage: 55,
        cooldownRemaining: 0,
        attackSpeed: 0.658,
        projectileSpeed: 30.6,
        windupDuration: 0.1,
      },
    };
    const enemy: GameEntity = {
      id: 31,
      position: { x: 4, yVisual: 0, z: 0 },
      team: 'red',
      health: { current: 800, max: 800 },
      champion: { championId: 'kikicha' },
    };
    world.add(caster);
    world.add(enemy);
    spellCtrl.initializeChampionSpells(caster, 'kikicha', 1);
    caster.championSpells!.slots.Q.rank = 1;
    caster.championSpells!.slots.W.rank = 1;
    caster.championSpells!.slots.E.rank = 1;
    caster.championSpells!.slots.R.rank = 1;

    // Activate E Curseclaw so auto-attack projectile snapshots mark isEmpowered: true
    spellCtrl.castSpell(caster, 'E', world, () => nextId++, testMap);
    const session: PlayerCombatSession = { entityId: 30, targetEntityId: 31 };
    combat.step(world, [session], null, testMap, 0.05, 1, tracker, () => nextId++, () => {});
    combat.step(world, [session], null, testMap, 0.1, 1, tracker, () => nextId++, () => {});

    // Cast Q so both an auto-attack projectile and Q spell projectile exist in snapshots
    spellCtrl.castSpell(caster, 'Q', world, () => nextId++, testMap, undefined, 31);
    const snaps = buildEntitySnapshots(world, [], testMap, 0, Date.now());
    const autoProjSnap = snaps.find((s) => s.entityType === 'projectile' && s.spellId === undefined);
    const qProjSnap = snaps.find((s) => s.entityType === 'projectile' && s.spellId === 'kikicha_q');
    expect(autoProjSnap?.sourceChampionId).toBe('kikicha');
    expect(autoProjSnap?.isEmpowered).toBe(true);
    expect(qProjSnap?.sourceChampionId).toBe('kikicha');
    expect(qProjSnap?.spellId).toBe('kikicha_q');

    const visualEvents: SpellVisualEvent[] = [];
    const onVisual = (evt: SpellVisualEvent) => visualEvents.push(evt);
    spellCtrl.castSpell(caster, 'W', world, () => nextId++, testMap, { x: 4, z: 2 }, undefined, onVisual);
    expect(visualEvents.find((e) => e.type === 'ground_aoe_start')?.spellId).toBe('kikicha_w');

    spellCtrl.step(world, 1.0, testMap, () => {}, onVisual);
    expect(visualEvents.find((e) => e.type === 'ground_aoe_detonate')?.spellId).toBe('kikicha_w');

    spellCtrl.castSpell(caster, 'R', world, () => nextId++, testMap, { x: 5, z: 0 }, undefined, onVisual);
    spellCtrl.step(world, 1.0, testMap, () => {}, onVisual);
    expect(visualEvents.find((e) => e.type === 'dash_impact')?.spellId).toBe('kikicha_r');
  });
});
