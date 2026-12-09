import { resolveChampion } from '@zoonexus/content';
import {
  applyCrowdControl,
  applyDamage,
  computeElevation,
  displaceEntityBy,
  distance2D,
  EntityActiveBuff,
  EntityActiveDebuff,
  GameEntity,
  GameWorld,
  getEntityHitboxRadius,
  getPassiveMilestoneIndex,
  getSpellRankValue,
  grantSpellShield,
  isEntityDead,
  MapDefinition,
  mobaToMeters,
  Vector2D,
} from '@zoonexus/shared';
import { addOrRefreshDebuff } from '../../items/passives/shared_helpers';
import { ChampionSpellKit, SpellCastContext, SpellItemHooks } from '../champion_kit';

function resolveAimDirection(origin: Vector2D, targetPos?: Vector2D): Vector2D {
  if (!targetPos) return { x: 0, z: 1 };
  const dx = targetPos.x - origin.x;
  const dz = targetPos.z - origin.z;
  const len = Math.hypot(dx, dz);
  if (len <= 1e-5) return { x: 0, z: 1 };
  return { x: dx / len, z: dz / len };
}

export function applyIgnatiusSmotheringAsh(
  ignatius: GameEntity | undefined,
  target: GameEntity
): void {
  if (!ignatius || isEntityDead(target) || target.objectiveState) return;
  const pDef = resolveChampion('ignatius').spells.P;
  if (pDef.castType !== 'passive' || pDef.passiveKind !== 'dot_damage_reduction') return;

  const level = ignatius.progression?.level ?? 1;
  const idx = getPassiveMilestoneIndex(level, pDef.milestoneLevels);
  const reduction = pDef.damageReductionPercent[idx] ?? pDef.damageReductionPercent[0] ?? 0.08;

  addOrRefreshDebuff(target, {
    id: 'smothering_ash',
    duration: pDef.lingerSeconds,
    value: reduction,
    sourceEntityId: ignatius.id,
  });
}

function applyIgnatiusFlameSpoutBurn(
  ignatius: GameEntity,
  target: GameEntity,
  dps: number,
  duration: number,
  maxStacks: number,
  addStack: boolean
): number {
  target.activeDebuffs = target.activeDebuffs ?? [];
  const existing = target.activeDebuffs.find(
    (d) => d.id === 'flame_spout_burn' && d.sourceEntityId === ignatius.id
  );
  let stacks = 1;
  if (existing) {
    stacks = addStack ? Math.min(maxStacks, (existing.stacks ?? 1) + 1) : Math.max(1, existing.stacks ?? 1);
    existing.stacks = stacks;
    existing.maxStacks = maxStacks;
    existing.damagePerSec = dps;
    existing.duration = duration;
    existing.remainingDuration = duration;
    existing.tickTimer = 1.0;
    existing.isIgnatiusDoT = true;
  } else {
    target.activeDebuffs.push({
      id: 'flame_spout_burn',
      expiresAt: 0,
      duration,
      remainingDuration: duration,
      value: dps,
      tickTimer: 1.0,
      sourceEntityId: ignatius.id,
      stacks: 1,
      maxStacks,
      damagePerSec: dps,
      damageType: 'magic',
      sourceChampionId: 'ignatius',
      isIgnatiusDoT: true,
    });
  }
  applyIgnatiusSmotheringAsh(ignatius, target);
  return stacks;
}

