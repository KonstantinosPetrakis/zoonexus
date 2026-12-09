import { describe, expect, it } from 'vitest';
import {
  createGameWorld,
  GameEntity,
  computeEffectiveStats,
  TURRET_MINION_VULNERABILITY_ID,
  hasNearbyEnemyMinions,
  registerPassive,
  PassiveDefinition,
} from '../../src';

describe('Passive Framework & Turret Backdoor Protection', () => {
  it('applies reinforced armor to turret when no enemy minions are nearby', () => {
    const world = createGameWorld();

    const turret: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      stats: {
        attackDamage: 152,
        abilityPower: 0,
        armor: 40,
        magicResist: 40,
        moveSpeed: 0,
      },
      passives: [TURRET_MINION_VULNERABILITY_ID],
    };
    world.add(turret);

    expect(hasNearbyEnemyMinions(turret, world)).toBe(false);

    const effective = computeEffectiveStats(turret, world);
    // Base 40 + 60 reinforced armor = 100
    expect(effective.armor).toBe(100);
    expect(effective.magicResist).toBe(100);
  });

  it('drops turret armor when enemy minion is within proximity (800 MOBA units)', () => {
    const world = createGameWorld();

    const turret: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      stats: {
        attackDamage: 152,
        abilityPower: 0,
        armor: 40,
        magicResist: 40,
        moveSpeed: 0,
      },
      passives: [TURRET_MINION_VULNERABILITY_ID],
    };
    world.add(turret);

    // Enemy minion 5m away (inside 800-unit / 9.6m proximity range)
    const enemyMinion: GameEntity = {
      id: 2,
      position: { x: 5, z: 0, yVisual: 0 },
      team: 'red',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(enemyMinion);

    expect(hasNearbyEnemyMinions(turret, world)).toBe(true);

    const effective = computeEffectiveStats(turret, world);
    // Armor drops back to standard 40
    expect(effective.armor).toBe(40);
    expect(effective.magicResist).toBe(40);
  });

  it('ignores dead enemy minions and allied minions for armor drop', () => {
    const world = createGameWorld();

    const turret: GameEntity = {
      id: 1,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      stats: {
        attackDamage: 152,
        abilityPower: 0,
        armor: 40,
        magicResist: 40,
        moveSpeed: 0,
      },
      passives: [TURRET_MINION_VULNERABILITY_ID],
    };
    world.add(turret);

    // Allied minion nearby
    const alliedMinion: GameEntity = {
      id: 2,
      position: { x: 10, z: 0, yVisual: 0 },
      team: 'blue',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
    };
    world.add(alliedMinion);

    // Dead enemy minion nearby
    const deadEnemyMinion: GameEntity = {
      id: 3,
      position: { x: 12, z: 0, yVisual: 0 },
      team: 'red',
      minion: { type: 'melee', lane: 'top', pathIndex: 0 },
      deathState: { isDead: true, respawnAt: 0 },
    };
    world.add(deadEnemyMinion);

    expect(hasNearbyEnemyMinions(turret, world)).toBe(false);

    const effective = computeEffectiveStats(turret, world);
    expect(effective.armor).toBe(100);
  });

  it('supports custom extensible passives for champions and items', () => {
    const customPassive: PassiveDefinition = {
      id: 'rabadon_multiplier',
      name: 'Rabadon Multiplier',
      description: '+35% Ability Power',
      modifyStats: (_entity, _world, current) => {
        return { abilityPower: Math.round(current.abilityPower * 1.35) };
      },
    };
    registerPassive(customPassive);

    const world = createGameWorld();
    const mage: GameEntity = {
      id: 10,
      position: { x: 0, z: 0, yVisual: 0 },
      team: 'blue',
      stats: {
        attackDamage: 50,
        abilityPower: 100,
        armor: 30,
        magicResist: 30,
        moveSpeed: 330,
      },
      passives: ['rabadon_multiplier'],
    };
    world.add(mage);

    const effective = computeEffectiveStats(mage, world);
    expect(effective.abilityPower).toBe(135);
  });
});
