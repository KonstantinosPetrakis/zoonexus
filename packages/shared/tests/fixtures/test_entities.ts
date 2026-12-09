import { GameEntity, GameWorld, createGameWorld } from '../../src/ecs/types';

let nextEntityId = 1;

export function createTestEntity(overrides: Partial<GameEntity> = {}): GameEntity {
  return {
    id: overrides.id ?? nextEntityId++,
    position: overrides.position ?? { x: 0, z: 0, yVisual: 0 },
    velocity: overrides.velocity ?? { vx: 0, vz: 0 },
    health: overrides.health ?? { current: 500, max: 500 },
    mana: overrides.mana ?? { current: 300, max: 300 },
    stats: overrides.stats ?? {
      attackDamage: 60,
      abilityPower: 0,
      armor: 30,
      magicResist: 30,
      moveSpeed: 330,
    },
    ...overrides,
  };
}

export function createTestWorldWithEntities(count = 2): { world: GameWorld; entities: GameEntity[] } {
  const world = createGameWorld();
  const entities: GameEntity[] = [];

  for (let i = 0; i < count; i++) {
    const entity = createTestEntity();
    world.add(entity);
    entities.push(entity);
  }

  return { world, entities };
}
