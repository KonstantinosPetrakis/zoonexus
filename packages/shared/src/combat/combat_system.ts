import { GameEntity, GameWorld } from '../ecs/types';
import {
  BRAMBLEHORN_SHRED_DEBUFF_ID,
  BRAMBLEHORN_SHRED_DURATION_SEC,
  BRAMBLEHORN_SHRED_MAX_STACKS,
} from '../jungle/types';
import { DamageInstance } from './types';
import { calculateMitigatedDamage } from './damage';
import { computeEffectiveStats, getPassive } from './passives';
import { RecentCombatTracker } from './aggro_system';
import { getEntityLaunchYOffset, getEntityCenterYOffset } from './hitbox';
import { getPureEntityDefinition } from '../entities';
import { ITEM_ID, PERMANENT_SHIELD_EXPIRY } from '../items/item_ids';
import { distance2D } from '../math/vector2d';
import { clearEntityMovementAndCC } from '../movement/movement2d';

export { getEntityHitboxRadius, getEntityCenterYOffset, getEntityLaunchYOffset } from './hitbox';

const GRIEVOUS_WOUNDS_HEAL_MULTIPLIER = 0.6;
const ABYSSAL_MASK_RANGE_METERS = 7.0;
const ABYSSAL_MASK_MAGIC_AMP = 1.15;
const BANSHEES_SHIELD_COOLDOWN_SEC = 40;
const ADAPTIVE_HELM_MULTIPLIER = 0.8;
const ADAPTIVE_HELM_WINDOW_SEC = 4;
const DEATHS_DANCE_BLEED_SEC = 3;
const AOE_OMNIVAMP_EFFICIENCY = 0.33;
const EXHAUST_AS_MULTIPLIER = 0.7;
const MAX_PROJECTILE_SPEED_MULTIPLIER = 2.2;

export interface DamageResult {
  finalDamage: number;
  isDead: boolean;
}

export interface HealingOptions {
  healer?: GameEntity;
  isAffectedByHealPower?: boolean;
  allowOverheal?: boolean;
  maxOverheal?: number;
}

export type WorldDamageObserver = (
  target: GameEntity,
  source: GameEntity | undefined,
  damage: DamageInstance,
  result: DamageResult
) => void;

const worldDamageObservers = new WeakMap<GameWorld, WorldDamageObserver>();

export type WorldSpellShieldObserver = (
  target: GameEntity,
  source: GameEntity | undefined,
  sourceItemId: string
) => void;

const worldSpellShieldObservers = new WeakMap<GameWorld, WorldSpellShieldObserver>();

export function setWorldDamageObserver(
  world: GameWorld,
  observer: WorldDamageObserver | undefined
): void {
  if (observer) {
    worldDamageObservers.set(world, observer);
  } else {
    worldDamageObservers.delete(world);
  }
}

export function setWorldSpellShieldObserver(
  world: GameWorld,
  observer: WorldSpellShieldObserver | undefined
): void {
  if (observer) {
    worldSpellShieldObservers.set(world, observer);
  } else {
    worldSpellShieldObservers.delete(world);
  }
}

export interface DamageExecutionOptions {
  currentSimSec?: number;
  onPostDamage?: (
    target: GameEntity,
    source: GameEntity | undefined,
    damage: DamageInstance,
    result: DamageResult,
    world: GameWorld
  ) => void;
}

/**
 * Canonical healing helper accounting for Grievous Wounds (-40%), Heal & Shield Power,
 * Spirit Visage (+30% self-healing), and Bloodthirster Overheal shield conversion.
 */
