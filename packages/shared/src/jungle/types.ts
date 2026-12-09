import { PURE_ENTITY_DEFINITIONS } from '../entities';

export const BRAMBLEHORN_BUFF_ID = 'primal_harvest';
export const BRAMBLEHORN_SHRED_DEBUFF_ID = 'bramblehorn_shred';
export const BRAMBLEHORN_SHOCKWAVE_RADIUS_MOBA = 425; // ~7.65m pit AoE slam radius
export const BRAMBLEHORN_SHOCKWAVE_COOLDOWN_SEC = 8;
export const BRAMBLEHORN_SHOCKWAVE_WINDUP_SEC = 0.68; // matches hoofImpact in bramblehornAnimation.ts
export const BRAMBLEHORN_SHOCKWAVE_DAMAGE_MULT = 1.35;
export const BRAMBLEHORN_SHRED_RANGED_STACKS = 4;
export const BRAMBLEHORN_SHRED_SHOCKWAVE_STACKS = 15;
export const BRAMBLEHORN_SHRED_MAX_STACKS = 60;
export const BRAMBLEHORN_SHRED_DURATION_SEC = 6;

export type MonsterTypeId =
  | 'big_golem'
  | 'small_golem'
  | 'giant_wolf'
  | 'lesser_wolf'
  | 'big_wraith'
  | 'lesser_wraith'
  | 'vilemaw';

export interface MonsterDefinition {
  type: MonsterTypeId;
  name: string;
  baseHealth: number;
  hpGrowthPerLevel: number;
  baseAttackDamage: number;
  adGrowthPerLevel: number;
  attackSpeed: number;
  armor: number;
  magicResist: number;
  moveSpeed: number;
  attackRange: number; // in MOBA units
  projectileSpeed: number; // in MOBA units (0 for melee)
  goldPayout: number;
  baseXpPayout: number;
  isEpicBoss: boolean;
}

export interface CampMonsterSpawnInfo {
  type: MonsterTypeId;
  offset: { x: number; z: number };
}

export interface JungleCampDefinition {
  id: string;
  name: string;
  position: { x: number; z: number };
  leashRadius: number; // in world meters
  initialSpawnSeconds: number; // 100s (1:40)
  respawnSeconds: number; // 50s after full clear
  monsters: CampMonsterSpawnInfo[];
}

