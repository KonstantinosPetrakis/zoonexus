export type MinionType = 'melee' | 'ranged' | 'siege';

export interface MinionDefinition {
  type: MinionType;
  maxHealth: number;
  armor: number;
  magicResist: number;
  attackDamage: number;
  attackRange: number; // MOBA units
  attackSpeed: number; // attacks per second
  projectileSpeed: number; // MOBA units
  moveSpeed: number; // MOBA units
  hpGrowthPer90s: number;
  adGrowthPer90s: number;
  baseBounty: number;
  bountyGrowthPer90s: number;
  bountyCap?: number;
  baseXP: number;
}

export interface MinionWorldStats {
  attackRange: number; // meters
  projectileSpeed: number; // meters/sec
  moveSpeed: number; // meters/sec
}