export function applyHealing(
  target: GameEntity,
  rawAmount: number,
  options: HealingOptions = {}
): number {
  if (!target.health || target.health.current <= 0 || target.deathState?.isDead || rawAmount <= 0) {
    return 0;
  }

  let amount = rawAmount;
  if (options.isAffectedByHealPower && options.healer?.stats?.healAndShieldPower) {
    amount *= 1 + options.healer.stats.healAndShieldPower;
  }

  const selfMult = target.stats?.selfHealingMultiplier ?? 1;
  if (selfMult !== 1) {
    amount *= selfMult;
  }

  const hasGrievous = target.activeDebuffs?.some(
    (d) =>
      (d.id === 'grievous_wounds' || d.id === 'ignite') &&
      (d.remainingDuration === undefined || d.remainingDuration > 0)
  );
  if (hasGrievous) {
    amount *= GRIEVOUS_WOUNDS_HEAL_MULTIPLIER;
  }

  const missingHp = Math.max(0, target.health.max - target.health.current);
  const directHeal = Math.min(missingHp, amount);
  target.health.current += directHeal;

  const excess = amount - directHeal;
  if (excess > 0 && options.allowOverheal && target.itemInventory) {
    const level = target.progression?.level ?? 1;
    const cap = options.maxOverheal ?? Math.round(50 + (300 * (level - 1)) / 17);
    const prev = target.itemInventory.overhealShield ?? 0;
    target.itemInventory.overhealShield = Math.min(cap, prev + excess);
    target.itemInventory.overhealExpiresAtSimSec = PERMANENT_SHIELD_EXPIRY;
  }

  return directHeal;
}

/**
 * Grants a shield (generic or magic-only) into target.itemShield cleanly.
 */
export function grantItemShield(
  target: GameEntity,
  kind: 'generic' | 'magic',
  rawAmount: number,
  durationSeconds: number,
  healer?: GameEntity
): void {
  if (!target.health || target.deathState?.isDead || rawAmount <= 0) return;
  const amp = 1 + (healer?.stats?.healAndShieldPower ?? 0);
  const amount = Math.round(rawAmount * amp * 10) / 10;
  target.itemShield = target.itemShield ?? {};
  const existing = target.itemShield[kind];
  target.itemShield[kind] = {
    current: Math.max(existing?.current ?? 0, amount),
    max: Math.max(existing?.max ?? 0, amount),
    duration: durationSeconds,
    remainingDuration: Math.max(existing?.remainingDuration ?? 0, durationSeconds),
    expiresAt: 0,
  };
}

/**
 * Grants a spell-sourced shield into target.shield cleanly, factoring Heal & Shield Power.
 */
export function grantSpellShield(
  target: GameEntity,
  rawAmount: number,
  durationSeconds: number,
  healer?: GameEntity
): void {
  if (!target.health || target.deathState?.isDead || rawAmount <= 0) return;
  const amp = 1 + (healer?.stats?.healAndShieldPower ?? 0);
  const amount = Math.round(rawAmount * amp * 10) / 10;
  const existing = target.shield;
  target.shield = {
    current: Math.max(existing?.current ?? 0, amount),
    max: Math.max(existing?.max ?? 0, amount),
    duration: durationSeconds,
    remainingDuration: Math.max(existing?.remainingDuration ?? 0, durationSeconds),
    expiresAt: 0,
  };
}

function absorbFromShieldPool(
  shield: { current: number } | undefined,
  remainingDamage: number
): number {
  if (!shield || shield.current <= 0 || remainingDamage <= 0) return remainingDamage;
  if (shield.current >= remainingDamage) {
    shield.current -= remainingDamage;
    return 0;
  }
  const leftover = remainingDamage - shield.current;
  shield.current = 0;
  return leftover;
}

function hasNearbyAbyssalMaskEnemy(target: GameEntity, world: GameWorld): boolean {
  if (!target.position) return false;
  for (const other of world.entities) {
    if (
      other.id === target.id ||
      other.team === target.team ||
      other.deathState?.isDead ||
      !other.position ||
      !other.stats?.hasAbyssalMagicAmp
    ) {
      continue;
    }
    if (distance2D(target.position, other.position) <= ABYSSAL_MASK_RANGE_METERS) {
      return true;
    }
  }
  return false;
}

