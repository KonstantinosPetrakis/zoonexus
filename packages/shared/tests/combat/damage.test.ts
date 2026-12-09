import { describe, expect, it } from 'vitest';
import { calculateMitigatedDamage } from '../../src/combat/damage';

describe('Combat Damage Calculations', () => {
  it('applies true damage directly without resistance mitigation', () => {
    const damage = calculateMitigatedDamage({ rawAmount: 100, type: 'true' }, 50, 50);
    expect(damage).toBe(100);
  });

  it('correctly mitigates physical damage with positive armor', () => {
    // 100 / (100 + 40) = ~0.7142857 -> 100 * 0.7142857 = ~71.43
    const damage = calculateMitigatedDamage({ rawAmount: 100, type: 'physical' }, 40, 0);
    expect(damage).toBeCloseTo(71.43, 1);
  });

  it('correctly mitigates magic damage with positive magic resist', () => {
    // 100 / (100 + 100) = 0.5 -> 200 * 0.5 = 100
    const damage = calculateMitigatedDamage({ rawAmount: 200, type: 'magic' }, 0, 100);
    expect(damage).toBe(100);
  });

  it('handles negative resistances correctly', () => {
    // Negative resistance amplifies damage: 2 - 100 / (100 - (-25)) = 2 - 100/125 = 2 - 0.8 = 1.2
    const damage = calculateMitigatedDamage({ rawAmount: 100, type: 'physical' }, -25, 0);
    expect(damage).toBeCloseTo(120, 1);
  });

  it('returns 0 damage for non-positive raw amounts', () => {
    expect(calculateMitigatedDamage({ rawAmount: 0, type: 'physical' }, 10, 10)).toBe(0);
    expect(calculateMitigatedDamage({ rawAmount: -50, type: 'true' }, 10, 10)).toBe(0);
  });
});