export function stepFlameSpoutConeTick(params: {
  zoneEntity: GameEntity;
  source: GameEntity | undefined;
  world: GameWorld;
  itemHooks: SpellItemHooks;
  onEntityDeath?: (target: GameEntity, killer?: GameEntity) => void;
}): void {
  const { zoneEntity, source, world, itemHooks, onEntityDeath } = params;
  const zone = zoneEntity.persistentZoneState;
  if (!zone || !zoneEntity.position || !source || isEntityDead(source)) return;

  if (zone.followSource && source.position) {
    zoneEntity.position.x = source.position.x;
    zoneEntity.position.z = source.position.z;
    zoneEntity.position.yVisual = source.position.yVisual;
  }
  const dir = source.facingDir ?? zone.direction ?? { x: 0, z: 1 };
  zone.direction = dir;

  const halfAngleRad = (((zone.coneAngleDeg ?? 65) * Math.PI) / 180) / 2;
  const burnDps = zone.burnDpsPerStack ?? 12;
  const burnDur = zone.burnDurationSec ?? 2.5;
  const maxStacks = zone.burnMaxStacks ?? 3;
  const stackInterval = zone.stackIntervalSec ?? 0.75;
  zone.stackTimersByTargetId = zone.stackTimersByTargetId ?? {};

  const enemies = world.entities.filter(
    (e: GameEntity) =>
      e.position &&
      !isEntityDead(e) &&
      e.team !== zone.team &&
      !e.objectiveState &&
      !e.altarState &&
      !e.relicState &&
      !e.projectile &&
      !e.deployableState &&
      !e.persistentZoneState
  );

  for (const enemy of enemies) {
    const targetRadius = getEntityHitboxRadius(enemy);
    if (!isPointInIgnatiusCone(zoneEntity.position, dir, enemy.position!, zone.radius, halfAngleRad, targetRadius)) {
      continue;
    }

    const prevTimer = zone.stackTimersByTargetId[enemy.id];
    let addStack = false;
    if (prevTimer === undefined) {
      zone.stackTimersByTargetId[enemy.id] = 0;
      addStack = true;
    } else {
      const nextTimer = prevTimer + zone.tickInterval;
      if (nextTimer >= stackInterval - 1e-6) {
        zone.stackTimersByTargetId[enemy.id] = nextTimer - stackInterval;
        addStack = true;
      } else {
        zone.stackTimersByTargetId[enemy.id] = nextTimer;
      }
    }

    const activeStacks = applyIgnatiusFlameSpoutBurn(source, enemy, burnDps, burnDur, maxStacks, addStack);
    const tickDamage = burnDps * activeStacks * zone.tickInterval;
    if (tickDamage <= 0) continue;

    const dmgRes = applyDamage(
      enemy,
      {
        rawAmount: tickDamage,
        type: 'magic',
        sourceEntityId: zone.sourceId,
        isSingleTarget: false,
        isDoT: true,
        spellKey: zone.spellId,
      },
      world,
      source
    );
    if (dmgRes.finalDamage > 0) {
      itemHooks.onSpellHit?.(source, enemy, dmgRes.finalDamage, world, false);
      itemHooks.onDamageReceivedPost?.(enemy, source, 'magic', false, dmgRes.finalDamage, world);
    }
    if (dmgRes.isDead || isEntityDead(enemy)) {
      onEntityDeath?.(enemy, source);
    }
  }
}

export function applyShieldZoneTick(params: {
  zoneEntity: GameEntity;
  source: GameEntity | undefined;
  world: GameWorld;
  itemHooks: SpellItemHooks;
}): void {
  const { zoneEntity, source, world, itemHooks } = params;
  const zone = zoneEntity.persistentZoneState;
  if (!zone || !zoneEntity.position) return;

  for (const ally of world.entities) {
    if (
      !ally.champion ||
      ally.team !== zone.team ||
      !ally.position ||
      isEntityDead(ally) ||
      ally.champion.isPracticeDummy
    ) {
      continue;
    }
    const dist = distance2D(zoneEntity.position, ally.position);
    if (dist > zone.radius + getEntityHitboxRadius(ally)) continue;

    if (zone.shieldAmount && zone.shieldAmount > 0 && !zone.shieldedAllyIds.includes(ally.id)) {
      zone.shieldedAllyIds.push(ally.id);
      grantSpellShield(ally, zone.shieldAmount, zone.shieldDuration ?? 3.0, source);
      if (source) {
        itemHooks.onHealOrShieldAlly?.(source, ally);
      }
      if (zone.spellId === 'ignatius_w') {
        ally.buffs = (ally.buffs ?? []).filter((b: EntityActiveBuff) => b.id !== 'lava_veil_shield');
        ally.buffs.push({
          id: 'lava_veil_shield',
          expiresAt: 0,
          duration: zone.shieldDuration ?? 3.0,
          remainingDuration: zone.shieldDuration ?? 3.0,
          value: zone.shieldAmount,
        });
      }
    }

    if ((zone.bonusArmor ?? 0) > 0 || (zone.bonusMr ?? 0) > 0) {
      ally.buffs = (ally.buffs ?? []).filter((b: EntityActiveBuff) => b.id !== 'infernal_quagmire_buff');
      ally.buffs.push({
        id: 'infernal_quagmire_buff',
        expiresAt: 0,
        duration: 0.65,
        remainingDuration: 0.65,
        bonusArmor: zone.bonusArmor,
        bonusMr: zone.bonusMr,
      });
      itemHooks.onStatsDirty?.(ally);
    }
  }
}