function tryConsumeSpellShield(
  target: GameEntity,
  damage: DamageInstance,
  world: GameWorld,
  source: GameEntity | undefined,
  currentSimSec: number | undefined
): boolean {
  if (
    !target.spellShield ||
    damage.isAutoAttack ||
    damage.isDoT ||
    damage.bypassSpellShield ||
    damage.rawAmount <= 0 ||
    !source?.champion ||
    source.team === target.team
  ) {
    return false;
  }
  if (currentSimSec !== undefined && target.spellShield.expiresAtSimSec <= currentSimSec) {
    return false;
  }
  const shieldSourceItem = target.spellShield.sourceItemId;
  target.spellShield = undefined;
  if (shieldSourceItem === ITEM_ID.BANSHEES_VEIL && target.itemInventory) {
    target.itemInventory.passiveCooldowns = target.itemInventory.passiveCooldowns ?? {};
    target.itemInventory.passiveCooldowns['banshees_spell_shield'] = BANSHEES_SHIELD_COOLDOWN_SEC;
  }
  worldSpellShieldObservers.get(world)?.(target, source, shieldSourceItem);
  return true;
}

const TURRET_MINION_MAX_HP_DAMAGE_RATIO = {
  melee: 0.45,
  ranged: 0.7,
  siege: 0.14,
} as const;

function applyPreMitigationModifiers(
  target: GameEntity,
  damage: DamageInstance,
  world: GameWorld,
  source: GameEntity | undefined
): DamageInstance {
  let rawAmount = damage.rawAmount;
  let mult = 1;
  const isTurret =
    source?.objectiveState?.type === 'outer_turret' ||
    source?.objectiveState?.type === 'inhibitor_turret' ||
    source?.objectiveState?.type === 'nexus_turret';
  if (isTurret && target.minion && target.health) {
    rawAmount = target.health.max * TURRET_MINION_MAX_HP_DAMAGE_RATIO[target.minion.type];
  }
  if (source?.minion && (target.champion || target.objectiveState)) mult *= 0.5;
  if (source?.activeDebuffs?.some((d) => d.id === 'exhaust')) mult *= 0.5;
  const ashDebuff = source?.activeDebuffs?.find(
    (d) => d.id === 'smothering_ash' && (d.remainingDuration === undefined || d.remainingDuration > 0)
  );
  if (ashDebuff && ashDebuff.value > 0) {
    mult *= Math.max(0, 1 - Math.min(0.5, ashDebuff.value));
  }
  if (source?.stats?.gargoyleDamagePenalty && source.stats.gargoyleDamagePenalty > 0) {
    mult *= 1 - source.stats.gargoyleDamagePenalty;
  }
  if (
    source?.activeDebuffs?.some(
      (d) =>
        d.id === 'challenging_smite_mark' &&
        d.sourceEntityId === target.id &&
        (d.remainingDuration === undefined || d.remainingDuration > 0)
    )
  ) {
    mult *= 0.8;
  }
  if (source?.stats?.madnessDamageAmp && source.stats.madnessDamageAmp > 0) {
    mult *= 1 + source.stats.madnessDamageAmp;
  }
  if (damage.type === 'magic' && hasNearbyAbyssalMaskEnemy(target, world)) {
    mult *= ABYSSAL_MASK_MAGIC_AMP;
  }
  const adjustedAmount = rawAmount * mult;
  return adjustedAmount === damage.rawAmount ? damage : { ...damage, rawAmount: adjustedAmount };
}

