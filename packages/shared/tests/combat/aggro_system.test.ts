import { describe, expect, it } from 'vitest';
import {
  createGameWorld,
  GameEntity,
  RecentCombatTracker,
  evaluateMinionTarget,
  selectTurretTarget,
  mobaToMeters,
} from '../../src';

describe('Aggro System & Priority Rules', () => {
  it('Tier 1: Enemy champion attacking nearby allied champion executes Call for Help', () => {
    const world = createGameWorld();
    const tracker = new RecentCombatTracker();
    const simTime = 10;

    // Friendly minion at origin
    const minion: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      autoAttack: { attackRange: mobaToMeters(125), attackDamage: 12, cooldownRemaining: 0, attackSpeed: 1.25, projectileSpeed: 0 },
    };
    world.add(minion);

    // Friendly champion nearby (2.5m away, inside help range)
    const allyChamp: GameEntity = {
      id: 2,
      position: { x: 2.5, z: 0, yVisual: 0 },
      team: 'blue',
      champion: { championId: 'kikicha' },
    };
    world.add(allyChamp);

    // Enemy minion (closer to friendly minion, 2m away)
    const enemyMinion: GameEntity = {
      id: 3,
      position: { x: 2, z: 0, yVisual: 0 },
      team: 'red',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(enemyMinion);

    // Enemy champion (3.5m away, inside minion acquisition range)
    const enemyChamp: GameEntity = {
      id: 4,
      position: { x: 3.5, z: 0, yVisual: 0 },
      team: 'red',
      champion: { championId: 'kikicha' },
    };
    world.add(enemyChamp);

    // Without attacks, minion targets closest enemy minion (Tier 6)
    const defaultTarget = evaluateMinionTarget(minion, world, tracker, simTime);
    expect(defaultTarget?.id).toBe(enemyMinion.id);

    // Enemy champion attacks allied champion!
    tracker.recordAttack(enemyChamp.id, allyChamp.id, simTime);

    // Now minion immediately triggers Tier 1 (Call for Help) and targets enemy champion!
    const aggroTarget = evaluateMinionTarget(minion, world, tracker, simTime);
    expect(aggroTarget?.id).toBe(enemyChamp.id);
  });

  it('Tier 3 vs Tier 6: Enemy minion attacking ally minion overrides non-attacking minion', () => {
    const world = createGameWorld();
    const tracker = new RecentCombatTracker();
    const simTime = 15;

    const myMinion: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      autoAttack: { attackRange: mobaToMeters(125), attackDamage: 12, cooldownRemaining: 0, attackSpeed: 1.25, projectileSpeed: 0 },
    };
    world.add(myMinion);

    const allyMinion: GameEntity = {
      id: 2,
      position: { x: 2, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(allyMinion);

    // Non-attacking enemy minion closer (3m away)
    const passiveEnemyMinion: GameEntity = {
      id: 3,
      position: { x: 3, z: 0, yVisual: 0 },
      team: 'red',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(passiveEnemyMinion);

    // Aggressive enemy minion slightly farther (6m away) attacking allied minion
    const aggroEnemyMinion: GameEntity = {
      id: 4,
      position: { x: 6, z: 0, yVisual: 0 },
      team: 'red',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(aggroEnemyMinion);

    tracker.recordAttack(aggroEnemyMinion.id, allyMinion.id, simTime);

    // Tier 3 (enemy minion attacking ally minion) takes priority over Tier 6 (closest minion)
    const target = evaluateMinionTarget(myMinion, world, tracker, simTime);
    expect(target?.id).toBe(aggroEnemyMinion.id);
  });

  it('Tier 6 vs Tier 7: Minions prioritize closest enemy minion over closest enemy champion', () => {
    const world = createGameWorld();
    const tracker = new RecentCombatTracker();
    const simTime = 20;

    const minion: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      autoAttack: { attackRange: mobaToMeters(125), attackDamage: 12, cooldownRemaining: 0, attackSpeed: 1.25, projectileSpeed: 0 },
    };
    world.add(minion);

    const enemyChamp: GameEntity = {
      id: 2,
      position: { x: 2, z: 0, yVisual: 0 }, // Very close champion (2m)
      team: 'red',
      champion: { championId: 'kikicha' },
    };
    world.add(enemyChamp);

    const enemyMinion: GameEntity = {
      id: 3,
      position: { x: 3.5, z: 0, yVisual: 0 }, // Farther minion (3.5m, inside acquisition range)
      team: 'red',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(enemyMinion);

    // No attacks recorded, so Tier 6 (closest enemy minion) takes priority over Tier 7 (champion)
    const target = evaluateMinionTarget(minion, world, tracker, simTime);
    expect(target?.id).toBe(enemyMinion.id);
  });

  it('Tier 3 > Tier 5: Minion targets enemy minion over enemy champion attacking allied minion', () => {
    const world = createGameWorld();
    const tracker = new RecentCombatTracker();
    const simTime = 25;

    // Friendly minion evaluating target
    const myMinion: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      autoAttack: { attackRange: mobaToMeters(125), attackDamage: 12, cooldownRemaining: 0, attackSpeed: 1.25, projectileSpeed: 0 },
    };
    world.add(myMinion);

    // Friendly allied minion
    const allyMinion: GameEntity = {
      id: 2,
      position: { x: 2, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(allyMinion);

    // Enemy minion (4m away) attacking allyMinion
    const enemyMinion: GameEntity = {
      id: 3,
      position: { x: 4, z: 0, yVisual: 0 },
      team: 'red',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(enemyMinion);

    // Enemy champion (5m away) attacking allyMinion
    const enemyChamp: GameEntity = {
      id: 4,
      position: { x: 5, z: 0, yVisual: 0 },
      team: 'red',
      champion: { championId: 'kikicha' },
    };
    world.add(enemyChamp);

    // Enemy champion attacks friendly minion (Tier 5 event!)
    tracker.recordAttack(enemyChamp.id, allyMinion.id, simTime);
    // Enemy minion attacks friendly minion (Tier 3 event!)
    tracker.recordAttack(enemyMinion.id, allyMinion.id, simTime);

    // Since Tier 3 > Tier 5, minion MUST target enemyMinion, NOT enemyChamp!
    const target = evaluateMinionTarget(myMinion, world, tracker, simTime);
    expect(target?.id).toBe(enemyMinion.id);
  });

  it('maintains target stickiness: minion does NOT drop its current target to switch to another attacking minion', () => {
    const world = createGameWorld();
    const tracker = new RecentCombatTracker();
    const simTime = 30;

    const myMinion: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      autoAttack: { attackRange: mobaToMeters(110), attackDamage: 12, cooldownRemaining: 0, attackSpeed: 1.25, projectileSpeed: 0 },
      combatTarget: { targetEntityId: 3 },
    };
    world.add(myMinion);

    const allyMinion: GameEntity = {
      id: 2,
      position: { x: 0, z: 2, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(allyMinion);

    // Current target (3m away, in melee range)
    const currentTargetMinion: GameEntity = {
      id: 3,
      position: { x: 3, z: 0, yVisual: 0 },
      team: 'red',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(currentTargetMinion);

    // Another minion (e.g. caster 10m away) attacking allyMinion
    const otherAttackingMinion: GameEntity = {
      id: 4,
      position: { x: 10, z: 0, yVisual: 0 },
      team: 'red',
      minion: { type: 'ranged', lane: 'top', pathIndex: 0 },
    };
    world.add(otherAttackingMinion);

    tracker.recordAttack(otherAttackingMinion.id, allyMinion.id, simTime);

    // Minion must stay locked onto its current target (id 3) and NOT drop it for minion 4!
    const target = evaluateMinionTarget(myMinion, world, tracker, simTime, myMinion.combatTarget.targetEntityId);
    expect(target?.id).toBe(currentTargetMinion.id);
  });

  it('Tier 3 defending self: Evaluating minion defends itself when attacked by enemy minion', () => {
    const world = createGameWorld();
    const tracker = new RecentCombatTracker();
    const simTime = 30;

    const myMinion: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      autoAttack: { attackRange: mobaToMeters(125), attackDamage: 12, cooldownRemaining: 0, attackSpeed: 1.25, projectileSpeed: 0 },
    };
    world.add(myMinion);

    const enemyMinion: GameEntity = {
      id: 2,
      position: { x: 3, z: 0, yVisual: 0 },
      team: 'red',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(enemyMinion);

    const enemyChamp: GameEntity = {
      id: 3,
      position: { x: 2, z: 0, yVisual: 0 }, // Closer champion!
      team: 'red',
      champion: { championId: 'kikicha' },
    };
    world.add(enemyChamp);

    // Enemy minion attacks myMinion
    tracker.recordAttack(enemyMinion.id, myMinion.id, simTime);

    // Minion must target enemyMinion (Tier 3) rather than the closer champion (Tier 7)
    const target = evaluateMinionTarget(myMinion, world, tracker, simTime);
    expect(target?.id).toBe(enemyMinion.id);
  });

  it('Tier 4 vs Tier 6: Arriving minions prioritize active enemy turret (attacking allied minion) over regular enemy minion', () => {
    const world = createGameWorld();
    const tracker = new RecentCombatTracker();
    const simTime = 40;

    const myMinion: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      autoAttack: { attackRange: mobaToMeters(125), attackDamage: 12, cooldownRemaining: 0, attackSpeed: 1.25, projectileSpeed: 0 },
    };
    world.add(myMinion);

    // Frontline allied minion being attacked by enemy turret
    const allyFrontMinion: GameEntity = {
      id: 2,
      position: { x: 8, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(allyFrontMinion);

    // Closer enemy minion (3m away)
    const enemyMinion: GameEntity = {
      id: 3,
      position: { x: 3, z: 0, yVisual: 0 },
      team: 'red',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(enemyMinion);

    // Active enemy turret (10m away, inside acquisition range) targeting allyFrontMinion
    const enemyTurret: GameEntity = {
      id: 4,
      position: { x: 10, z: 0, yVisual: 0 },
      team: 'red',
      objectiveState: { id: 'red_outer_turret', type: 'outer_turret', team: 'red', isActive: true, destroyed: false },
      combatTarget: { targetEntityId: allyFrontMinion.id },
    };
    world.add(enemyTurret);

    // Priority 4 (active turret firing on ally minion) must beat Priority 6 (enemy minion)!
    const target = evaluateMinionTarget(myMinion, world, tracker, simTime);
    expect(target?.id).toBe(enemyTurret.id);
  });

  it('Tier 6 vs Tier 7: Minions prioritize closest enemy minion over idle enemy turret', () => {
    const world = createGameWorld();
    const tracker = new RecentCombatTracker();
    const simTime = 45;

    const myMinion: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      autoAttack: { attackRange: mobaToMeters(125), attackDamage: 12, cooldownRemaining: 0, attackSpeed: 1.25, projectileSpeed: 0 },
    };
    world.add(myMinion);

    // Enemy minion (6m away)
    const enemyMinion: GameEntity = {
      id: 2,
      position: { x: 6, z: 0, yVisual: 0 },
      team: 'red',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(enemyMinion);

    // Idle enemy turret (4m away, closer than minion!)
    const idleTurret: GameEntity = {
      id: 3,
      position: { x: 4, z: 0, yVisual: 0 },
      team: 'red',
      objectiveState: { id: 'red_outer_turret', type: 'outer_turret', team: 'red', isActive: true, destroyed: false },
    };
    world.add(idleTurret);

    // Priority 6 (enemy minion) beats Priority 7 (idle turret) even though turret is closer!
    const target = evaluateMinionTarget(myMinion, world, tracker, simTime);
    expect(target?.id).toBe(enemyMinion.id);
  });

  it('Tier 7 vs Tier 8: Minions prioritize idle enemy turret over idle enemy champion', () => {
    const world = createGameWorld();
    const tracker = new RecentCombatTracker();
    const simTime = 50;

    const myMinion: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      autoAttack: { attackRange: mobaToMeters(125), attackDamage: 12, cooldownRemaining: 0, attackSpeed: 1.25, projectileSpeed: 0 },
    };
    world.add(myMinion);

    // Idle enemy champion (2m away, very close!)
    const idleEnemyChamp: GameEntity = {
      id: 2,
      position: { x: 2, z: 0, yVisual: 0 },
      team: 'red',
      champion: { championId: 'kikicha' },
    };
    world.add(idleEnemyChamp);

    // Idle enemy turret (5m away)
    const idleTurret: GameEntity = {
      id: 3,
      position: { x: 5, z: 0, yVisual: 0 },
      team: 'red',
      objectiveState: { id: 'red_outer_turret', type: 'outer_turret', team: 'red', isActive: true, destroyed: false },
    };
    world.add(idleTurret);

    // Priority 7 (idle turret) beats Priority 8 (idle champion)!
    const target = evaluateMinionTarget(myMinion, world, tracker, simTime);
    expect(target?.id).toBe(idleTurret.id);
  });

  it('Tier 7 vs Tier 8: Minions prioritize active enemy inhibitor over idle enemy champion', () => {
    const world = createGameWorld();
    const tracker = new RecentCombatTracker();
    const simTime = 52;

    const myMinion: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      autoAttack: { attackRange: mobaToMeters(125), attackDamage: 12, cooldownRemaining: 0, attackSpeed: 1.25, projectileSpeed: 0 },
    };
    world.add(myMinion);

    // Idle enemy champion 2m away
    const idleChamp: GameEntity = {
      id: 2,
      position: { x: 2, z: 0, yVisual: 0 },
      team: 'red',
      champion: { championId: 'kikicha' },
    };
    world.add(idleChamp);

    // Active enemy inhibitor 5m away
    const inhibitor: GameEntity = {
      id: 3,
      position: { x: 5, z: 0, yVisual: 0 },
      team: 'red',
      objectiveState: { id: 'red_top_inhibitor', type: 'inhibitor', team: 'red', lane: 'top', isActive: true, destroyed: false },
    };
    world.add(inhibitor);

    // Inhibitor (Tier 7) must be prioritized over idle champion (Tier 8)
    const target = evaluateMinionTarget(myMinion, world, tracker, simTime);
    expect(target?.id).toBe(inhibitor.id);
  });

  it('Tier 7 vs Tier 8: Minions prioritize active enemy nexus over idle enemy champion', () => {
    const world = createGameWorld();
    const tracker = new RecentCombatTracker();
    const simTime = 53;

    const myMinion: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      autoAttack: { attackRange: mobaToMeters(125), attackDamage: 12, cooldownRemaining: 0, attackSpeed: 1.25, projectileSpeed: 0 },
    };
    world.add(myMinion);

    // Idle enemy champion 2m away
    const idleChamp: GameEntity = {
      id: 2,
      position: { x: 2, z: 0, yVisual: 0 },
      team: 'red',
      champion: { championId: 'kikicha' },
    };
    world.add(idleChamp);

    // Active enemy nexus 4m away
    const nexus: GameEntity = {
      id: 3,
      position: { x: 4, z: 0, yVisual: 0 },
      team: 'red',
      objectiveState: { id: 'red_nexus', type: 'nexus', team: 'red', isActive: true, destroyed: false },
    };
    world.add(nexus);

    // Nexus (Tier 7) must be prioritized over idle champion (Tier 8)
    const target = evaluateMinionTarget(myMinion, world, tracker, simTime);
    expect(target?.id).toBe(nexus.id);
  });

  it('Lane isolation: Minions in top lane do not target active bot lane inhibitor', () => {
    const world = createGameWorld();
    const tracker = new RecentCombatTracker();
    const simTime = 54;

    const topMinion: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      autoAttack: { attackRange: mobaToMeters(125), attackDamage: 12, cooldownRemaining: 0, attackSpeed: 1.25, projectileSpeed: 0 },
    };
    world.add(topMinion);

    // Active bot lane inhibitor nearby
    const botInhibitor: GameEntity = {
      id: 2,
      position: { x: 5, z: 0, yVisual: 0 },
      team: 'red',
      objectiveState: { id: 'red_bot_inhibitor', type: 'inhibitor', team: 'red', lane: 'bot', isActive: true, destroyed: false },
    };
    world.add(botInhibitor);

    // Top minion must NOT target bot lane inhibitor
    const target = evaluateMinionTarget(topMinion, world, tracker, simTime);
    expect(target).toBeNull();
  });

  it('maintains structure target stickiness: minion hitting a turret does NOT switch to arriving enemy minions', () => {
    const world = createGameWorld();
    const tracker = new RecentCombatTracker();
    const simTime = 55;

    const turret: GameEntity = {
      id: 2,
      position: { x: 3, z: 0, yVisual: 0 },
      team: 'red',
      objectiveState: { id: 'red_outer_turret', type: 'outer_turret', team: 'red', isActive: true, destroyed: false },
    };
    world.add(turret);

    const myMinion: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      autoAttack: { attackRange: mobaToMeters(125), attackDamage: 12, cooldownRemaining: 0, attackSpeed: 1.25, projectileSpeed: 0 },
      combatTarget: { targetEntityId: turret.id },
    };
    world.add(myMinion);

    // Newly arrived enemy minion in range
    const arrivingMinion: GameEntity = {
      id: 3,
      position: { x: 2, z: 0, yVisual: 0 },
      team: 'red',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(arrivingMinion);

    // Stickiness holds: minion continues hitting turret!
    const target = evaluateMinionTarget(myMinion, world, tracker, simTime, myMinion.combatTarget.targetEntityId);
    expect(target?.id).toBe(turret.id);
  });

  describe('Turret Targeting Rules', () => {
    it('prioritizes minions over champions when acquiring a new target', () => {
      const world = createGameWorld();
      const tracker = new RecentCombatTracker();
      const simTime = 30;

      const turret: GameEntity = {
        id: 10,
        position: { x: 0, z: 0, yVisual: 0 },
        team: 'blue',
        autoAttack: { attackRange: mobaToMeters(775), attackDamage: 152, cooldownRemaining: 0, attackSpeed: 0.83, projectileSpeed: mobaToMeters(1200) },
      };
      world.add(turret);

      const enemyChamp: GameEntity = {
        id: 11,
        position: { x: 4, z: 0, yVisual: 0 },
        team: 'red',
        champion: { championId: 'kikicha' },
      };
      world.add(enemyChamp);

      const enemyMinion: GameEntity = {
        id: 12,
        position: { x: 6, z: 0, yVisual: 0 },
        team: 'red',
        minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      };
      world.add(enemyMinion);

      // Even though champion is closer (4m vs 6m), turret prioritizes minions
      const targetId = selectTurretTarget(turret, undefined, world, tracker, simTime);
      expect(targetId).toBe(enemyMinion.id);
    });

    it('switches from targeting a minion to an enemy champion who attacks a friendly champion in turret range', () => {
      const world = createGameWorld();
      const tracker = new RecentCombatTracker();
      const simTime = 40;

      const turret: GameEntity = {
        id: 10,
        position: { x: 0, z: 0, yVisual: 0 },
        team: 'blue',
        autoAttack: { attackRange: mobaToMeters(775), attackDamage: 152, cooldownRemaining: 0, attackSpeed: 0.83, projectileSpeed: mobaToMeters(1200) },
      };
      world.add(turret);

      const allyChamp: GameEntity = {
        id: 11,
        position: { x: 3, z: 0, yVisual: 0 },
        team: 'blue',
        champion: { championId: 'kikicha' },
      };
      world.add(allyChamp);

      const enemyMinion: GameEntity = {
        id: 12,
        position: { x: 4, z: 0, yVisual: 0 },
        team: 'red',
        minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      };
      world.add(enemyMinion);

      const enemyChamp: GameEntity = {
        id: 13,
        position: { x: 6, z: 0, yVisual: 0 },
        team: 'red',
        champion: { championId: 'kikicha' },
      };
      world.add(enemyChamp);

      // Initially targeting minion
      let targetId = selectTurretTarget(turret, enemyMinion.id, world, tracker, simTime);
      expect(targetId).toBe(enemyMinion.id);

      // Enemy champion hits friendly champion inside turret range!
      tracker.recordAttack(enemyChamp.id, allyChamp.id, simTime);

      // Turret switches target to the aggressive enemy champion!
      targetId = selectTurretTarget(turret, enemyMinion.id, world, tracker, simTime);
      expect(targetId).toBe(enemyChamp.id);
    });

    it('does NOT switch champion targets when another enemy champion hits a friendly champion', () => {
      const world = createGameWorld();
      const tracker = new RecentCombatTracker();
      const simTime = 50;

      const turret: GameEntity = {
        id: 10,
        position: { x: 0, z: 0, yVisual: 0 },
        team: 'blue',
        autoAttack: { attackRange: mobaToMeters(775), attackDamage: 152, cooldownRemaining: 0, attackSpeed: 0.83, projectileSpeed: mobaToMeters(1200) },
      };
      world.add(turret);

      const allyChamp: GameEntity = {
        id: 11,
        position: { x: 3, z: 0, yVisual: 0 },
        team: 'blue',
        champion: { championId: 'kikicha' },
      };
      world.add(allyChamp);

      const enemyChampA: GameEntity = {
        id: 12,
        position: { x: 4, z: 0, yVisual: 0 },
        team: 'red',
        champion: { championId: 'kikicha' },
      };
      world.add(enemyChampA);

      const enemyChampB: GameEntity = {
        id: 13,
        position: { x: 6, z: 0, yVisual: 0 },
        team: 'red',
        champion: { championId: 'kikicha' },
      };
      world.add(enemyChampB);

      // Turret is already locked on enemyChampA
      // enemyChampB attacks allyChamp
      tracker.recordAttack(enemyChampB.id, allyChamp.id, simTime);

      // Turret must NOT shift champion targets! It maintains lock on enemyChampA
      const targetId = selectTurretTarget(turret, enemyChampA.id, world, tracker, simTime);
      expect(targetId).toBe(enemyChampA.id);
    });

    it('prioritizes siege minions over melee minions over caster minions regardless of distance', () => {
      const world = createGameWorld();
      const tracker = new RecentCombatTracker();
      const simTime = 60;

      const turret: GameEntity = {
        id: 10,
        position: { x: 0, z: 0, yVisual: 0 },
        team: 'blue',
        autoAttack: {
          attackRange: mobaToMeters(775),
          attackDamage: 152,
          cooldownRemaining: 0,
          attackSpeed: 0.83,
          projectileSpeed: mobaToMeters(1200),
        },
      };
      world.add(turret);

      const caster: GameEntity = {
        id: 11,
        position: { x: 3, z: 0, yVisual: 0 },
        team: 'red',
        minion: { type: 'ranged', lane: 'top', pathIndex: 0 },
      };
      const melee: GameEntity = {
        id: 12,
        position: { x: 5, z: 0, yVisual: 0 },
        team: 'red',
        minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      };
      const siege: GameEntity = {
        id: 13,
        position: { x: 7, z: 0, yVisual: 0 },
        team: 'red',
        minion: { type: 'siege', lane: 'top', pathIndex: 0 },
      };
      world.add(caster);
      world.add(melee);
      world.add(siege);

      // Siege wins over closer melee and caster
      expect(selectTurretTarget(turret, undefined, world, tracker, simTime)).toBe(siege.id);

      // Without siege, melee wins over closer caster
      world.remove(siege);
      expect(selectTurretTarget(turret, undefined, world, tracker, simTime)).toBe(melee.id);

      // Without melee, caster is targeted
      world.remove(melee);
      expect(selectTurretTarget(turret, undefined, world, tracker, simTime)).toBe(caster.id);
    });
  });
});
