export type DamageType = 'physical' | 'magic' | 'true';

export interface DamageInstance {
  rawAmount: number;
  type: DamageType;
  sourceEntityId?: number;
  isAutoAttack?: boolean;
  isCritical?: boolean;
  isSingleTarget?: boolean;
  isDoT?: boolean;
  spellKey?: string;
  bypassSpellShield?: boolean;
  bypassProtections?: boolean;
}

export interface EntityStats {
  attackDamage: number;
  abilityPower: number;
  armor: number;
  magicResist: number;
  moveSpeed: number;
  bonusHealth?: number;
  bonusAttackDamage?: number;
  healthRegenPer5s?: number;
  manaRegenPer5s?: number;
  tenacity?: number;
  attackSpeed?: number;
  attackRange?: number;
  cooldownReduction?: number;
  summonerCooldownReduction?: number;
  critChance?: number;
  critDamageMultiplier?: number;
  armorPenFlat?: number;
  armorPenPercent?: number;
  magicPenFlat?: number;
  magicPenPercent?: number;
  lifeSteal?: number;
  spellVamp?: number;
  omnivamp?: number;
  healAndShieldPower?: number;
  goldPer10s?: number;
  selfHealingMultiplier?: number;
  physicalVampVsChampions?: number;
  critDamageReduction?: number;
  autoAttackDamageReduction?: number;
  hasOverhealShield?: boolean;
  gargoyleDamagePenalty?: number;
  eternityManaRestoreRatio?: number;
  deathsDanceBleedRatio?: number;
  madnessDamageAmp?: number;
  hasAbyssalMagicAmp?: boolean;
  hasAdaptiveHelm?: boolean;
}

export type ObjectiveType =
  | 'outer_turret'
  | 'inhibitor_turret'
  | 'inhibitor'
  | 'nexus_turret'
  | 'nexus'
  | 'fountain_turret';

export type Lane = 'top' | 'bot';
export type PlayableTeam = 'blue' | 'red';

export function isPlayableTeam(team: unknown): team is PlayableTeam {
  return team === 'blue' || team === 'red';
}

export interface ObjectiveDefinition {
  id: string;
  name: string;
  type: ObjectiveType;
  team: 'blue' | 'red';
  lane?: Lane;
  maxHealth: number;
  healthRegenPer5s?: number;
  armor: number;
  magicResist: number;
  attackDamage: number;
  attackRange: number;
  attackSpeed: number;
  projectileSpeed: number;
  untargetable?: boolean;
}

export interface ObjectiveState {
  id: string;
  type: ObjectiveType;
  team: 'blue' | 'red';
  lane?: Lane;
  isActive: boolean;
  destroyed: boolean;
  untargetable?: boolean;
  respawnRemainingMs?: number;
}