function resolveStandardDamage(
  target: GameEntity,
  damage: DamageInstance,
  world: GameWorld,
  source: GameEntity | undefined,
  options: DamageExecutionOptions | undefined
): { finalDamage: number; damageToHealth: number; effectiveDamage: DamageInstance } | null {
  if (target.stasisUntilSimSec !== undefined) {
    const activeStasis =
      options?.currentSimSec === undefined || target.stasisUntilSimSec > options.currentSimSec;
    if (activeStasis) return null;
  }

  if (tryConsumeSpellShield(target, damage, world, source, options?.currentSimSec)) {
    return null;
  }

  const effectiveDamage = applyPreMitigationModifiers(target, damage, world, source);
  const mrShred = target.activeDebuffs?.find((d) => d.id === 'mr_shred')?.value ?? 0;
  const armorShred = target.activeDebuffs?.find((d) => d.id === 'black_cleaver_shred')?.value ?? 0;
  const effectiveDefenses = computeEffectiveStats(target, world);

  let finalDamage = calculateMitigatedDamage(
    effectiveDamage,
    effectiveDefenses.armor,
    effectiveDefenses.magicResist,
    mrShred,
    source?.stats?.armorPenPercent ?? 0,
    source?.stats?.armorPenFlat ?? 0,
    source?.stats?.magicPenFlat ?? 0,
    armorShred,
    source?.stats?.magicPenPercent ?? 0
  );

  if (effectiveDamage.isCritical && target.stats?.critDamageReduction) {
    finalDamage *= 1 - target.stats.critDamageReduction;
  }
  if (effectiveDamage.isAutoAttack && target.stats?.autoAttackDamageReduction) {
    finalDamage *= 1 - target.stats.autoAttackDamageReduction;
  }
  if (
    effectiveDamage.type === 'magic' &&
    effectiveDamage.spellKey &&
    source &&
    target.stats?.hasAdaptiveHelm &&
    target.itemInventory
  ) {
    target.itemInventory.adaptiveHelmLastSpellBySource =
      target.itemInventory.adaptiveHelmLastSpellBySource ?? {};
    const prev = target.itemInventory.adaptiveHelmLastSpellBySource[source.id];
    const simNow = options?.currentSimSec ?? 0;
    if (prev && prev.spellKey === effectiveDamage.spellKey && prev.expiresAtSimSec >= simNow) {
      finalDamage *= ADAPTIVE_HELM_MULTIPLIER;
    } else {
      target.itemInventory.adaptiveHelmLastSpellBySource[source.id] = {
        spellKey: effectiveDamage.spellKey,
        expiresAtSimSec: simNow + ADAPTIVE_HELM_WINDOW_SEC,
      };
    }
  }

  let damageToHealth = finalDamage;
  if (target.itemInventory?.overhealShield && target.itemInventory.overhealShield > 0) {
    if (target.itemInventory.overhealShield >= damageToHealth) {
      target.itemInventory.overhealShield -= damageToHealth;
      damageToHealth = 0;
    } else {
      damageToHealth -= target.itemInventory.overhealShield;
      target.itemInventory.overhealShield = 0;
    }
  }

  damageToHealth = absorbFromShieldPool(target.itemShield?.generic, damageToHealth);
  if (effectiveDamage.type === 'magic') {
    damageToHealth = absorbFromShieldPool(target.itemShield?.magic, damageToHealth);
  }
  damageToHealth = absorbFromShieldPool(target.shield, damageToHealth);

  if (
    damageToHealth > 0 &&
    !effectiveDamage.isDoT &&
    target.stats?.deathsDanceBleedRatio &&
    target.stats.deathsDanceBleedRatio > 0
  ) {
    const deferred = damageToHealth * target.stats.deathsDanceBleedRatio;
    damageToHealth -= deferred;
    target.bleedDamagePool = {
      remainingDamage: (target.bleedDamagePool?.remainingDamage ?? 0) + deferred,
      expiresAtSimSec: (options?.currentSimSec ?? 0) + DEATHS_DANCE_BLEED_SEC,
    };
  }

  return { finalDamage, damageToHealth, effectiveDamage };
}

/**
 * Applies damage to a target entity, calculating mitigated damage using effective defensive stats,
 * item protections (stasis, spell shield, Death's Dance, Tabi, Randuin's, Adaptive Helm),
 * shields, updating target health, triggering passive hooks, and checking for entity death.
 */
