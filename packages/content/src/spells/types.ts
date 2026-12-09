import { DamageType, getPassiveMilestoneIndex, SpellSlot } from '@zoonexus/shared';

export type SpellCastType = 'passive' | 'target_unit' | 'ground_target' | 'direction' | 'self';
export type SpellIndicatorShape = 'circle' | 'line' | 'cone' | 'self_ring';

export interface SpellStatRow {
  label: string;
  value: string;
}

export interface BaseSpellDefinition {
  id: string;
  name: string;
  slot: SpellSlot;
  castType: SpellCastType;
  description: string;
  detailedDescription?: string;
  icon?: string;
  cooldownSeconds: number | number[];
  manaCost: number | number[];
  castTimeSeconds?: number;
  canHitStructures?: boolean;
  interruptsMovement?: boolean;
  indicatorShape?: SpellIndicatorShape;
  indicatorWidth?: number;
  indicatorAngleDeg?: number;
  statRows?: SpellStatRow[];
}

export interface PassiveMilestone {
  minLevel: number;
  charmDurationSeconds: number;
  mrShredPercent: number;
  baseDamage: number;
  apRatio: number;
}

export interface OnHitCharmPassiveDefinition extends BaseSpellDefinition {
  castType: 'passive';
  passiveKind: 'on_hit_charm';
  cooldownSeconds: number;
  milestoneLevels: readonly number[];
  milestones: PassiveMilestone[];
  charmDurationSeconds: number;
  bonusMagicDamage: number;
  apRatio: number;
}

export interface DotDamageReductionPassiveDefinition extends BaseSpellDefinition {
  castType: 'passive';
  passiveKind: 'dot_damage_reduction';
  cooldownSeconds: 0;
  milestoneLevels: readonly number[];
  damageReductionPercent: readonly number[];
  lingerSeconds: number;
}

export interface HarvestPickupPassiveDefinition extends BaseSpellDefinition {
  castType: 'passive';
  passiveKind: 'harvest_pickup';
  cooldownSeconds: number;
  milestoneLevels: readonly number[];
  spawnIntervalSeconds: readonly number[];
  manaRestoreMin: number;
  manaRestoreMax: number;
  attackSpeedBonus: readonly number[];
  empoweredAttackCount: number;
  buffDurationSeconds: number;
  basicCooldownRefundSeconds: number;
  spawnMinRadius: number;
  spawnMaxRadius: number;
  pickupRadius: number;
  lifetimeSeconds: number;
  maxActivePickups: number;
}

export type PassiveSpellDefinition =
  | OnHitCharmPassiveDefinition
  | DotDamageReductionPassiveDefinition
  | HarvestPickupPassiveDefinition;

export interface ProjectileSpellDefinition extends BaseSpellDefinition {
  castType: 'target_unit';
  range: number;
  projectileSpeed: number;
  baseDamage: number | number[];
  apRatio: number;
  damageType?: DamageType;
}

export interface GroundAoESpellDefinition extends BaseSpellDefinition {
  castType: 'ground_target';
  range: number;
  radius: number;
  delaySeconds?: number;
  baseDamage: number | number[];
  apRatio: number;
  damageType?: DamageType;
  durationSeconds?: number;
  tickIntervalSeconds?: number;
  damagePerTick?: number;
  apRatioPerTick?: number;
}

export interface SelfBuffSpellDefinition extends BaseSpellDefinition {
  castType: 'self';
  durationSeconds: number;
  bonusAttackRange?: number | number[];
  onHitMaxHpPercent?: number | number[];
  onHitApPercentPer100Ap?: number;
  moveSpeedBonusPercent?: number | number[];
  moveSpeedDecay?: boolean;
  moveSpeedChampionDamagePenaltyFactor?: number;
  healBase?: number | number[];
  healBonusAdRatio?: number;
  healMissingHpPercent?: number;
  onHitBonusDamage?: number;
  apRatio?: number;
  damageType?: DamageType;
  locomotionClipOverride?: 'move_hop';
}

export interface DashSpellDefinition extends BaseSpellDefinition {
  castType: 'ground_target';
  range: number;
  dashSpeed: number;
  impactRadius: number;
  isUnstoppable?: boolean;
  baseDamage: number | number[];
  apRatio: number;
  damageType?: DamageType;
  slowPercent?: number | number[];
  slowDurationSeconds?: number;
  slowDecay?: boolean;
}

export interface ConeAoESpellDefinition extends BaseSpellDefinition {
  castType: 'direction';
  archetype: 'cone_aoe';
  range: number;
  coneAngleDeg: number;
  durationSeconds?: number;
  tickIntervalSeconds?: number;
  stackIntervalSeconds?: number;
  followCaster?: boolean;
  baseDamage?: number | number[];
  apRatio?: number;
  damageType: DamageType;
  burnDamagePerSec: number[];
  burnApRatioPerSec: number;
  burnDurationSeconds: number;
  burnMaxStacks: number;
}

