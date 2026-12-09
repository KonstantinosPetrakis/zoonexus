/**
 * League of Legends Season 4 Summoner Spell mathematical formulas and scaling utilities.
 */

export function calculateIgniteDamage(championLevel: number): number {
  const level = Math.max(1, Math.min(18, Math.floor(championLevel)));
  return 50 + 20 * level;
}

export function calculateIgniteTickDamage(championLevel: number): number {
  return calculateIgniteDamage(championLevel) / 5;
}

export function calculateSmiteDamage(championLevel: number): number {
  const level = Math.max(1, Math.min(18, Math.floor(championLevel)));
  if (level <= 5) {
    return 390 + 20 * (level - 1);
  }
  return 470 + 40 * (level - 5);
}

export function calculateHealAmount(championLevel: number): number {
  const level = Math.max(1, Math.min(18, Math.floor(championLevel)));
  return 75 + 15 * level;
}

export function calculateBarrierShield(championLevel: number): number {
  const level = Math.max(1, Math.min(18, Math.floor(championLevel)));
  return 95 + 20 * level;
}