export function applyDamage(
  target: GameEntity,
  damage: DamageInstance,
  world: GameWorld,
  source?: GameEntity,
  options?: DamageExecutionOptions
): DamageResult {
  if (!target.health || (target.health.current <= 0 && !target.champion?.isPracticeDummy)) {
    clearEntityMovementAndCC(target);
    return { finalDamage: 0, isDead: true };
  }

  if (target.champion?.isPracticeDummy && source?.objectiveState) {
    return { finalDamage: 0, isDead: false };
  }

  if (
    target.objectiveState &&
    (target.objectiveState.untargetable ||
      !target.objectiveState.isActive ||
      target.objectiveState.destroyed)
  ) {
    return { finalDamage: 0, isDead: false };
  }

  let finalDamage: number;
  let damageToHealth: number;
  let effectiveDamage: DamageInstance;

  if (damage.bypassProtections) {
    finalDamage = Math.max(0, damage.rawAmount);
    damageToHealth = finalDamage;
    effectiveDamage = damage;
  } else {
    const resolved = resolveStandardDamage(target, damage, world, source, options);
    if (!resolved) {
      return { finalDamage: 0, isDead: false };
    }
    finalDamage = resolved.finalDamage;
    damageToHealth = resolved.damageToHealth;
    effectiveDamage = resolved.effectiveDamage;
  }

  target.health.current = Math.max(0, target.health.current - damageToHealth);
  const isDead = !target.champion?.isPracticeDummy && target.health.current <= 0;

  if (isDead) {
    clearEntityMovementAndCC(target);
  }

  if (finalDamage > 0 && target.practiceDummy) {
    target.practiceDummy.dirtyCombat = true;
    if (options?.currentSimSec !== undefined) {
      target.practiceDummy.lastDamagedSimSec = options.currentSimSec;
    }
  }

  if (source?.id !== undefined) {
    target.lastAttackerEntityId = source.id;
  }

  // Cancel recall channel on receiving damage
  if (finalDamage > 0 && target.recallState) {
    target.recallState = undefined;
  }

  // Provoke monster when damaged by any source
  if (target.monster && source && !target.monster.isResetting) {
    target.monster.provokedByEntityId = source.id;
  }

  // Track combat timestamps for OOC items (Mobility Boots, Warmog's, Youmuu's, Haunting Guise)
  if (finalDamage > 0 && options?.currentSimSec !== undefined) {
    if (target.itemInventory) {
      target.itemInventory.lastDamagedTimeSimSec = options.currentSimSec;
      target.itemInventory.lastCombatTimeSimSec = options.currentSimSec;
      if (source?.champion || source?.objectiveState) {
        target.itemInventory.lastDamagedByChampionTimeSimSec = options.currentSimSec;
      }
    }
    if (source?.itemInventory) {
      source.itemInventory.lastCombatTimeSimSec = options.currentSimSec;
    }
  }

  // Eternity: restore 15% of damage taken from champions as Mana
  if (
    finalDamage > 0 &&
    source?.champion &&
    target.mana &&
    target.stats?.eternityManaRestoreRatio
  ) {
    target.mana.current = Math.min(
      target.mana.max,
      target.mana.current + finalDamage * target.stats.eternityManaRestoreRatio
    );
  }

function applyVampHealing(
  source: GameEntity | undefined,
  target: GameEntity,
  finalDamage: number,
  effectiveDamage: DamageInstance
): void {
  if (finalDamage <= 0 || !source || source.id === target.id || !source.health || source.deathState?.isDead) {
    return;
  }
  let healTotal = 0;
  const isSingle = effectiveDamage.isSingleTarget !== false;
  if (effectiveDamage.isAutoAttack && source.stats?.lifeSteal) {
    healTotal += finalDamage * source.stats.lifeSteal;
  }
  if (!effectiveDamage.isDoT && source.stats?.omnivamp) {
    healTotal += finalDamage * source.stats.omnivamp * (isSingle ? 1 : AOE_OMNIVAMP_EFFICIENCY);
  }
  if (
    target.champion &&
    effectiveDamage.type === 'physical' &&
    source.stats?.physicalVampVsChampions
  ) {
    healTotal += finalDamage * source.stats.physicalVampVsChampions;
  }
  if (healTotal > 0) {
    applyHealing(source, healTotal, {
      healer: source,
      allowOverheal: Boolean(source.stats?.hasOverhealShield && effectiveDamage.isAutoAttack),
    });
  }
}
  applyVampHealing(source, target, finalDamage, effectiveDamage);

  // Trigger passive hooks
  if (target.passives) {
    for (const passiveId of target.passives) {
      const passive = getPassive(passiveId);
      if (passive?.onDamageReceived && source) {
        passive.onDamageReceived(target, source, effectiveDamage, world);
      }
    }
  }

  if (source?.passives) {
    for (const passiveId of source.passives) {
      const passive = getPassive(passiveId);
      if (passive?.onDamageDealt) {
        passive.onDamageDealt(source, target, effectiveDamage, world);
      }
    }
  }

  const result: DamageResult = { finalDamage, isDead };
  options?.onPostDamage?.(target, source, effectiveDamage, result, world);
  worldDamageObservers.get(world)?.(target, source, effectiveDamage, result);
  return result;
}