export const MONSTER_DEFINITIONS: Record<MonsterTypeId, MonsterDefinition> = {
  big_golem: {
    type: 'big_golem',
    name: 'Big Golem',
    baseHealth: 1250,
    hpGrowthPerLevel: 135,
    baseAttackDamage: 54,
    adGrowthPerLevel: 3.2,
    attackSpeed: PURE_ENTITY_DEFINITIONS.monster_big_golem.combat.baseAttackSpeed,
    armor: 12,
    magicResist: 0,
    moveSpeed: PURE_ENTITY_DEFINITIONS.monster_big_golem.combat.baseMoveSpeed,
    attackRange: PURE_ENTITY_DEFINITIONS.monster_big_golem.combat.baseAttackRange,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.monster_big_golem.combat.baseProjectileSpeed,
    goldPayout: 69,
    baseXpPayout: 135,
    isEpicBoss: false,
  },
  small_golem: {
    type: 'small_golem',
    name: 'Small Golem',
    baseHealth: 500,
    hpGrowthPerLevel: 55,
    baseAttackDamage: 32,
    adGrowthPerLevel: 1.8,
    attackSpeed: PURE_ENTITY_DEFINITIONS.monster_small_golem.combat.baseAttackSpeed,
    armor: 8,
    magicResist: 0,
    moveSpeed: PURE_ENTITY_DEFINITIONS.monster_small_golem.combat.baseMoveSpeed,
    attackRange: PURE_ENTITY_DEFINITIONS.monster_small_golem.combat.baseAttackRange,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.monster_small_golem.combat.baseProjectileSpeed,
    goldPayout: 21,
    baseXpPayout: 55,
    isEpicBoss: false,
  },
  giant_wolf: {
    type: 'giant_wolf',
    name: 'Giant Wolf',
    baseHealth: 850,
    hpGrowthPerLevel: 90,
    baseAttackDamage: 40,
    adGrowthPerLevel: 2.5,
    attackSpeed: PURE_ENTITY_DEFINITIONS.monster_giant_wolf.combat.baseAttackSpeed,
    armor: 9,
    magicResist: 0,
    moveSpeed: PURE_ENTITY_DEFINITIONS.monster_giant_wolf.combat.baseMoveSpeed,
    attackRange: PURE_ENTITY_DEFINITIONS.monster_giant_wolf.combat.baseAttackRange,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.monster_giant_wolf.combat.baseProjectileSpeed,
    goldPayout: 51,
    baseXpPayout: 100,
    isEpicBoss: false,
  },
  lesser_wolf: {
    type: 'lesser_wolf',
    name: 'Lesser Wolf',
    baseHealth: 300,
    hpGrowthPerLevel: 32,
    baseAttackDamage: 16,
    adGrowthPerLevel: 1.0,
    attackSpeed: PURE_ENTITY_DEFINITIONS.monster_lesser_wolf.combat.baseAttackSpeed,
    armor: 6,
    magicResist: 0,
    moveSpeed: PURE_ENTITY_DEFINITIONS.monster_lesser_wolf.combat.baseMoveSpeed,
    attackRange: PURE_ENTITY_DEFINITIONS.monster_lesser_wolf.combat.baseAttackRange,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.monster_lesser_wolf.combat.baseProjectileSpeed,
    goldPayout: 17,
    baseXpPayout: 40,
    isEpicBoss: false,
  },
  big_wraith: {
    type: 'big_wraith',
    name: 'Big Wraith',
    baseHealth: 700,
    hpGrowthPerLevel: 75,
    baseAttackDamage: 35,
    adGrowthPerLevel: 2.2,
    attackSpeed: PURE_ENTITY_DEFINITIONS.monster_big_wraith.combat.baseAttackSpeed,
    armor: 15,
    magicResist: 0,
    moveSpeed: PURE_ENTITY_DEFINITIONS.monster_big_wraith.combat.baseMoveSpeed,
    attackRange: PURE_ENTITY_DEFINITIONS.monster_big_wraith.combat.baseAttackRange,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.monster_big_wraith.combat.baseProjectileSpeed,
    goldPayout: 45,
    baseXpPayout: 95,
    isEpicBoss: false,
  },
  lesser_wraith: {
    type: 'lesser_wraith',
    name: 'Lesser Wraith',
    baseHealth: 220,
    hpGrowthPerLevel: 25,
    baseAttackDamage: 14,
    adGrowthPerLevel: 0.9,
    attackSpeed: PURE_ENTITY_DEFINITIONS.monster_lesser_wraith.combat.baseAttackSpeed,
    armor: 5,
    magicResist: 0,
    moveSpeed: PURE_ENTITY_DEFINITIONS.monster_lesser_wraith.combat.baseMoveSpeed,
    attackRange: PURE_ENTITY_DEFINITIONS.monster_lesser_wraith.combat.baseAttackRange,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.monster_lesser_wraith.combat.baseProjectileSpeed,
    goldPayout: 17,
    baseXpPayout: 40,
    isEpicBoss: false,
  },
  vilemaw: {
    type: 'vilemaw',
    name: 'Vilemaw',
    baseHealth: 5500,
    hpGrowthPerLevel: 325,
    baseAttackDamage: 120,
    adGrowthPerLevel: 6.0,
    attackSpeed: PURE_ENTITY_DEFINITIONS.monster_vilemaw.combat.baseAttackSpeed,
    armor: 60,
    magicResist: 40,
    moveSpeed: PURE_ENTITY_DEFINITIONS.monster_vilemaw.combat.baseMoveSpeed,
    attackRange: PURE_ENTITY_DEFINITIONS.monster_vilemaw.combat.baseAttackRange,
    projectileSpeed: PURE_ENTITY_DEFINITIONS.monster_vilemaw.combat.baseProjectileSpeed,
    goldPayout: 190, // direct to killer
    baseXpPayout: 285, // global team XP
    isEpicBoss: true,
  },
};
