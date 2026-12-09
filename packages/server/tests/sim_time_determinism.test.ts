import { describe, expect, it } from 'vitest';
import {
  createGameWorld,
  createInitialItemInventory,
  GameEntity,
  grantItemShield,
  isEntityGhosted,
  HARVEST_VALLEY_MAP,
} from '@zoonexus/shared';
import { ItemPassiveEngine } from '../src/items/passive_engine';
import { ShopManager } from '../src/items/shop_manager';
import { SpellController } from '../src/spells/spell_controller';

describe('Simulation Time Determinism & Shield Expiry', () => {
  it('expires itemShield and Barrier shield via simDt without waiting on Date.now()', () => {
    const world = createGameWorld();
    const shop = new ShopManager();
    const passive = new ItemPassiveEngine();
    const spells = new SpellController();

    const champ: GameEntity = {
      id: 1,
      team: 'blue',
      position: { x: 0, yVisual: 0, z: 0 },
      health: { current: 600, max: 600 },
      mana: { current: 400, max: 400 },
      stats: { attackDamage: 55, abilityPower: 0, armor: 22, magicResist: 30, moveSpeed: 340 },
      progression: { level: 1, currentXP: 0, targetXP: 180, totalXP: 0 },
      champion: { championId: 'kikicha' },
      itemInventory: createInitialItemInventory(),
    };
    world.add(champ);
    spells.initializeChampionSpells(champ, 'kikicha', 1, { D: 'barrier', F: 'ghost' });

    grantItemShield(champ, 'generic', 250, 1.5);
    expect(champ.itemShield?.generic?.current).toBe(250);
    expect(champ.itemShield?.generic?.remainingDuration).toBe(1.5);

    const callbacks = {
      grantGold: () => {},
      onEntityDeath: () => {},
    };

    passive.step(world, 1.0, 1.0, HARVEST_VALLEY_MAP, shop, callbacks);
    expect(champ.itemShield?.generic?.current).toBe(250);

    passive.step(world, 0.6, 1.6, HARVEST_VALLEY_MAP, shop, callbacks);
    expect(champ.itemShield?.generic).toBeUndefined();

    // Barrier & Ghost expire strictly via simDt
    let nextId = 10;
    expect(spells.castSpell(champ, 'D', world, () => nextId++, HARVEST_VALLEY_MAP)).toBe(true);
    expect(spells.castSpell(champ, 'F', world, () => nextId++, HARVEST_VALLEY_MAP)).toBe(true);
    expect(champ.shield?.current).toBeGreaterThan(0);
    expect(isEntityGhosted(champ)).toBe(true);

    spells.step(world, 2.1, HARVEST_VALLEY_MAP, () => {});
    expect(champ.shield).toBeUndefined();
    expect(isEntityGhosted(champ)).toBe(true);

    spells.step(world, 8.0, HARVEST_VALLEY_MAP, () => {});
    expect(isEntityGhosted(champ)).toBe(false);
  });
});