export interface AutoAttackParams {
  attacker: GameEntity;
  target: GameEntity;
  nextEntityId: () => number;
  world: GameWorld;
  combatTracker?: RecentCombatTracker;
  currentSimTime?: number;
  onMeleeHit?: (target: GameEntity, result: DamageResult, attacker: GameEntity) => void;
  onAttackExecuted?: (attacker: GameEntity, target: GameEntity, projectile?: GameEntity | null) => void;
  critOverride?: boolean;
  onPostDamage?: DamageExecutionOptions['onPostDamage'];
}

/**
 * Executes an auto-attack from attacker to target.
 */
export function executeAutoAttack(params: AutoAttackParams): GameEntity | null {
  const {
    attacker,
    target,
    nextEntityId,
    world,
    combatTracker,
    currentSimTime,
    onMeleeHit,
    onAttackExecuted,
    critOverride,
    onPostDamage,
  } = params;
  if (!attacker.position || !attacker.autoAttack || !target.position) return null;

  const windup = attacker.autoAttack.windupDuration ?? (
    attacker.minion ? getPureEntityDefinition('minion', attacker.minion.type).combat.windupDuration :
    attacker.champion ? getPureEntityDefinition('champion').combat.windupDuration :
    0
  );
  const baseAttackSpeed = attacker.autoAttack.attackSpeed;
  const isExhausted = attacker.activeDebuffs?.some((d) => d.id === 'exhaust');
  const effectiveAttackSpeed = isExhausted ? baseAttackSpeed * EXHAUST_AS_MULTIPLIER : baseAttackSpeed;
  const cyclePeriod = 1 / effectiveAttackSpeed;
  attacker.autoAttack.cooldownRemaining = Math.max(0, cyclePeriod - windup);
  attacker.autoAttack.windupRemaining = undefined;

  if (combatTracker && currentSimTime !== undefined) {
    combatTracker.recordAttack(attacker.id, target.id, currentSimTime);
  }

  const canCrit = Boolean(attacker.champion && !target.objectiveState);
  const critChance = attacker.stats?.critChance ?? 0;
  const isCritical =
    canCrit && (critOverride !== undefined ? critOverride : critChance > 0 && Math.random() < critChance);
  const critMult = isCritical ? (attacker.stats?.critDamageMultiplier ?? 2.0) : 1.0;
  const rawAttackDamage = attacker.autoAttack.attackDamage * critMult;

  const isRanged = attacker.autoAttack.projectileSpeed > 0;

  if (isRanged) {
    const yOffset = getEntityLaunchYOffset(attacker);

    const projEntity: GameEntity = {
      id: nextEntityId(),
      position: {
        x: attacker.position.x,
        z: attacker.position.z,
        yVisual: (attacker.position.yVisual ?? 0) + yOffset,
      },
      velocity: { vx: 0, vz: 0 },
      team: attacker.team,
      projectile: {
        sourceId: attacker.id,
        targetId: target.id,
        speed: attacker.autoAttack.projectileSpeed,
        damage: rawAttackDamage,
        acceleration: attacker.autoAttack.projectileAcceleration,
        maxSpeed: attacker.autoAttack.projectileAcceleration
          ? attacker.autoAttack.projectileSpeed * MAX_PROJECTILE_SPEED_MULTIPLIER
          : undefined,
        isAutoAttack: true,
        isCritical,
        isSingleTarget: true,
      },
    };

    world.add(projEntity);
    onAttackExecuted?.(attacker, target, projEntity);
    return projEntity;
  }

  onAttackExecuted?.(attacker, target, null);

  // Melee attack: apply damage immediately
  const result = applyDamage(
    target,
    {
      rawAmount: rawAttackDamage,
      type: 'physical',
      sourceEntityId: attacker.id,
      isAutoAttack: true,
      isCritical,
      isSingleTarget: true,
    },
    world,
    attacker,
    { currentSimSec: currentSimTime, onPostDamage }
  );

  onMeleeHit?.(target, result, attacker);
  return null;
}

/**
 * Steps all active projectiles in the world, moving them towards their targets,
 * handling collision, applying mitigated damage, and removing expired/impacted projectiles.
 */
