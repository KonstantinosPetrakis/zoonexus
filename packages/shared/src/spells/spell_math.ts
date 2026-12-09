import { Vector2D, distance2D } from '../math/vector2d';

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
 * - Basic abilities (Q, W, E): Max rank 5. Rank r (1..5) requires champion level >= 2r - 1.
 *   - Rank 1: Level 1
 *   - Rank 2: Level 3
 *   - Rank 3: Level 5
 *   - Rank 4: Level 7
 *   - Rank 5: Level 9
 * - Ultimate (R): Max rank 3.
 *   - Rank 1: Level 6
 *   - Rank 2: Level 11
 *   - Rank 3: Level 16
 */
export function checkCanUpgradeSpell(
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
 * Resolves milestone index for any champion passive given sorted milestone levels (e.g. [1, 7, 13] or [1, 6, 11, 16]).
 */
export function getPassiveMilestoneIndex(
  level: number,
  milestoneLevels: readonly number[]
): number {
  let idx = 0;
  for (let i = 0; i < milestoneLevels.length; i++) {
    if (level >= milestoneLevels[i]!) idx = i;
  }
  return idx;
}

/**
 * Resolves milestone index (0, 1, 2) for a 1/7/13 passive progression.
 */
export function getPassiveMilestone(level: number): number {
  return getPassiveMilestoneIndex(level, [1, 7, 13]);
}

/**
 * Computes linearly scaled projectile damage by flight distance (e.g. Lily Q 1.0x -> 2.5x at 1200+ units).
 */
export function calculateDistanceScaledDamage(
  minDamage: number,
  distanceMoba: number,
  maxDistanceMoba: number,
  maxMultiplier: number
): number {
  if (maxDistanceMoba <= 0 || maxMultiplier <= 1) return minDamage;
  const t = Math.max(0, Math.min(1, distanceMoba / maxDistanceMoba));
  return minDamage * (1 + (maxMultiplier - 1) * t);
}

/**
 * Computes base damage/heal plus a percentage of the target's missing health.
 */
export function calculateMissingHpDamage(
  baseAmount: number,
  targetCurrentHp: number,
  targetMaxHp: number,
  missingHpRatio: number
): number {
  const missingHp = Math.max(0, targetMaxHp - targetCurrentHp);
  return Math.max(0, baseAmount + missingHp * missingHpRatio);
}

/**
 * Tests whether a 2D circle at `point` with radius `targetRadiusMeters` overlaps a ground cone.
 */
export function isPointInCone2D(
  origin: Vector2D,
  direction: Vector2D,
  point: Vector2D,
  rangeMeters: number,
  halfAngleRad: number,
  targetRadiusMeters = 0
): boolean {
  const dirLen = Math.hypot(direction.x, direction.z);
  if (dirLen <= 1e-6) return false;
  const nx = direction.x / dirLen;
  const nz = direction.z / dirLen;

  const dx = point.x - origin.x;
  const dz = point.z - origin.z;
  const dist = Math.hypot(dx, dz);
  if (dist > rangeMeters + targetRadiusMeters) return false;
  if (dist <= targetRadiusMeters + 1e-6) return true;

  const dot = (dx / dist) * nx + (dz / dist) * nz;
  const angularSlack = targetRadiusMeters > 0 ? Math.asin(Math.min(1, targetRadiusMeters / dist)) : 0;
  const effectiveHalfAngle = Math.min(Math.PI, halfAngleRad + angularSlack);
  return dot >= Math.cos(effectiveHalfAngle);
}

/**
 * Calculates a linearly decaying buff value with an optional reduction factor (e.g. champion-damage penalty).
 */
export function calculateDecayingBuffValue(
  initialValue: number,
  remainingSeconds: number,
  totalDurationSeconds: number,
  scale = 1
): number {
  if (totalDurationSeconds <= 0 || remainingSeconds <= 0) return 0;
  const factor = Math.max(0, Math.min(1, remainingSeconds / totalDurationSeconds));
  return initialValue * factor * scale;
}

/**
 * Calculates Curseclaw on-hit magic damage:
 * % of target's Maximum Health (+1% per 100 AP)
 */
export function calculateCurseclawOnHitDamage(
  targetMaxHealth: number,
  abilityPower: number,
  percentRank: number,
  apRatioPer100Ap = 0.01
): number {
  const apBonusPercent = (abilityPower / 100) * apRatioPer100Ap;
  const totalPercent = percentRank + apBonusPercent;
  return Math.max(0, targetMaxHealth * totalPercent);
}

/**
 * Calculates a linearly decaying slow multiplier based on remaining and total duration.
 */
export function calculateDecayingSlow(
  initialSlowPercent: number,
  remainingSeconds: number,
  totalDurationSeconds: number
): number {
  if (totalDurationSeconds <= 0 || remainingSeconds <= 0) return 0;
  const factor = Math.max(0, Math.min(1, remainingSeconds / totalDurationSeconds));
  return initialSlowPercent * factor;
}

/**
 * Checks if a target is within a cast range (in meters).
 */
export function isTargetInRange(
  origin: Vector2D,
  target: Vector2D,
  rangeMeters: number,
  targetRadiusMeters = 0
): boolean {
  const dist = distance2D(origin, target);
  return dist <= rangeMeters + targetRadiusMeters;
}

/**
 * Clamps a target position to within maxRange of origin.
 */
export function clampToRange(origin: Vector2D, target: Vector2D, maxRange: number): Vector2D {
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= maxRange || dist === 0) return target;
  const scale = maxRange / dist;
  return {
    x: origin.x + dx * scale,
    z: origin.z + dz * scale,
  };
}

export const MIN_DASH_DURATION_SEC = 0.08;

/**
 * Computes normalized dash travel duration in seconds from ground distance and speed.
 */
export function computeDashDurationSec(distanceMeters: number, speedMps: number): number {
  if (!Number.isFinite(distanceMeters) || !Number.isFinite(speedMps) || speedMps <= 0) {
    return MIN_DASH_DURATION_SEC;
  }
  return Math.max(MIN_DASH_DURATION_SEC, distanceMeters / speedMps);
}