export interface ShieldZoneSpellDefinition extends BaseSpellDefinition {
  castType: 'self';
  archetype: 'shield_zone';
  radius: number;
  durationSeconds: number;
  followCaster: boolean;
  shieldBase: number[];
  shieldBonusHpRatio?: number;
  shieldMaxHpRatio?: number | number[];
  shieldDurationSeconds: number;
}

export interface HookProjectileSpellDefinition extends BaseSpellDefinition {
  castType: 'direction';
  archetype: 'hook_projectile';
  range: number;
  width: number;
  projectileSpeed: number;
  pullSpeed: number;
  pullStopDistance: number;
  pierceAllEnemies: boolean;
  baseDamage: number[];
  bonusHpRatio: number;
  damageType: DamageType;
  slowPercent: number[];
  slowDurationSeconds: number;
}

export interface ChanneledZoneSpellDefinition extends BaseSpellDefinition {
  castType: 'self';
  archetype: 'channeled_zone';
  channelDurationSeconds: number;
  interruptibleOnMove: boolean;
  radius: number;
  tickIntervalSeconds: number;
  pullSpeedPerSec: number;
  zoneDamagePerSec: number[];
  zoneBonusHpRatioPerSec: number;
  damageType: DamageType;
  slowPercent: number;
  attackSpeedSlowPercent: number[];
  allyShieldBase: number[];
  allyShieldBonusHpRatio: number;
  allyShieldDurationSeconds: number;
  allyBonusArmor: number[];
  allyBonusMr: number[];
}

export interface LineSkillshotSpellDefinition extends BaseSpellDefinition {
  castType: 'direction';
  archetype: 'line_skillshot';
  range: number;
  width: number;
  projectileSpeed: number;
  isGlobal?: boolean;
  championsOnly?: boolean;
  baseDamage: number[];
  bonusAdRatio: number;
  damageType: DamageType;
  maxDistanceScale?: number;
  maxScaleDistanceMoba?: number;
  explosionRadius?: number;
  innerRadius?: number;
  outerSplashMultiplier?: number;
  missingHpPercent?: number[];
}

export interface TrapSpellDefinition extends BaseSpellDefinition {
  castType: 'ground_target';
  archetype: 'trap';
  range: number;
  triggerRadius: number;
  maxCharges: number;
  rechargeSeconds: number[];
  maxActiveTraps: number;
  armDelaySeconds: number;
  lifetimeSeconds: number;
  rootDurationSeconds: number;
  revealDurationSeconds: number;
  baseDamage: number[];
  bonusAdRatio: number;
  damageType: DamageType;
}

export type AnySpellDefinition =
  | PassiveSpellDefinition
  | ProjectileSpellDefinition
  | GroundAoESpellDefinition
  | SelfBuffSpellDefinition
  | DashSpellDefinition
  | ConeAoESpellDefinition
  | ShieldZoneSpellDefinition
  | HookProjectileSpellDefinition
  | ChanneledZoneSpellDefinition
  | LineSkillshotSpellDefinition
  | TrapSpellDefinition;

/**
 * Extracts a spell numeric value at a given rank (1-indexed).
 * If the value is an array, clamps to valid rank index. If rank is 0 (unlearned), returns rank 1 value.
 */
export function getSpellRankValue(value: number | number[], rank: number): number {
  if (!Array.isArray(value)) return value;
  if (value.length === 0) return 0;
  const index = Math.max(0, Math.min(value.length - 1, rank > 0 ? rank - 1 : 0));
  return value[index]!;
}

/**
 * Standard League of Legends / Harvest Valley ability upgrade check.
 * Basic abilities (Q, W, E): Max rank 5. Rank r (1..5) requires champion level >= 2r - 1.
 * Ultimate (R): Max rank 3. Ranks 1, 2, 3 require champion levels 6, 11, 16.
 */
export function canUpgradeSpell(
  slot: 'Q' | 'W' | 'E' | 'R',
  currentRank: number,
  championLevel: number,
  availablePoints: number
): boolean {
  if (availablePoints <= 0) return false;

  if (slot === 'R') {
    if (currentRank >= 3) return false;
    if (currentRank === 0) return championLevel >= 6;
    if (currentRank === 1) return championLevel >= 11;
    if (currentRank === 2) return championLevel >= 16;
    return false;
  }

  // Basic abilities (Q, W, E)
  if (currentRank >= 5) return false;
  const requiredLevel = 2 * (currentRank + 1) - 1;
  return championLevel >= requiredLevel;
}

/**
 * Resolves milestone index for a champion passive (defaulting to 1/7/13 if levels omitted).
 */
export function getPassiveMilestone(
  level: number,
  milestoneLevels: readonly number[] = [1, 7, 13]
): number {
  return getPassiveMilestoneIndex(level, milestoneLevels);
}