export function stepProjectiles(
  world: GameWorld,
  simDt: number,
  onImpact: (target: GameEntity, result: DamageResult, source?: GameEntity, projectile?: GameEntity) => void,
  currentSimSec?: number
): void {
  const projectiles = world.entities.filter((e) => !!e.projectile);
  if (projectiles.length === 0) return;

  const entityMap = new Map<number, GameEntity>();
  for (const e of world.entities) {
    entityMap.set(e.id, e);
  }

  for (const proj of projectiles) {
    if (!proj.projectile || !proj.position || proj.projectile.targetId === undefined) continue;

    const target = entityMap.get(proj.projectile.targetId);

    if (
      !target ||
      !target.position ||
      target.deathState?.isDead ||
      target.objectiveState?.destroyed
    ) {
      world.remove(proj);
      continue;
    }

    // Accelerate projectile if configured (e.g. accelerating turret shots like LoL)
    if (proj.projectile.acceleration) {
      proj.projectile.speed += proj.projectile.acceleration * simDt;
      if (proj.projectile.maxSpeed && proj.projectile.speed > proj.projectile.maxSpeed) {
        proj.projectile.speed = proj.projectile.maxSpeed;
      }
    }

    const targetYOffset = getEntityCenterYOffset(target);

    const targetY = (target.position.yVisual ?? 0) + targetYOffset;
    const dx = target.position.x - proj.position.x;
    const dy = targetY - proj.position.yVisual;
    const dz = target.position.z - proj.position.z;
    const dist3D = Math.hypot(dx, dy, dz);
    const speed = proj.projectile.speed;
    const step = speed * simDt;

    if (dist3D <= Math.max(0.15, step)) {
      proj.position.x = target.position.x;
      proj.position.z = target.position.z;
      proj.position.yVisual = targetY;

      const source = proj.projectile.sourceId
        ? entityMap.get(proj.projectile.sourceId)
        : undefined;

      const damageResult = applyDamage(
        target,
        {
          rawAmount: proj.projectile.damage,
          type: proj.projectile.damageType ?? 'physical',
          sourceEntityId: proj.projectile.sourceId,
          isAutoAttack: proj.projectile.isAutoAttack,
          isCritical: proj.projectile.isCritical,
          isSingleTarget: proj.projectile.isSingleTarget,
          spellKey: proj.projectile.spellKey ?? proj.projectile.spellId,
        },
        world,
        source,
        { currentSimSec }
      );

      onImpact(target, damageResult, source, proj);
      world.remove(proj);
    } else {
      if (dist3D > 0) {
        proj.position.x += (dx / dist3D) * step;
        proj.position.yVisual += (dy / dist3D) * step;
        proj.position.z += (dz / dist3D) * step;
      }
    }
  }
}

/**
 * Applies stacking Armor & Magic Resist shred from Bramblehorn (Twisted Treeline Vilemaw carapace debuff).
 */
export function applyBramblehornShred(
  target: GameEntity,
  stacks: number,
  sourceEntityId?: number
): void {
  if (!target.health || target.deathState?.isDead || stacks <= 0) return;
  target.activeDebuffs = target.activeDebuffs ?? [];
  const existing = target.activeDebuffs.find((d) => d.id === BRAMBLEHORN_SHRED_DEBUFF_ID);
  const nextStacks = Math.min(BRAMBLEHORN_SHRED_MAX_STACKS, (existing?.value ?? 0) + stacks);
  const expiresAt = 0;
  if (existing) {
    existing.value = nextStacks;
    existing.duration = BRAMBLEHORN_SHRED_DURATION_SEC;
    existing.remainingDuration = BRAMBLEHORN_SHRED_DURATION_SEC;
    existing.expiresAt = expiresAt;
    existing.sourceEntityId = sourceEntityId;
    return;
  }
  target.activeDebuffs.push({
    id: BRAMBLEHORN_SHRED_DEBUFF_ID,
    value: nextStacks,
    duration: BRAMBLEHORN_SHRED_DURATION_SEC,
    remainingDuration: BRAMBLEHORN_SHRED_DURATION_SEC,
    expiresAt,
    sourceEntityId,
  });
}
