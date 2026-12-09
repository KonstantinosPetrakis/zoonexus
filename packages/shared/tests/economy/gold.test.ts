import { describe, it, expect } from 'vitest';
import {
  calculatePassiveGold,
  calculatePvPBounties,
  calculateMinionBounty,
  calculateStructureBounty,
  STARTING_GOLD,
  PASSIVE_GOLD_PER_SECOND,
  ALTAR_CAPTURE_GLOBAL_GOLD,
  ALTAR_PASSIVE_KILL_BONUS_GOLD,
} from '../../src/economy/economy_math';

describe('economy_math', () => {
  it('correctly tracks constants', () => {
    expect(STARTING_GOLD).toBe(850);
    expect(PASSIVE_GOLD_PER_SECOND).toBe(1.6);
    expect(ALTAR_CAPTURE_GLOBAL_GOLD).toBe(80);
    expect(ALTAR_PASSIVE_KILL_BONUS_GOLD).toBe(3);
  });

  it('accumulates passive gold smoothly across ticks', () => {
    // 0.5s at 1.6g/s = 0.8g -> 0 granted, 0.8 remainder
    const t1 = calculatePassiveGold(0.5, 0.0);
    expect(t1.goldToGrant).toBe(0);
    expect(t1.newAccumulator).toBeCloseTo(0.8, 5);

    // Next 0.5s: 0.8 + 0.8 = 1.6g -> 1 granted, 0.6 remainder
    const t2 = calculatePassiveGold(0.5, t1.newAccumulator);
    expect(t2.goldToGrant).toBe(1);
    expect(t2.newAccumulator).toBeCloseTo(0.6, 5);

    // 10 seconds: 16 gold exactly
    const t10 = calculatePassiveGold(10.0, 0.0);
    expect(t10.goldToGrant).toBe(16);
    expect(t10.newAccumulator).toBeCloseTo(0.0, 5);
  });

  it('calculates PvP kill and assist bounties', () => {
    // Standard kill with 2 assists: 300g to killer, 150/2 = 75g per assist
    const b1 = calculatePvPBounties(false, 2);
    expect(b1.killerGold).toBe(300);
    expect(b1.assistGoldPerPlayer).toBe(75);

    // First Blood kill with 0 assists: 300 + 100 = 400g to killer, 0 assist
    const b2 = calculatePvPBounties(true, 0);
    expect(b2.killerGold).toBe(400);
    expect(b2.assistGoldPerPlayer).toBe(0);

    // First Blood kill with 3 assists: 400g to killer, 150/3 = 50g per assist
    const b3 = calculatePvPBounties(true, 3);
    expect(b3.killerGold).toBe(400);
    expect(b3.assistGoldPerPlayer).toBe(50);
  });

  it('calculates minion bounty growth per 90s cycle', () => {
    // Wave 1 (k=0)
    expect(calculateMinionBounty('melee', 0)).toBe(20);
    expect(calculateMinionBounty('ranged', 0)).toBe(17);
    expect(calculateMinionBounty('siege', 0)).toBe(45);

    // After 8 cycles (k=8, 12 minutes in):
    // Melee: 20 + 0.125 * 8 = 21g
    expect(calculateMinionBounty('melee', 8)).toBe(21);
    // Caster: 17 + 0.125 * 8 = 18g
    expect(calculateMinionBounty('ranged', 8)).toBe(18);
    // Siege: 45 + 0.35 * 8 = 47.8g
    expect(calculateMinionBounty('siege', 8)).toBe(47.8);

    // Caps: Melee caps at 24g, Caster at 20g
    expect(calculateMinionBounty('melee', 100)).toBe(24);
    expect(calculateMinionBounty('ranged', 100)).toBe(20);
  });

  it('calculates structure bounties correctly', () => {
    // Outer turret with 2 allies nearby: 100 / 2 = 50g each (local)
    const s1 = calculateStructureBounty('outer_turret', 2);
    expect(s1.isGlobal).toBe(false);
    expect(s1.killerOrLocalGoldPerPlayer).toBe(50);

    // Inhibitor turret with 1 ally: 100g local
    const s2 = calculateStructureBounty('inhibitor_turret', 1);
    expect(s2.isGlobal).toBe(false);
    expect(s2.killerOrLocalGoldPerPlayer).toBe(100);

    // Nexus turret: 100g global to each player
    const s3 = calculateStructureBounty('nexus_turret', 0);
    expect(s3.isGlobal).toBe(true);
    expect(s3.killerOrLocalGoldPerPlayer).toBe(100);

    // Inhibitor: 50g to killer
    const s4 = calculateStructureBounty('inhibitor', 0);
    expect(s4.isGlobal).toBe(false);
    expect(s4.killerOrLocalGoldPerPlayer).toBe(50);
  });
});
