import { describe, expect, it, vi } from 'vitest';
import {
  createGameWorld,
  GameEntity,
  GameEventBus,
  STARTING_GOLD,
  ALTAR_CAPTURE_GLOBAL_GOLD,
  ALTAR_PASSIVE_KILL_BONUS_GOLD,
  MAGE_BASELINE_ARCHETYPE,
  computeChampionStats,
} from '@zoonexus/shared';
import { EconomyManager } from '../src/economy/economy_manager';
import { AltarManager } from '../src/altars/altar_manager';

describe('Core MOBA Gameplay Integration Suite', () => {
  it('integrates Altar capture, passive bonus gold, and global payout', () => {
    const world = createGameWorld();
    const eventBus = new GameEventBus();
    const economy = new EconomyManager();
    const altars = new AltarManager();

    let entityIdCounter = 1;
    const nextEntityId = () => entityIdCounter++;

    // Create 3 Blue champions and 3 Red champions
    const blueChamp1: GameEntity = {
      id: nextEntityId(),
      team: 'blue',
      position: { x: -59.96, z: -19.09, yVisual: 0 }, // West altar location
      champion: { championId: 'kikicha' },
      progression: { level: 1, currentXP: 0, targetXP: 280, totalXP: 0 },
      wallet: { currentGold: STARTING_GOLD, totalGoldEarned: STARTING_GOLD, passiveGoldDebt: 0 },
    };
    const blueChamp2: GameEntity = {
      id: nextEntityId(),
      team: 'blue',
      position: { x: 0, z: 0, yVisual: 0 },
      champion: { championId: 'kikicha' },
      progression: { level: 1, currentXP: 0, targetXP: 280, totalXP: 0 },
      wallet: { currentGold: STARTING_GOLD, totalGoldEarned: STARTING_GOLD, passiveGoldDebt: 0 },
    };
    const redChamp1: GameEntity = {
      id: nextEntityId(),
      team: 'red',
      position: { x: 50, z: 0, yVisual: 0 },
      champion: { championId: 'kikicha' },
      progression: { level: 1, currentXP: 0, targetXP: 280, totalXP: 0 },
      wallet: { currentGold: STARTING_GOLD, totalGoldEarned: STARTING_GOLD, passiveGoldDebt: 0 },
    };

    world.add(blueChamp1);
    world.add(blueChamp2);
    world.add(redChamp1);

    altars.initialize(world, nextEntityId);
    economy.initialize(
      world,
      eventBus,
      (team) => altars.hasAltarBuff(team),
      vi.fn()
    );

    // Initial check: Altars locked before 3:00 (180s)
    altars.step(world, 1.0, 100, eventBus, vi.fn());
    expect(altars.hasAltarBuff('blue')).toBe(false);

    // Step to 180s: Unlocks
    altars.step(world, 1.0, 180, eventBus, vi.fn());

    // BlueChamp1 is on West Altar (-35, 0). Capture takes ~8.5s with 1 champ.
    // Simulate 9 seconds of capture
    for (let t = 0; t < 9; t++) {
      altars.step(world, 1.0, 181 + t, eventBus, vi.fn());
    }

    // West Altar should now be captured by Blue!
    expect(altars.hasAltarBuff('blue')).toBe(true);
    // Both blue players get 80 gold globally
    expect(blueChamp1.wallet?.currentGold).toBe(STARTING_GOLD + ALTAR_CAPTURE_GLOBAL_GOLD);
    expect(blueChamp2.wallet?.currentGold).toBe(STARTING_GOLD + ALTAR_CAPTURE_GLOBAL_GOLD);
    expect(redChamp1.wallet?.currentGold).toBe(STARTING_GOLD);

    // Now BlueChamp1 kills a minion: should receive base 20g + 3g altar bonus
    eventBus.emit('minion:kill', {
      gameTime: 200,
      victimId: 999,
      killerId: blueChamp1.id,
      killerTeam: 'blue',
      minionType: 'melee',
      position: { x: -35, z: 0 },
    });

    expect(blueChamp1.wallet?.currentGold).toBe(
      STARTING_GOLD + ALTAR_CAPTURE_GLOBAL_GOLD + 20 + ALTAR_PASSIVE_KILL_BONUS_GOLD
    );
    expect(blueChamp1.combatStats?.minionKills).toBe(1);

    eventBus.emit('monster:kill', {
      gameTime: 210,
      victimId: 1000,
      killerId: blueChamp1.id,
      campId: 'blue_wolves',
      monsterId: 'wolf',
      monsterLevel: 2,
      isEpicBoss: false,
      position: { x: -35, z: 0 },
    });
    expect(blueChamp1.combatStats?.monsterKills).toBe(1);
  });

  it('correctly processes PvP kills with First Blood bonus and XP leveling', () => {
    const world = createGameWorld();
    const eventBus = new GameEventBus();
    const economy = new EconomyManager();
    const chatBroadcast = vi.fn();

    const killer: GameEntity = {
      id: 1,
      team: 'blue',
      position: { x: 0, z: 0, yVisual: 0 },
      champion: { championId: 'kikicha' },
      health: { current: 550, max: 550 },
      mana: { current: 420, max: 420 },
      stats: { attackDamage: 52, abilityPower: 0, armor: 21, magicResist: 30, moveSpeed: 335 },
      autoAttack: { attackRange: 19.25, attackDamage: 52, cooldownRemaining: 0, attackSpeed: 0.625, projectileSpeed: 20 },
      progression: { level: 1, currentXP: 0, targetXP: 280, totalXP: 0 },
      wallet: { currentGold: 850, totalGoldEarned: 850, passiveGoldDebt: 0 },
    };

    const assistAlly: GameEntity = {
      id: 2,
      team: 'blue',
      position: { x: 5, z: 0, yVisual: 0 },
      champion: { championId: 'kikicha' },
      progression: { level: 1, currentXP: 0, targetXP: 280, totalXP: 0 },
      wallet: { currentGold: 850, totalGoldEarned: 850, passiveGoldDebt: 0 },
    };

    const victim: GameEntity = {
      id: 3,
      team: 'red',
      position: { x: 2, z: 0, yVisual: 0 },
      champion: { championId: 'kikicha' },
      progression: { level: 2, currentXP: 0, targetXP: 380, totalXP: 280 },
      wallet: { currentGold: 850, totalGoldEarned: 850, passiveGoldDebt: 0 },
    };

    world.add(killer);
    world.add(assistAlly);
    world.add(victim);

    economy.initialize(world, eventBus, () => false, chatBroadcast);

    // Dispatch First Blood PvP Kill: Killer Level 1, Victim Level 2
    eventBus.emit('champion:kill', {
      gameTime: 120,
      victimId: victim.id,
      killerId: killer.id,
      killerTeam: 'blue',
      assistIds: [assistAlly.id],
      isFirstBlood: true,
      victimLevel: 2,
      killerLevel: 1,
    });

    // Killer gets 300 base + 100 First Blood = 400g
    expect(killer.wallet?.currentGold).toBe(850 + 400);
    // Assist ally gets 150 assist pool / 1 = 150g
    expect(assistAlly.wallet?.currentGold).toBe(850 + 150);

    // XP: Victim is level 2 (interval = 280).
    // base = 0.45 * 280 = 126. Level diff = 1 -> underdog bonus = 126 * (1 + 0.16) = 146.
    expect(killer.progression?.totalXP).toBe(146);
    expect(killer.combatStats?.kills).toBe(1);
    expect(assistAlly.combatStats?.assists).toBe(1);
  });

  it('correctly grants structure bounties and ensures 0 XP is awarded', () => {
    const world = createGameWorld();
    const eventBus = new GameEventBus();
    const economy = new EconomyManager();

    const blue1: GameEntity = {
      id: 1,
      team: 'blue',
      position: { x: 10, z: 10, yVisual: 0 },
      champion: { championId: 'kikicha' },
      progression: { level: 1, currentXP: 0, targetXP: 280, totalXP: 0 },
      wallet: { currentGold: 850, totalGoldEarned: 850, passiveGoldDebt: 0 },
    };
    const blue2: GameEntity = {
      id: 2,
      team: 'blue',
      position: { x: 12, z: 10, yVisual: 0 },
      champion: { championId: 'kikicha' },
      progression: { level: 1, currentXP: 0, targetXP: 280, totalXP: 0 },
      wallet: { currentGold: 850, totalGoldEarned: 850, passiveGoldDebt: 0 },
    };

    world.add(blue1);
    world.add(blue2);

    economy.initialize(world, eventBus, () => false, vi.fn());

    // Destroy outer turret: 100g split among 2 nearby allies = 50g each
    eventBus.emit('objective:destroyed', {
      gameTime: 300,
      objectiveId: 'red_top_turret',
      objectiveType: 'outer_turret',
      team: 'red',
      killerTeam: 'blue',
      position: { x: 11, z: 10 },
    });

    expect(blue1.wallet?.currentGold).toBe(850 + 50);
    expect(blue2.wallet?.currentGold).toBe(850 + 50);
    // Structures grant 0 XP
    expect(blue1.progression?.totalXP).toBe(0);
    expect(blue2.progression?.totalXP).toBe(0);
  });
});
