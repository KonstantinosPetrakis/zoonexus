import { resolveChampion } from '@zoonexus/content';
import {
  applyCrowdControl,
  applyDamage,
  calculateCurseclawOnHitDamage,
  computeDashDurationSec,
  computeElevation,
  clampToRange,
  distance2D,
  GameEntity,
  getSpellRankValue,
  isEntityDead,
  mobaToMeters,
  resolveTeleportDestination,
} from '@zoonexus/shared';
import { addOrRefreshDebuff } from '../../items/passives/shared_helpers';
import { AutoAttackHitContext, ChampionSpellKit, SpellCastContext } from '../champion_kit';

export const KIKICHA_KIT: ChampionSpellKit = {
  championId: 'kikicha',

  executeSpell(ctx: SpellCastContext): boolean {
    const {
      caster,
      champDef,
      slot,
      rank,
      world,
      map,
      targetPos,
      targetEntity,
      nextEntityId,
      itemHooks,
      onVisualEvent,
      onOffensiveTargetedCast,
      onSpellCastAnimation,
      skipAnimationCallback,
    } = ctx;
    if (!caster.position) return false;
    const ap = caster.stats?.abilityPower ?? 0;

    if (slot === 'Q') {
      const qDef = champDef.spells.Q;
      if (!targetEntity || qDef.castType !== 'target_unit') return false;
      onOffensiveTargetedCast?.(caster, targetEntity);

      const baseDmg = getSpellRankValue(qDef.baseDamage, rank);
      const totalDmg = baseDmg + ap * qDef.apRatio;
      const projSpeed = mobaToMeters(qDef.projectileSpeed);

      world.add({
        id: nextEntityId(),
        position: {
          x: caster.position.x,
          z: caster.position.z,
          yVisual: (caster.position.yVisual ?? 0) + 1.1,
        },
        velocity: { vx: 0, vz: 0 },
        team: caster.team,
        projectile: {
          sourceId: caster.id,
          targetId: targetEntity.id,
          speed: projSpeed,
          damage: totalDmg,
          damageType: 'magic',
          spellId: qDef.id,
        },
      });

      if (!skipAnimationCallback) {
        onSpellCastAnimation?.(
          caster,
          'Q',
          targetEntity.position ? { x: targetEntity.position.x, z: targetEntity.position.z } : undefined
        );
      }
      return true;
    }

    if (slot === 'W') {
      const wDef = champDef.spells.W;
      if (!targetPos || wDef.castType !== 'ground_target' || !('radius' in wDef)) return false;
      const maxRangeMeters = mobaToMeters(wDef.range);
      const origin = { x: caster.position.x, z: caster.position.z };
      const clampedPos = clampToRange(origin, targetPos, maxRangeMeters);

      const radiusMeters = mobaToMeters(wDef.radius);
      const delay = 'delaySeconds' in wDef ? (wDef.delaySeconds ?? 0.625) : 0.625;
      const baseDmg = getSpellRankValue(wDef.baseDamage, rank);
      const totalDmg = baseDmg + ap * wDef.apRatio;
      const aoeId = nextEntityId();
      const yVisual = computeElevation(clampedPos.x, clampedPos.z, map);

      world.add({
        id: aoeId,
        position: { x: clampedPos.x, z: clampedPos.z, yVisual },
        team: caster.team,
        delayedAoEState: {
          sourceId: caster.id,
          position: clampedPos,
          radius: radiusMeters,
          delayRemaining: delay,
          totalDelay: delay,
          damage: totalDmg,
          apRatio: wDef.apRatio ?? 0,
          team: caster.team ?? 'blue',
          spellId: wDef.id,
          damageType: 'magic',
          canHitStructures: wDef.canHitStructures ?? false,
        },
      });

      onVisualEvent?.({
        type: 'ground_aoe_start',
        id: aoeId,
        position: { x: clampedPos.x, yVisual, z: clampedPos.z },
        radius: radiusMeters,
        delaySeconds: delay,
        team: caster.team,
        spellId: wDef.id,
      });

      if (!skipAnimationCallback) {
        onSpellCastAnimation?.(caster, 'W', clampedPos);
      }
      return true;
    }

    if (slot === 'E') {
      const eDef = champDef.spells.E;
      if (eDef.castType !== 'self' || !('bonusAttackRange' in eDef)) return false;
      const duration = eDef.durationSeconds ?? 8.0;
      const bonusRangeMoba = getSpellRankValue(eDef.bonusAttackRange ?? 130, rank);
      const bonusRangeMeters = mobaToMeters(bonusRangeMoba);
      const percentHp = getSpellRankValue(eDef.onHitMaxHpPercent ?? 0.03, rank);

      caster.buffs = (caster.buffs ?? []).filter((b) => b.id !== 'curseclaw');
      caster.buffs.push({
        id: 'curseclaw',
        duration,
        remainingDuration: duration,
        expiresAt: 0,
        bonusAttackRange: bonusRangeMeters,
        percentMaxHp: percentHp,
        apRatio: eDef.onHitApPercentPer100Ap ?? 0.01,
      });

      if (itemHooks.onStatsDirty) {
        itemHooks.onStatsDirty(caster);
      } else if (caster.autoAttack) {
        const baseRange = mobaToMeters(champDef.baseStats.attackRange ?? 525);
        caster.autoAttack.attackRange = baseRange + bonusRangeMeters;
      }

      onVisualEvent?.({
        type: 'curseclaw_activated',
        entityId: caster.id,
        duration,
      });

      if (!skipAnimationCallback) {
        onSpellCastAnimation?.(caster, 'E');
      }
      return true;
    }

    if (slot === 'R') {
      const rDef = champDef.spells.R;
      if (!targetPos || rDef.castType !== 'ground_target' || !('dashSpeed' in rDef)) return false;
      const maxRangeMeters = mobaToMeters(rDef.range);
      const origin = { x: caster.position.x, z: caster.position.z };
      const clampedPos = resolveTeleportDestination(origin, targetPos, maxRangeMeters, map);

      const impactRadiusMeters = mobaToMeters(rDef.impactRadius ?? 325);
      const dashSpeedMeters = mobaToMeters(rDef.dashSpeed);
      const baseDmg = getSpellRankValue(rDef.baseDamage, rank);
      const totalDmg = baseDmg + ap * rDef.apRatio;
      const slowPct = getSpellRankValue(rDef.slowPercent ?? 0.5, rank);
      const slowDuration = rDef.slowDurationSeconds ?? 2.0;

      caster.dashState = {
        targetPos: clampedPos,
        speed: dashSpeedMeters,
        impactRadius: impactRadiusMeters,
        damage: totalDmg,
        apRatio: rDef.apRatio ?? 0,
        slowPercent: slowPct,
        slowDuration,
        isUnstoppable: true,
        spellId: rDef.id,
        canHitStructures: rDef.canHitStructures ?? false,
      };

      const dashDist = distance2D(origin, clampedPos);
      const dashDurationSec = computeDashDurationSec(dashDist, dashSpeedMeters);
      if (!skipAnimationCallback) {
        onSpellCastAnimation?.(caster, 'R', clampedPos, undefined, dashDurationSec);
      }
      return true;
    }

    return false;
  },

  onAutoAttackHit(ctx: AutoAttackHitContext): void {
    const { attacker, target, world, onEntityDeath, getEntityTenacity, onVisualEvent } = ctx;
    if (target.objectiveState) return;

    const curseclawBuff = attacker.buffs?.find((b) => b.id === 'curseclaw');
    if (curseclawBuff && curseclawBuff.percentMaxHp) {
      const ap = attacker.stats?.abilityPower ?? 0;
      const onHitDmg = calculateCurseclawOnHitDamage(
        target.health!.max,
        ap,
        curseclawBuff.percentMaxHp,
        curseclawBuff.apRatio ?? 0.01
      );

      const curseclawResult = applyDamage(
        target,
        {
          rawAmount: onHitDmg,
          type: 'magic',
          sourceEntityId: attacker.id,
        },
        world,
        attacker
      );

      if (curseclawResult.isDead) {
        onEntityDeath(target, attacker);
        return;
      }
    }

    if (!attacker.championSpells) return;
    const pSlot = attacker.championSpells.slots.P;
    if (pSlot.cooldownRemaining > 0) return;

    const champDef = resolveChampion('kikicha');
    const pDef = champDef.spells.P;
    if (pDef.castType !== 'passive' || pDef.passiveKind !== 'on_hit_charm') return;
    const milestoneIdx = attacker.championSpells.passiveMilestone;
    const milestone = pDef.milestones[milestoneIdx] ?? pDef.milestones[0]!;

    const ap = attacker.stats?.abilityPower ?? 0;
    const bonusDmg = milestone.baseDamage + ap * milestone.apRatio;

    const passiveResult = applyDamage(
      target,
      {
        rawAmount: bonusDmg,
        type: 'magic',
        sourceEntityId: attacker.id,
      },
      world,
      attacker
    );

    pSlot.cooldownRemaining = pDef.cooldownSeconds;

    if (passiveResult.isDead || isEntityDead(target)) {
      onEntityDeath(target, attacker);
      return;
    }

    const targetTenacity = getEntityTenacity(target);
    const effectiveCharmDuration = milestone.charmDurationSeconds * (1 - targetTenacity);
    const charmed = applyCrowdControl(target, {
      type: 'charm',
      duration: effectiveCharmDuration,
      remainingDuration: effectiveCharmDuration,
      expiresAt: 0,
      sourceEntityId: attacker.id,
    });

    if (charmed) {
      onVisualEvent?.({
        type: 'charm_applied',
        targetId: target.id,
        duration: effectiveCharmDuration,
      });
    }

    addOrRefreshDebuff(target, {
      id: 'mr_shred',
      duration: 3.0,
      value: milestone.mrShredPercent,
    });
  },

  isAutoAttackEmpowered(entity: GameEntity): boolean {
    const hasCurseclaw = Boolean(
      entity.buffs?.some(
        (b) => b.id === 'curseclaw' && (b.remainingDuration === undefined || b.remainingDuration > 0)
      )
    );
    if (hasCurseclaw) return true;
    return Boolean(entity.championSpells && entity.championSpells.slots.P.cooldownRemaining <= 0);
  },
};