export function stepInfernalQuagmireTick(params: {
  zoneEntity: GameEntity;
  source: GameEntity | undefined;
  world: GameWorld;
  map: MapDefinition;
  itemHooks: SpellItemHooks;
  getEntityTenacity: (entity: GameEntity) => number;
  onEntityDeath?: (target: GameEntity, killer?: GameEntity) => void;
}): void {
  const { zoneEntity, source, world, map, itemHooks, getEntityTenacity, onEntityDeath } = params;
  const zone = zoneEntity.persistentZoneState;
  if (!zone || !zoneEntity.position) return;

  applyShieldZoneTick({ zoneEntity, source, world, itemHooks });

  const tickDamage = (zone.damagePerSec ?? 0) * zone.tickInterval;
  const enemies = world.entities.filter(
    (e: GameEntity) =>
      e.position &&
      !isEntityDead(e) &&
      e.team !== zone.team &&
      !e.objectiveState &&
      !e.altarState &&
      !e.relicState &&
      !e.projectile &&
      !e.deployableState &&
      !e.persistentZoneState
  );

  for (const enemy of enemies) {
    const dist = distance2D(zoneEntity.position, enemy.position!);
    if (dist > zone.radius + getEntityHitboxRadius(enemy)) continue;

    if (tickDamage > 0) {
      const dmgRes = applyDamage(
        enemy,
        {
          rawAmount: tickDamage,
          type: 'magic',
          sourceEntityId: zone.sourceId,
          isSingleTarget: false,
          isDoT: true,
          spellKey: zone.spellId,
        },
        world,
        source
      );
      if (source && dmgRes.finalDamage > 0) {
        itemHooks.onSpellHit?.(source, enemy, dmgRes.finalDamage, world, false);
        itemHooks.onDamageReceivedPost?.(enemy, source, 'magic', false, dmgRes.finalDamage, world);
      }
      if (dmgRes.isDead || isEntityDead(enemy)) {
        onEntityDeath?.(enemy, source);
        continue;
      }
      if (zone.appliesPassiveDoT) {
        applyIgnatiusSmotheringAsh(source, enemy);
      }
    }

    if (zone.slowPercent && zone.slowPercent > 0) {
      const tenacity = getEntityTenacity(enemy);
      const slowDur = 0.65 * (1 - tenacity);
      applyCrowdControl(enemy, {
        type: 'slow',
        duration: slowDur,
        remainingDuration: slowDur,
        expiresAt: 0,
        slowPercent: zone.slowPercent,
        sourceEntityId: zone.sourceId,
      });
    }

    if (zone.attackSpeedSlowPercent && zone.attackSpeedSlowPercent > 0) {
      addOrRefreshDebuff(enemy, {
        id: 'infernal_quagmire_debuff',
        duration: 0.65,
        value: zone.attackSpeedSlowPercent,
        sourceEntityId: zone.sourceId,
      });
      const debuff = enemy.activeDebuffs?.find((d: EntityActiveDebuff) => d.id === 'infernal_quagmire_debuff');
      if (debuff) debuff.attackSpeedSlowPercent = zone.attackSpeedSlowPercent;
      if (enemy.champion && !enemy.champion.isPracticeDummy) {
        itemHooks.onStatsDirty?.(enemy);
      }
    }
  }

  // Pull non-boss enemies inward slightly on each tick step (also stepped smoothly in spell_systems)
  void map;
  void displaceEntityBy;
}

