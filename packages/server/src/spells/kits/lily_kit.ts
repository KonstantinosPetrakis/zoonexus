import { resolveChampion } from '@zoonexus/content';
import {
  applyHealing,
  calculateMissingHpDamage,
  checkMapCollision,
  clampToRange,
  computeElevation,
  GameEntity,
  getPassiveMilestoneIndex,
  getSpellRankValue,
  isEntityDead,
  MapDefinition,
  mobaToMeters,
  resolveMovementCollision,
  Vector2D,
} from '@zoonexus/shared';
import {
  AutoAttackExecutedContext,
  ChampionSpellKit,
  ChampionTickContext,
  DamageReceivedContext,
  SpellCastContext,
} from '../champion_kit';

function resolveAimDirection(origin: Vector2D, targetPos?: Vector2D): Vector2D {
  if (!targetPos) return { x: 0, z: 1 };
  const dx = targetPos.x - origin.x;
  const dz = targetPos.z - origin.z;
  const len = Math.hypot(dx, dz);
  if (len <= 1e-5) return { x: 0, z: 1 };
  return { x: dx / len, z: dz / len };
}

function findHarvestSpawnPosition(
  origin: Vector2D,
  minMeters: number,
  maxMeters: number,
  seedAngle: number,
  map: MapDefinition
): Vector2D | null {
  const radius = (minMeters + maxMeters) * 0.5;
  for (let i = 0; i < 8; i++) {
    const angle = seedAngle + (i * Math.PI) / 4;
    const candidate = {
      x: origin.x + Math.cos(angle) * radius,
      z: origin.z + Math.sin(angle) * radius,
    };
    const clamped = resolveMovementCollision(origin, candidate, 0.45, map);
    if (!checkMapCollision({ center: clamped, radius: 0.45 }, map)) {
      return clamped;
    }
  }
  return null;
}