export function isPointInIgnatiusCone(
  origin: Vector2D,
  dir: Vector2D,
  point: Vector2D,
  rangeMeters: number,
  halfAngleRad: number,
  targetRadius: number
): boolean {
  const dirLen = Math.hypot(dir.x, dir.z);
  if (dirLen <= 1e-6) return false;
  const nx = dir.x / dirLen;
  const nz = dir.z / dirLen;
  const dx = point.x - origin.x;
  const dz = point.z - origin.z;
  const dist = Math.hypot(dx, dz);
  if (dist > rangeMeters + targetRadius) return false;
  if (dist <= targetRadius + 1e-6) return true;
  const dot = (dx / dist) * nx + (dz / dist) * nz;
  const slack = targetRadius > 0 ? Math.asin(Math.min(1, targetRadius / dist)) : 0;
  return dot >= Math.cos(Math.min(Math.PI, halfAngleRad + slack));
}

export const IGNATIUS_KIT: ChampionSpellKit = {
  championId: 'ignatius',

  executeSpell(ctx: SpellCastContext): boolean {
    const {
      caster,
      champDef,
      slot,
      rank,
      world,
      map,
      targetPos,
      nextEntityId,
      itemHooks,
      getEntityTenacity,
      onVisualEvent,
      onEntityDeath,
      onSpellCastAnimation,
      skipAnimationCallback,
    } = ctx;
    if (!caster.position) return false;

    const ap = caster.stats?.abilityPower ?? 0;
    const bonusHp = caster.stats?.bonusHealth ?? 0;

    if (slot === 'Q') {
      const qDef = champDef.spells.Q;
      if (qDef.castType !== 'direction' || qDef.archetype !== 'cone_aoe') return false;
      const origin = { x: caster.position.x, z: caster.position.z };
      const dir = resolveAimDirection(origin, targetPos);
      caster.facingDir = dir;
      const rangeMeters = mobaToMeters(qDef.range);
      const duration = qDef.durationSeconds ?? 3.0;
      const tickInterval = qDef.tickIntervalSeconds ?? 0.25;
      const stackInterval = qDef.stackIntervalSeconds ?? 0.75;
      const burnDps = getSpellRankValue(qDef.burnDamagePerSec, rank) + ap * qDef.burnApRatioPerSec;

      const existingCones = world.entities.filter(
        (e: GameEntity) =>
          e.persistentZoneState?.spellId === qDef.id && e.persistentZoneState.sourceId === caster.id
      );
      for (const oldZone of existingCones) {
        world.remove(oldZone);
        onVisualEvent?.({ type: 'zone_end', id: oldZone.id, spellId: qDef.id });
      }

      const zoneId = nextEntityId();
      const zonePos = {
        x: origin.x,
        z: origin.z,
        yVisual: caster.position.yVisual ?? 0,
      };
      const zoneEntity: GameEntity = {
        id: zoneId,
        position: zonePos,
        team: caster.team,
        persistentZoneState: {
          sourceId: caster.id,
          team: caster.team ?? 'blue',
          spellId: qDef.id,
          shape: 'cone',
          followSource: qDef.followCaster ?? true,
          radius: rangeMeters,
          coneAngleDeg: qDef.coneAngleDeg,
          direction: dir,
          remainingDuration: duration,
          totalDuration: duration,
          tickInterval,
          tickTimer: tickInterval,
          stackIntervalSec: stackInterval,
          stackTimersByTargetId: {},
          burnDpsPerStack: burnDps,
          burnDurationSec: qDef.burnDurationSeconds,
          burnMaxStacks: qDef.burnMaxStacks,
          shieldedAllyIds: [],
          appliesPassiveDoT: true,
        },
      };
      world.add(zoneEntity);

      stepFlameSpoutConeTick({
        zoneEntity,
        source: caster,
        world,
        itemHooks,
        onEntityDeath,
      });

      onVisualEvent?.({
        type: 'cone_blast',
        id: zoneId,
        casterId: caster.id,
        origin: zonePos,
        direction: dir,
        range: rangeMeters,
        angleDeg: qDef.coneAngleDeg,
        duration,
        followCaster: qDef.followCaster ?? true,
        spellId: qDef.id,
        team: caster.team,
      });

      if (!skipAnimationCallback) {
        onSpellCastAnimation?.(caster, 'Q', targetPos);
      }
      return true;
    }

    if (slot === 'W') {
      const wDef = champDef.spells.W;
      if (wDef.castType !== 'self' || !('archetype' in wDef) || wDef.archetype !== 'shield_zone') {
        return false;
      }
      const radiusMeters = mobaToMeters(wDef.radius);
      const maxHpRatio = wDef.shieldMaxHpRatio ? getSpellRankValue(wDef.shieldMaxHpRatio, rank) : 0;
      const bonusHpRatio = wDef.shieldBonusHpRatio ?? 0;
      const shieldAmount =
        getSpellRankValue(wDef.shieldBase, rank) +
        (caster.health?.max ?? 0) * maxHpRatio +
        bonusHp * bonusHpRatio;
      const zonePos = {
        x: caster.position.x,
        z: caster.position.z,
        yVisual: computeElevation(caster.position.x, caster.position.z, map),
      };
      const zoneId = nextEntityId();
      const zoneEntity: GameEntity = {
        id: zoneId,
        position: zonePos,
        team: caster.team,
        persistentZoneState: {
          sourceId: caster.id,
          team: caster.team ?? 'blue',
          spellId: wDef.id,
          radius: radiusMeters,
          remainingDuration: wDef.durationSeconds,
          totalDuration: wDef.durationSeconds,
          followSource: wDef.followCaster,
          tickInterval: 0.25,
          tickTimer: 0.25,
          shieldedAllyIds: [],
          shieldAmount,
          shieldDuration: wDef.shieldDurationSeconds,
        },
      };
      world.add(zoneEntity);
      applyShieldZoneTick({ zoneEntity, source: caster, world, itemHooks });

      onVisualEvent?.({
        type: 'zone_start',
        id: zoneId,
        casterId: caster.id,
        position: zonePos,
        radius: radiusMeters,
        duration: wDef.durationSeconds,
        followCaster: false,
        spellId: wDef.id,
        team: caster.team,
      });
      onVisualEvent?.({
        type: 'self_buff_burst',
        entityId: caster.id,
        position: zonePos,
        spellId: wDef.id,
        team: caster.team,
      });

      if (!skipAnimationCallback) {
        onSpellCastAnimation?.(caster, 'W');
      }
      return true;
    }

    if (slot === 'E') {
      const eDef = champDef.spells.E;
      if (eDef.castType !== 'direction' || eDef.archetype !== 'hook_projectile') return false;
      const origin = { x: caster.position.x, z: caster.position.z };
      const dir = resolveAimDirection(origin, targetPos);
      const rangeMeters = mobaToMeters(eDef.range);
      const halfWidthMeters = mobaToMeters(eDef.width) / 2;
      const projSpeedMeters = mobaToMeters(eDef.projectileSpeed);
      const damage = getSpellRankValue(eDef.baseDamage, rank) + bonusHp * eDef.bonusHpRatio;
      const slowPct = getSpellRankValue(eDef.slowPercent, rank);
      const projId = nextEntityId();
      const spawnPos = {
        x: origin.x,
        z: origin.z,
        yVisual: (caster.position.yVisual ?? 0) + 1.0,
      };

      world.add({
        id: projId,
        position: spawnPos,
        velocity: { vx: 0, vz: 0 },
        team: caster.team,
        projectile: {
          sourceId: caster.id,
          speed: projSpeedMeters,
          damage,
          damageType: eDef.damageType,
          spellId: eDef.id,
          isLinear: true,
          isSingleTarget: false,
          direction: dir,
          maxDistance: rangeMeters,
          distanceTraveled: 0,
          hitRadius: halfWidthMeters,
          stopOnFirstTarget: !eDef.pierceAllEnemies,
          phase: 'reach',
          hitEntityIds: [],
          startX: origin.x,
          startZ: origin.z,
          sourceSlot: 'E',
          metadata: {
            slowPercent: slowPct,
            slowDurationSec: eDef.slowDurationSeconds,
            pullStopDistanceMeters: mobaToMeters(eDef.pullStopDistance),
            pullSpeedMps: mobaToMeters(eDef.pullSpeed),
          },
        },
      });

      onVisualEvent?.({
        type: 'tether_update',
        id: projId,
        casterId: caster.id,
        targetPos: spawnPos,
        phase: 'reach',
        spellId: eDef.id,
        team: caster.team,
      });

      if (!skipAnimationCallback) {
        onSpellCastAnimation?.(caster, 'E', targetPos);
      }
      return true;
    }

    if (slot === 'R') {
      const rDef = champDef.spells.R;
      if (rDef.castType !== 'self' || !('archetype' in rDef) || rDef.archetype !== 'channeled_zone') {
        return false;
      }
      const radiusMeters = mobaToMeters(rDef.radius);
      const zonePos = {
        x: caster.position.x,
        z: caster.position.z,
        yVisual: computeElevation(caster.position.x, caster.position.z, map),
      };
      const zoneId = nextEntityId();
      const dps = getSpellRankValue(rDef.zoneDamagePerSec, rank) + bonusHp * rDef.zoneBonusHpRatioPerSec;
      const shieldAmt = getSpellRankValue(rDef.allyShieldBase, rank) + bonusHp * rDef.allyShieldBonusHpRatio;
      const bonusArmor = getSpellRankValue(rDef.allyBonusArmor, rank);
      const bonusMr = getSpellRankValue(rDef.allyBonusMr, rank);
      const asSlow = getSpellRankValue(rDef.attackSpeedSlowPercent, rank);

      const zoneEntity: GameEntity = {
        id: zoneId,
        position: zonePos,
        team: caster.team,
        persistentZoneState: {
          sourceId: caster.id,
          team: caster.team ?? 'blue',
          spellId: rDef.id,
          radius: radiusMeters,
          remainingDuration: rDef.channelDurationSeconds,
          totalDuration: rDef.channelDurationSeconds,
          followSource: false,
          tickInterval: rDef.tickIntervalSeconds,
          tickTimer: rDef.tickIntervalSeconds,
          shieldedAllyIds: [],
          shieldAmount: shieldAmt,
          shieldDuration: rDef.allyShieldDurationSeconds,
          bonusArmor,
          bonusMr,
          damagePerSec: dps,
          pullSpeedMps: mobaToMeters(rDef.pullSpeedPerSec),
          slowPercent: rDef.slowPercent,
          attackSpeedSlowPercent: asSlow,
          appliesPassiveDoT: true,
        },
      };
      world.add(zoneEntity);

      caster.channelState = {
        slot: 'R',
        spellId: rDef.id,
        spellName: rDef.name,
        elapsed: 0,
        duration: rDef.channelDurationSeconds,
        interruptibleOnMove: rDef.interruptibleOnMove,
        zoneEntityId: zoneId,
      };

      stepInfernalQuagmireTick({
        zoneEntity,
        source: caster,
        world,
        map,
        itemHooks,
        getEntityTenacity,
        onEntityDeath,
      });

      onVisualEvent?.({
        type: 'zone_start',
        id: zoneId,
        casterId: caster.id,
        position: zonePos,
        radius: radiusMeters,
        duration: rDef.channelDurationSeconds,
        followCaster: false,
        spellId: rDef.id,
        team: caster.team,
      });

      if (!skipAnimationCallback) {
        onSpellCastAnimation?.(caster, 'R', undefined, undefined, rDef.channelDurationSeconds);
      }
      return true;
    }

    return false;
  },
};