export const LILY_KIT: ChampionSpellKit = {
  championId: 'lily',

  executeSpell(ctx: SpellCastContext): boolean {
    const {
      caster,
      champDef,
      slot,
      rank,
      world,
      map,
      gameTimeSeconds,
      targetPos,
      nextEntityId,
      itemHooks,
      onVisualEvent,
      onSpellCastAnimation,
      skipAnimationCallback,
    } = ctx;
    if (!caster.position) return false;

    const bonusAd = caster.stats?.bonusAttackDamage ?? 0;

    if (slot === 'Q') {
      const qDef = champDef.spells.Q;
      if (qDef.castType !== 'direction' || qDef.archetype !== 'line_skillshot') return false;
      const origin = { x: caster.position.x, z: caster.position.z };
      const dir = resolveAimDirection(origin, targetPos);
      const minDmg = getSpellRankValue(qDef.baseDamage, rank) + bonusAd * qDef.bonusAdRatio;
      const projSpeed = mobaToMeters(qDef.projectileSpeed);
      const maxRange = mobaToMeters(qDef.range);
      const halfWidth = mobaToMeters(qDef.width) / 2;

      world.add({
        id: nextEntityId(),
        position: {
          x: origin.x,
          z: origin.z,
          yVisual: (caster.position.yVisual ?? 0) + 1.1,
        },
        velocity: { vx: 0, vz: 0 },
        team: caster.team,
        projectile: {
          sourceId: caster.id,
          speed: projSpeed,
          damage: minDmg,
          damageType: qDef.damageType,
          spellId: qDef.id,
          isLinear: true,
          isSingleTarget: true,
          direction: dir,
          maxDistance: maxRange,
          distanceTraveled: 0,
          hitRadius: halfWidth,
          stopOnFirstTarget: true,
          startX: origin.x,
          startZ: origin.z,
          sourceSlot: 'Q',
          metadata: {
            minDamage: minDmg,
            maxDistanceScale: qDef.maxDistanceScale ?? 2.5,
            maxScaleDistanceMeters: mobaToMeters(qDef.maxScaleDistanceMoba ?? 1200),
          },
        },
      });

      if (!skipAnimationCallback) {
        onSpellCastAnimation?.(caster, 'Q', targetPos);
      }
      return true;
    }

    if (slot === 'W') {
      const wDef = champDef.spells.W;
      if (wDef.castType !== 'ground_target' || !('archetype' in wDef) || wDef.archetype !== 'trap') {
        return false;
      }
      if (!targetPos) return false;
      const origin = { x: caster.position.x, z: caster.position.z };
      const clamped = clampToRange(origin, targetPos, mobaToMeters(wDef.range));
      const resolved = resolveMovementCollision(origin, clamped, 0.45, map);

      // Enforce max active traps (FIFO oldest evicted)
      const existingTraps = world.entities
        .filter((e: GameEntity) => e.deployableState?.kind === 'burrow_trap' && e.deployableState.ownerId === caster.id)
        .sort((a: GameEntity, b: GameEntity) => (a.deployableState!.createdAtSimSec - b.deployableState!.createdAtSimSec));
      while (existingTraps.length >= wDef.maxActiveTraps) {
        const oldest = existingTraps.shift();
        if (oldest) world.remove(oldest);
      }

      const payloadDmg = getSpellRankValue(wDef.baseDamage, rank) + bonusAd * wDef.bonusAdRatio;
      const yVisual = computeElevation(resolved.x, resolved.z, map);
      world.add({
        id: nextEntityId(),
        position: { x: resolved.x, z: resolved.z, yVisual },
        team: caster.team,
        deployableState: {
          kind: 'burrow_trap',
          ownerId: caster.id,
          team: caster.team ?? 'blue',
          spellId: wDef.id,
          radius: mobaToMeters(wDef.triggerRadius),
          remainingLifetime: wDef.lifetimeSeconds,
          armRemaining: wDef.armDelaySeconds,
          isArmed: false,
          createdAtSimSec: gameTimeSeconds,
          rank,
          payloadDamage: payloadDmg,
          rootDuration: wDef.rootDurationSeconds,
          revealDuration: wDef.revealDurationSeconds,
        },
      });

      if (!skipAnimationCallback) {
        onSpellCastAnimation?.(caster, 'W', resolved);
      }
      return true;
    }

    if (slot === 'E') {
      const eDef = champDef.spells.E;
      if (eDef.castType !== 'self' || !('healBase' in eDef)) return false;
      const baseHeal = getSpellRankValue(eDef.healBase ?? 60, rank) + bonusAd * (eDef.healBonusAdRatio ?? 0.45);
      const currentHp = caster.health?.current ?? 0;
      const maxHp = caster.health?.max ?? 0;
      const healAmount = calculateMissingHpDamage(baseHeal, currentHp, maxHp, eDef.healMissingHpPercent ?? 0.08);
      applyHealing(caster, healAmount, { healer: caster, isAffectedByHealPower: true });

      const msBonus = getSpellRankValue(eDef.moveSpeedBonusPercent ?? 0.35, rank);
      const duration = eDef.durationSeconds ?? 2.5;
      caster.buffs = (caster.buffs ?? []).filter((b) => b.id !== 'carrot_feast');
      caster.buffs.push({
        id: 'carrot_feast',
        expiresAt: 0,
        duration,
        remainingDuration: duration,
        value: msBonus,
        decay: eDef.moveSpeedDecay ?? true,
        damageReductionFactor: eDef.moveSpeedChampionDamagePenaltyFactor ?? 0.5,
        reducedByChampionDamage: false,
      });

      itemHooks.onStatsDirty?.(caster);

      const pos = { x: caster.position.x, yVisual: caster.position.yVisual ?? 0, z: caster.position.z };
      onVisualEvent?.({
        type: 'self_buff_burst',
        entityId: caster.id,
        position: pos,
        spellId: eDef.id,
        team: caster.team,
      });
      onVisualEvent?.({
        type: 'heal_cast',
        casterId: caster.id,
        casterPos: pos,
      });

      if (!skipAnimationCallback) {
        onSpellCastAnimation?.(caster, 'E');
      }
      return true;
    }

    if (slot === 'R') {
      const rDef = champDef.spells.R;
      if (rDef.castType !== 'direction' || rDef.archetype !== 'line_skillshot') return false;
      const origin = { x: caster.position.x, z: caster.position.z };
      const dir = resolveAimDirection(origin, targetPos);
      const baseDmg = getSpellRankValue(rDef.baseDamage, rank) + bonusAd * rDef.bonusAdRatio;
      const missingHpPct = getSpellRankValue(rDef.missingHpPercent ?? 0.15, rank);

      world.add({
        id: nextEntityId(),
        position: {
          x: origin.x,
          z: origin.z,
          yVisual: (caster.position.yVisual ?? 0) + 1.2,
        },
        velocity: { vx: 0, vz: 0 },
        team: caster.team,
        projectile: {
          sourceId: caster.id,
          speed: mobaToMeters(rDef.projectileSpeed),
          damage: baseDmg,
          damageType: rDef.damageType,
          spellId: rDef.id,
          isLinear: true,
          isSingleTarget: false,
          isGlobal: rDef.isGlobal ?? true,
          championsOnly: rDef.championsOnly ?? true,
          stopOnFirstTarget: true,
          direction: dir,
          maxDistance: Infinity,
          distanceTraveled: 0,
          hitRadius: mobaToMeters(rDef.width) / 2,
          startX: origin.x,
          startZ: origin.z,
          sourceSlot: 'R',
          metadata: {
            missingHpPercent: missingHpPct,
            explosionRadiusMeters: mobaToMeters(rDef.explosionRadius ?? 350),
            innerRadiusMeters: mobaToMeters(rDef.innerRadius ?? 140),
            outerSplashMultiplier: rDef.outerSplashMultiplier ?? 0.7,
          },
        },
      });

      if (!skipAnimationCallback) {
        onSpellCastAnimation?.(caster, 'R', targetPos);
      }
      return true;
    }

    return false;
  },

  onAutoAttackExecuted(ctx: AutoAttackExecutedContext): void {
    const { attacker, itemHooks } = ctx;
    const buff = attacker.buffs?.find((b) => b.id === 'fresh_harvest');
    if (!buff || (buff.stacks ?? 0) <= 0) return;

    buff.stacks = (buff.stacks ?? 1) - 1;
    if (buff.stacks <= 0) {
      attacker.buffs = (attacker.buffs ?? []).filter((b) => b.id !== 'fresh_harvest');
      itemHooks.onStatsDirty?.(attacker);
    }
  },

  onDamageReceived(ctx: DamageReceivedContext): void {
    const { target, source, finalDamage, itemHooks } = ctx;
    if (finalDamage <= 0 || !source?.champion || source.team === target.team) return;
    const buff = target.buffs?.find((b) => b.id === 'carrot_feast');
    if (!buff || buff.reducedByChampionDamage) return;
    buff.reducedByChampionDamage = true;
    itemHooks.onStatsDirty?.(target);
  },

  onTick(ctx: ChampionTickContext): void {
    const { entity, world, map, gameTimeSeconds, nextEntityId } = ctx;
    if (!entity.championSpells || !entity.position || isEntityDead(entity)) return;
    if (entity.stasisUntilSimSec !== undefined && gameTimeSeconds < entity.stasisUntilSimSec) return;

    const pSlot = entity.championSpells.slots.P;
    if (pSlot.cooldownRemaining > 0) return;

    const pDef = resolveChampion('lily').spells.P;
    if (pDef.castType !== 'passive' || pDef.passiveKind !== 'harvest_pickup') return;

    const level = entity.progression?.level ?? 1;
    const idx = getPassiveMilestoneIndex(level, pDef.milestoneLevels);
    const interval = pDef.spawnIntervalSeconds[idx] ?? pDef.spawnIntervalSeconds[0] ?? 15;

    const existingCarrots = world.entities
      .filter((e: GameEntity) => e.deployableState?.kind === 'harvest_carrot' && e.deployableState.ownerId === entity.id)
      .sort((a: GameEntity, b: GameEntity) => a.deployableState!.createdAtSimSec - b.deployableState!.createdAtSimSec);
    while (existingCarrots.length >= pDef.maxActivePickups) {
      const oldest = existingCarrots.shift();
      if (oldest) world.remove(oldest);
    }

    const spawnPt = findHarvestSpawnPosition(
      entity.position,
      mobaToMeters(pDef.spawnMinRadius),
      mobaToMeters(pDef.spawnMaxRadius),
      (gameTimeSeconds * 1.7 + entity.id) % (Math.PI * 2),
      map
    );
    if (!spawnPt) return;

    world.add({
      id: nextEntityId(),
      position: {
        x: spawnPt.x,
        z: spawnPt.z,
        yVisual: computeElevation(spawnPt.x, spawnPt.z, map),
      },
      team: entity.team,
      deployableState: {
        kind: 'harvest_carrot',
        ownerId: entity.id,
        team: entity.team ?? 'blue',
        spellId: pDef.id,
        radius: mobaToMeters(pDef.pickupRadius),
        remainingLifetime: pDef.lifetimeSeconds,
        armRemaining: 0,
        isArmed: true,
        createdAtSimSec: gameTimeSeconds,
        rank: 1,
      },
    });

    pSlot.cooldownRemaining = interval;
    pSlot.maxCooldown = interval;
  },

  isAutoAttackEmpowered(entity: GameEntity): boolean {
    const buff = entity.buffs?.find((b) => b.id === 'fresh_harvest');
    return Boolean(buff && (buff.stacks ?? 0) > 0 && (buff.remainingDuration ?? 0) > 0);
  },
};
