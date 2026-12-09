import { resolveChampion } from '@zoonexus/content';
import {
  applyCrowdControl,
  applyDamage,
  calculateDistanceScaledDamage,
  calculateMissingHpDamage,
  computeElevation,
  displaceEntityBy,
  distance2D,
  GameEntity,
  GameWorld,
  getEntityHitboxRadius,
  getPassiveMilestoneIndex,
  isEntityDead,
  MapDefinition,
  metersToMoba,
  mobaToMeters,
  moveEntityTo,
  resolveMovementCollision,
  scaleByLevel,
  SpellVisualEvent,
  Vector2D,
} from '@zoonexus/shared';
import { resolveEntity } from '../combat/combat_helpers';
import { addOrRefreshDebuff } from '../items/passives/shared_helpers';
import { SpellItemHooks } from './champion_kit';
import {
  applyIgnatiusSmotheringAsh,
  applyShieldZoneTick,
  stepFlameSpoutConeTick,
  stepInfernalQuagmireTick,
} from './kits/ignatius_kit';

function distancePointToSegment2D(p: Vector2D, a: Vector2D, b: Vector2D): number {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const lenSq = abx * abx + abz * abz;
  if (lenSq <= 1e-8) return distance2D(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.z - a.z) * abz) / lenSq));
  return Math.hypot(p.x - (a.x + t * abx), p.z - (a.z + t * abz));
}

export function stepChargeRecharges(world: GameWorld, simDt: number): void {
  for (const entity of world.entities) {
    if (!entity.championSpells) continue;
    const cdr = Math.min(0.4, entity.stats?.cooldownReduction ?? 0);
    for (const key of ['Q', 'W', 'E', 'R'] as const) {
      const slot = entity.championSpells.slots[key];
      if (!slot.maxCharges || slot.charges === undefined) continue;
      if (slot.charges >= slot.maxCharges) {
        slot.rechargeRemaining = 0;
        continue;
      }
      const maxRecharge = Math.max(0.5, (slot.maxRecharge ?? 20) * (1 - cdr));
      if ((slot.rechargeRemaining ?? 0) <= 0) {
        slot.rechargeRemaining = maxRecharge;
      }
      slot.rechargeRemaining = (slot.rechargeRemaining ?? 0) - simDt;
      while (slot.rechargeRemaining <= 0 && slot.charges < slot.maxCharges) {
        slot.charges += 1;
        if (slot.charges < slot.maxCharges) {
          slot.rechargeRemaining += maxRecharge;
        } else {
          slot.rechargeRemaining = 0;
        }
      }
    }
  }
}

export function stepChampionDoTs(
  world: GameWorld,
  simDt: number,
  entityById: ReadonlyMap<number, GameEntity> | undefined,
  itemHooks: SpellItemHooks,
  onEntityDeath: (target: GameEntity, killer?: GameEntity) => void
): void {
  for (const entity of world.entities) {
    if (!entity.activeDebuffs || entity.activeDebuffs.length === 0 || isEntityDead(entity) || !entity.health) {
      continue;
    }
    for (const debuff of entity.activeDebuffs) {
      if ((debuff.remainingDuration ?? 0) <= 0) continue;
      if (debuff.id !== 'flame_spout_burn' && debuff.id !== 'burrow_trap_dot') continue;

      const tickPeriod = debuff.id === 'flame_spout_burn' ? 1.0 : 0.25;
      debuff.tickTimer = (debuff.tickTimer ?? tickPeriod) - simDt;
      if (debuff.tickTimer > 0) continue;
      debuff.tickTimer += tickPeriod;

      const source = debuff.sourceEntityId ? resolveEntity(world, entityById, debuff.sourceEntityId) : undefined;
      const rawAmount =
        debuff.id === 'flame_spout_burn'
          ? (debuff.damagePerSec ?? debuff.value) * (debuff.stacks ?? 1)
          : (debuff.damagePerSec ?? debuff.value) * tickPeriod;

      const dmgType = debuff.damageType ?? (debuff.id === 'burrow_trap_dot' ? 'physical' : 'magic');
      const res = applyDamage(
        entity,
        {
          rawAmount,
          type: dmgType,
          sourceEntityId: debuff.sourceEntityId,
          isDoT: true,
          isSingleTarget: debuff.id === 'burrow_trap_dot',
          spellKey: debuff.id === 'flame_spout_burn' ? 'ignatius_q' : 'lily_w',
        },
        world,
        source
      );

      if (source && res.finalDamage > 0) {
        itemHooks.onSpellHit?.(source, entity, res.finalDamage, world, debuff.id === 'burrow_trap_dot');
        itemHooks.onDamageReceivedPost?.(entity, source, dmgType, false, res.finalDamage, world);
      }
      if (debuff.isIgnatiusDoT && !res.isDead && !isEntityDead(entity)) {
        applyIgnatiusSmotheringAsh(source, entity);
      }
      if (res.isDead || isEntityDead(entity)) {
        onEntityDeath(entity, source);
        break;
      }
    }
  }
}

export function stepPulls(
  world: GameWorld,
  simDt: number,
  map: MapDefinition,
  getEntityTenacity: (entity: GameEntity) => number
): void {
  for (const entity of world.entities) {
    const pull = entity.pullState;
    if (!pull || !entity.position) continue;
    if (isEntityDead(entity) || entity.monster?.isEpicBoss || entity.objectiveState) {
      entity.pullState = undefined;
      continue;
    }

    const dx = pull.targetPos.x - entity.position.x;
    const dz = pull.targetPos.z - entity.position.z;
    const dist = Math.hypot(dx, dz);
    const step = pull.speed * simDt;

    if (dist <= Math.max(0.25, step)) {
      const resolved = resolveMovementCollision(entity.position, pull.targetPos, getEntityHitboxRadius(entity), map);
      moveEntityTo(entity, resolved, map);
      if (pull.slowPercent && pull.slowDuration) {
        const tenacity = getEntityTenacity(entity);
        const effectiveDur = pull.slowDuration * (1 - tenacity);
        applyCrowdControl(entity, {
          type: 'slow',
          duration: effectiveDur,
          remainingDuration: effectiveDur,
          expiresAt: 0,
          slowPercent: pull.slowPercent,
          sourceEntityId: pull.sourceEntityId,
        });
      }
      entity.pullState = undefined;
    } else {
      const next = {
        x: entity.position.x + (dx / dist) * step,
        z: entity.position.z + (dz / dist) * step,
      };
      const resolved = resolveMovementCollision(entity.position, next, getEntityHitboxRadius(entity), map);
      if (distance2D(entity.position, resolved) < step * 0.15) {
        entity.pullState = undefined;
      } else {
        moveEntityTo(entity, resolved, map);
      }
    }
  }
}

export function cancelEntityChannel(
  entity: GameEntity,
  world: GameWorld,
  onVisualEvent?: (evt: SpellVisualEvent) => void
): void {
  const ch = entity.channelState;
  if (!ch) return;
  entity.channelState = undefined;
  if (ch.zoneEntityId !== undefined) {
    const zone = world.entities.find((e: GameEntity) => e.id === ch.zoneEntityId);
    if (zone) {
      world.remove(zone);
    }
    onVisualEvent?.({ type: 'zone_end', id: ch.zoneEntityId, spellId: ch.spellId });
  }
}

export function stepChannelsAndPersistentZones(
  world: GameWorld,
  simDt: number,
  map: MapDefinition,
  entityById: ReadonlyMap<number, GameEntity> | undefined,
  itemHooks: SpellItemHooks,
  getEntityTenacity: (entity: GameEntity) => number,
  onEntityDeath: (target: GameEntity, killer?: GameEntity) => void,
  onVisualEvent?: (evt: SpellVisualEvent) => void
): void {
  for (const entity of world.entities) {
    const ch = entity.channelState;
    if (!ch) continue;
    const hardCC =
      isEntityDead(entity) ||
      entity.stasisUntilSimSec !== undefined ||
      entity.crowdControl?.type === 'charm' ||
      entity.crowdControl?.type === 'stun';
    if (hardCC) {
      cancelEntityChannel(entity, world, onVisualEvent);
      continue;
    }
    ch.elapsed += simDt;
    if (ch.elapsed >= ch.duration) {
      entity.channelState = undefined;
    }
  }

  const zones = world.entities.filter((e: GameEntity) => Boolean(e.persistentZoneState));
  for (const zoneEnt of zones) {
    const zone = zoneEnt.persistentZoneState!;
    const source = resolveEntity(world, entityById, zone.sourceId);
    zone.remainingDuration -= simDt;
    if (zone.remainingDuration <= 0 || (zone.spellId === 'ignatius_q' && (!source || isEntityDead(source)))) {
      world.remove(zoneEnt);
      onVisualEvent?.({ type: 'zone_end', id: zoneEnt.id, spellId: zone.spellId });
      continue;
    }

    if (zone.followSource && source?.position && zoneEnt.position) {
      zoneEnt.position.x = source.position.x;
      zoneEnt.position.z = source.position.z;
      zoneEnt.position.yVisual = source.position.yVisual;
      if (zone.shape === 'cone' && source.facingDir) {
        zone.direction = source.facingDir;
      }
    }

    if (zone.pullSpeedMps && zone.pullSpeedMps > 0 && zoneEnt.position) {
      const pullStep = zone.pullSpeedMps * simDt;
      for (const enemy of world.entities) {
        if (
          !enemy.position ||
          isEntityDead(enemy) ||
          enemy.team === zone.team ||
          enemy.objectiveState ||
          enemy.altarState ||
          enemy.relicState ||
          enemy.projectile ||
          enemy.deployableState ||
          enemy.persistentZoneState ||
          enemy.champion?.isPracticeDummy ||
          enemy.monster?.isEpicBoss
        ) {
          continue;
        }
        const dx = zoneEnt.position.x - enemy.position.x;
        const dz = zoneEnt.position.z - enemy.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= 0.35 || dist > zone.radius + getEntityHitboxRadius(enemy)) continue;
        const step = Math.min(pullStep, dist - 0.3);
        if (step > 0) {
          displaceEntityBy(enemy, (dx / dist) * step, (dz / dist) * step, map);
        }
      }
    }

    zone.tickTimer -= simDt;
    if (zone.tickTimer <= 0) {
      zone.tickTimer += zone.tickInterval;
      if (zone.spellId === 'ignatius_r') {
        stepInfernalQuagmireTick({
          zoneEntity: zoneEnt,
          source,
          world,
          map,
          itemHooks,
          getEntityTenacity,
          onEntityDeath,
        });
      } else if (zone.spellId === 'ignatius_q') {
        stepFlameSpoutConeTick({
          zoneEntity: zoneEnt,
          source,
          world,
          itemHooks,
          onEntityDeath,
        });
      } else {
        applyShieldZoneTick({ zoneEntity: zoneEnt, source, world, itemHooks });
      }
    }
  }
}

function collectHarvestCarrot(
  owner: GameEntity,
  carrotEnt: GameEntity,
  world: GameWorld,
  itemHooks: SpellItemHooks,
  onVisualEvent?: (evt: SpellVisualEvent) => void
): void {
  const pDef = resolveChampion('lily').spells.P;
  if (pDef.castType !== 'passive' || pDef.passiveKind !== 'harvest_pickup') return;

  const level = owner.progression?.level ?? 1;
  const idx = getPassiveMilestoneIndex(level, pDef.milestoneLevels);
  const manaRestore = scaleByLevel(pDef.manaRestoreMin, pDef.manaRestoreMax, level);
  const asBonus = pDef.attackSpeedBonus[idx] ?? pDef.attackSpeedBonus[0] ?? 0.3;

  if (owner.mana) {
    owner.mana.current = Math.min(owner.mana.max, owner.mana.current + manaRestore);
  }
  if (owner.position) {
    onVisualEvent?.({
      type: 'mana_restore_popup',
      entityId: owner.id,
      amount: manaRestore,
      position: {
        x: owner.position.x,
        yVisual: owner.position.yVisual ?? 0,
        z: owner.position.z,
      },
    });
  }
  if (carrotEnt.position) {
    onVisualEvent?.({
      type: 'pickup_collected',
      position: {
        x: carrotEnt.position.x,
        yVisual: carrotEnt.position.yVisual ?? 0,
        z: carrotEnt.position.z,
      },
      collectorId: owner.id,
      spellId: pDef.id,
    });
  }

  owner.buffs = (owner.buffs ?? []).filter((b) => b.id !== 'fresh_harvest');
  owner.buffs.push({
    id: 'fresh_harvest',
    expiresAt: 0,
    duration: pDef.buffDurationSeconds,
    remainingDuration: pDef.buffDurationSeconds,
    bonusAttackSpeedPercent: asBonus,
    stacks: pDef.empoweredAttackCount,
  });

  if (owner.championSpells) {
    const refund = pDef.basicCooldownRefundSeconds;
    for (const key of ['Q', 'W', 'E'] as const) {
      const slot = owner.championSpells.slots[key];
      if (slot.cooldownRemaining > 0) {
        slot.cooldownRemaining = Math.max(0, slot.cooldownRemaining - refund);
      }
      if (slot.maxCharges && slot.charges !== undefined && slot.charges < slot.maxCharges) {
        slot.rechargeRemaining = Math.max(0, (slot.rechargeRemaining ?? 0) - refund);
        if (slot.rechargeRemaining <= 0) {
          slot.charges += 1;
          slot.rechargeRemaining =
            slot.charges < slot.maxCharges ? (slot.maxRecharge ?? 20) : 0;
        }
      }
    }
  }

  itemHooks.onStatsDirty?.(owner);
  world.remove(carrotEnt);
}

export function stepDeployables(
  world: GameWorld,
  simDt: number,
  gameTimeSeconds: number,
  entityById: ReadonlyMap<number, GameEntity> | undefined,
  itemHooks: SpellItemHooks,
  getEntityTenacity: (entity: GameEntity) => number,
  onVisualEvent?: (evt: SpellVisualEvent) => void
): void {
  const deployables = world.entities.filter((e: GameEntity) => Boolean(e.deployableState));
  for (const ent of deployables) {
    const d = ent.deployableState!;
    d.remainingLifetime -= simDt;
    if (d.remainingLifetime <= 0) {
      world.remove(ent);
      continue;
    }

    if (!d.isArmed) {
      d.armRemaining -= simDt;
      if (d.armRemaining <= 0) {
        d.armRemaining = 0;
        d.isArmed = true;
      }
    }

    if (!ent.position) continue;

    if (d.kind === 'harvest_carrot') {
      const owner = resolveEntity(world, entityById, d.ownerId);
      if (owner && owner.position && !isEntityDead(owner)) {
        const dist = distance2D(ent.position, owner.position);
        if (dist <= d.radius + getEntityHitboxRadius(owner)) {
          collectHarvestCarrot(owner, ent, world, itemHooks, onVisualEvent);
        }
      }
      continue;
    }

    if (d.kind === 'burrow_trap' && d.isArmed) {
      const target = world.entities.find(
        (e: GameEntity) =>
          e.position &&
          !isEntityDead(e) &&
          Boolean(e.champion) &&
          e.team !== d.team &&
          !e.objectiveState &&
          !e.altarState &&
          !e.relicState &&
          !e.projectile &&
          !e.deployableState &&
          !e.persistentZoneState &&
          distance2D(ent.position!, e.position) <= d.radius + getEntityHitboxRadius(e)
      );
      if (!target) continue;

      const rootBase = d.rootDuration ?? 1.25;
      const effectiveRoot = rootBase * (1 - getEntityTenacity(target));
      applyCrowdControl(target, {
        type: 'root',
        duration: effectiveRoot,
        remainingDuration: effectiveRoot,
        expiresAt: 0,
        sourceEntityId: d.ownerId,
      });

      const revealDur = d.revealDuration ?? 1.25;
      target.revealState = target.revealState ?? { blueUntilSimSec: 0, redUntilSimSec: 0 };
      if (d.team === 'blue') {
        target.revealState.blueUntilSimSec = Math.max(
          target.revealState.blueUntilSimSec,
          gameTimeSeconds + revealDur
        );
      } else if (d.team === 'red') {
        target.revealState.redUntilSimSec = Math.max(
          target.revealState.redUntilSimSec,
          gameTimeSeconds + revealDur
        );
      }

      addOrRefreshDebuff(target, {
        id: 'burrow_trap_revealed',
        duration: revealDur,
        value: 1,
        sourceEntityId: d.ownerId,
      });

      const totalDot = d.payloadDamage ?? 40;
      target.activeDebuffs = (target.activeDebuffs ?? []).filter((db: { id: string }) => db.id !== 'burrow_trap_dot');
      target.activeDebuffs.push({
        id: 'burrow_trap_dot',
        expiresAt: 0,
        duration: rootBase,
        remainingDuration: rootBase,
        value: totalDot,
        tickTimer: 0.25,
        sourceEntityId: d.ownerId,
        damagePerSec: totalDot / rootBase,
        damageType: 'physical',
        sourceChampionId: 'lily',
      });

      onVisualEvent?.({
        type: 'trap_triggered',
        position: { x: ent.position.x, yVisual: ent.position.yVisual ?? 0, z: ent.position.z },
        targetId: target.id,
        radius: d.radius,
        spellId: d.spellId,
        team: d.team,
      });

      world.remove(ent);
    }
  }
}

function applyIgnatiusClawGrab(params: {
  projEnt: GameEntity;
  target: GameEntity;
  source: GameEntity | undefined;
  world: GameWorld;
  map: MapDefinition;
  itemHooks: SpellItemHooks;
  getEntityTenacity: (entity: GameEntity) => number;
  onEntityDeath: (target: GameEntity, killer?: GameEntity) => void;
}): void {
  const { projEnt, target, source, world, map, itemHooks, getEntityTenacity, onEntityDeath } = params;
  const p = projEnt.projectile!;
  p.hitEntityIds = p.hitEntityIds ?? [];
  if (p.hitEntityIds.includes(target.id)) return;
  p.hitEntityIds.push(target.id);

  const dmgRes = applyDamage(
    target,
    {
      rawAmount: p.damage,
      type: p.damageType ?? 'magic',
      sourceEntityId: p.sourceId,
      isSingleTarget: false,
      spellKey: p.spellId,
    },
    world,
    source
  );
  if (source && dmgRes.finalDamage > 0) {
    itemHooks.onSpellHit?.(source, target, dmgRes.finalDamage, world, false);
    itemHooks.onDamageReceivedPost?.(target, source, p.damageType ?? 'magic', false, dmgRes.finalDamage, world);
  }
  if (dmgRes.isDead || isEntityDead(target)) {
    onEntityDeath(target, source);
    return;
  }

  const slowPct = p.metadata?.slowPercent ?? 0.35;
  const slowDur = p.metadata?.slowDurationSec ?? 1.5;
  if (!target.monster?.isEpicBoss && target.position) {
    const dir = p.direction ?? { x: 0, z: 1 };
    const anchorX = source?.position?.x ?? p.startX ?? 0;
    const anchorZ = source?.position?.z ?? p.startZ ?? 0;
    const stopDist = p.metadata?.pullStopDistanceMeters ?? mobaToMeters(180);
    const rawDest = { x: anchorX + dir.x * stopDist, z: anchorZ + dir.z * stopDist };
    const resolvedDest = resolveMovementCollision(target.position, rawDest, getEntityHitboxRadius(target), map);
    target.pullState = {
      sourceEntityId: p.sourceId ?? 0,
      targetPos: resolvedDest,
      speed: p.metadata?.pullSpeedMps ?? mobaToMeters(1800),
      spellId: p.spellId ?? 'ignatius_e',
      slowPercent: slowPct,
      slowDuration: slowDur,
    };
  } else {
    const effSlow = slowDur * (1 - getEntityTenacity(target));
    applyCrowdControl(target, {
      type: 'slow',
      duration: effSlow,
      remainingDuration: effSlow,
      expiresAt: 0,
      slowPercent: slowPct,
      sourceEntityId: p.sourceId,
    });
  }
}

export function stepLinearSkillshots(
  world: GameWorld,
  simDt: number,
  map: MapDefinition,
  entityById: ReadonlyMap<number, GameEntity> | undefined,
  itemHooks: SpellItemHooks,
  getEntityTenacity: (entity: GameEntity) => number,
  onEntityDeath: (target: GameEntity, killer?: GameEntity) => void,
  onVisualEvent?: (evt: SpellVisualEvent) => void
): void {
  const skillshots = world.entities.filter((e: GameEntity) => Boolean(e.projectile?.isLinear));
  for (const proj of skillshots) {
    const p = proj.projectile!;
    if (!proj.position || !p.direction) continue;
    const source = p.sourceId ? resolveEntity(world, entityById, p.sourceId) : undefined;
    const hitRadius = p.hitRadius ?? 0.8;

    const findSweepHits = (a: Vector2D, b: Vector2D): GameEntity[] => {
      const hits: Array<{ entity: GameEntity; distAlong: number }> = [];
      for (const candidate of world.entities) {
        if (
          !candidate.position ||
          isEntityDead(candidate) ||
          candidate.team === proj.team ||
          candidate.objectiveState ||
          candidate.altarState ||
          candidate.relicState ||
          candidate.projectile ||
          candidate.deployableState ||
          candidate.persistentZoneState
        ) {
          continue;
        }
        if (p.championsOnly && !candidate.champion) continue;
        const maxDist = hitRadius + getEntityHitboxRadius(candidate);
        if (distancePointToSegment2D(candidate.position, a, b) <= maxDist) {
          hits.push({ entity: candidate, distAlong: distance2D(a, candidate.position) });
        }
      }
      hits.sort((lhs, rhs) => lhs.distAlong - rhs.distAlong);
      return hits.map((h) => h.entity);
    };

    // Two-way sweeping claw (Ignatius E)
    if (p.spellId === 'ignatius_e') {
      const origin = { x: p.startX ?? proj.position.x, z: p.startZ ?? proj.position.z };
      const step = p.speed * simDt;

      if (p.phase === 'reach') {
        const remaining = (p.maxDistance ?? 13.5) - (p.distanceTraveled ?? 0);
        const advance = Math.min(remaining, step);
        proj.position.x += p.direction.x * advance;
        proj.position.z += p.direction.z * advance;
        proj.position.yVisual = computeElevation(proj.position.x, proj.position.z, map) + 1.0;
        p.distanceTraveled = (p.distanceTraveled ?? 0) + advance;
        if (p.distanceTraveled >= (p.maxDistance ?? 13.5) - 1e-4) {
          p.phase = 'latch';
          p.latchRemainingSec = 0.08;
          onVisualEvent?.({
            type: 'tether_update',
            id: proj.id,
            casterId: p.sourceId ?? 0,
            targetPos: { ...proj.position },
            phase: 'latch',
            spellId: p.spellId,
            team: proj.team,
          });
        } else {
          onVisualEvent?.({
            type: 'tether_update',
            id: proj.id,
            casterId: p.sourceId ?? 0,
            targetPos: { ...proj.position },
            phase: 'reach',
            spellId: p.spellId,
            team: proj.team,
          });
        }
        continue;
      }

      if (p.phase === 'latch') {
        p.latchRemainingSec = (p.latchRemainingSec ?? 0) - simDt;
        const hits = findSweepHits(proj.position, proj.position);
        for (const tgt of hits) {
          applyIgnatiusClawGrab({ projEnt: proj, target: tgt, source, world, map, itemHooks, getEntityTenacity, onEntityDeath });
        }
        if (p.latchRemainingSec <= 0) {
          p.phase = 'retract';
          onVisualEvent?.({
            type: 'tether_update',
            id: proj.id,
            casterId: p.sourceId ?? 0,
            targetPos: { ...proj.position },
            phase: 'pull',
            spellId: p.spellId,
            team: proj.team,
          });
        }
        continue;
      }

      // phase === 'retract'
      const prev = { x: proj.position.x, z: proj.position.z };
      const distBack = distance2D(prev, origin);
      const moveBack = Math.min(distBack, step);
      const nx = distBack > 1e-5 ? (origin.x - prev.x) / distBack : -p.direction.x;
      const nz = distBack > 1e-5 ? (origin.z - prev.z) / distBack : -p.direction.z;
      const next = { x: prev.x + nx * moveBack, z: prev.z + nz * moveBack };
      proj.position.x = next.x;
      proj.position.z = next.z;
      proj.position.yVisual = computeElevation(next.x, next.z, map) + 1.0;

      const hits = findSweepHits(prev, next);
      for (const tgt of hits) {
        applyIgnatiusClawGrab({ projEnt: proj, target: tgt, source, world, map, itemHooks, getEntityTenacity, onEntityDeath });
      }

      if (distance2D(next, origin) <= 0.25) {
        onVisualEvent?.({
          type: 'tether_update',
          id: proj.id,
          casterId: p.sourceId ?? 0,
          targetPos: { ...proj.position },
          phase: 'end',
          spellId: p.spellId,
          team: proj.team,
        });
        world.remove(proj);
      } else {
        onVisualEvent?.({
          type: 'tether_update',
          id: proj.id,
          casterId: p.sourceId ?? 0,
          targetPos: { ...proj.position },
          phase: 'pull',
          spellId: p.spellId,
          team: proj.team,
        });
      }
      continue;
    }

    // Standard linear skillshot (Lily Q, Lily R)
    const prev = { x: proj.position.x, z: proj.position.z };
    const step = p.speed * simDt;
    const maxDist = p.maxDistance ?? Infinity;
    const remaining = Number.isFinite(maxDist) ? maxDist - (p.distanceTraveled ?? 0) : step;
    const advance = Math.min(step, remaining);
    const next = {
      x: prev.x + p.direction.x * advance,
      z: prev.z + p.direction.z * advance,
    };
    proj.position.x = next.x;
    proj.position.z = next.z;
    proj.position.yVisual = computeElevation(next.x, next.z, map) + 1.1;
    p.distanceTraveled = (p.distanceTraveled ?? 0) + advance;

    const hits = findSweepHits(prev, next);
    if (hits.length > 0) {
      const primary = hits[0]!;
      const impactPos = {
        x: primary.position!.x,
        yVisual: primary.position!.yVisual ?? 0,
        z: primary.position!.z,
      };

      if (p.spellId === 'lily_r') {
        const expRadius = p.metadata?.explosionRadiusMeters ?? mobaToMeters(350);
        const innerRadius = p.metadata?.innerRadiusMeters ?? mobaToMeters(140);
        const outerMult = p.metadata?.outerSplashMultiplier ?? 0.7;
        const missingRatio = p.metadata?.missingHpPercent ?? 0.15;

        for (const target of world.entities) {
          if (
            !target.position ||
            !target.health ||
            isEntityDead(target) ||
            target.team === proj.team ||
            target.objectiveState ||
            target.altarState ||
            target.relicState ||
            target.projectile ||
            target.deployableState ||
            target.persistentZoneState
          ) {
            continue;
          }
          const dCenter = distance2D(impactPos, target.position);
          if (dCenter > expRadius + getEntityHitboxRadius(target)) continue;

          const isInner = target.id === primary.id || dCenter <= innerRadius + getEntityHitboxRadius(target);
          const fullDmg = calculateMissingHpDamage(
            p.damage,
            target.health.current,
            target.health.max,
            missingRatio
          );
          const finalRaw = isInner ? fullDmg : fullDmg * outerMult;
          const res = applyDamage(
            target,
            {
              rawAmount: finalRaw,
              type: 'physical',
              sourceEntityId: p.sourceId,
              isSingleTarget: false,
              spellKey: p.spellId,
            },
            world,
            source
          );
          if (source && res.finalDamage > 0) {
            itemHooks.onSpellHit?.(source, target, res.finalDamage, world, false);
            itemHooks.onDamageReceivedPost?.(target, source, 'physical', false, res.finalDamage, world);
          }
          if (res.isDead || isEntityDead(target)) {
            onEntityDeath(target, source);
          }
        }

        onVisualEvent?.({
          type: 'projectile_explode',
          position: impactPos,
          radius: expRadius,
          spellId: 'lily_r',
          team: proj.team,
        });
      } else {
        // Lily Q (or generic linear single-target skillshot)
        const minDmg = p.metadata?.minDamage ?? p.damage;
        const maxScale = p.metadata?.maxDistanceScale ?? 1;
        const maxScaleDistMoba = metersToMoba(p.metadata?.maxScaleDistanceMeters ?? 1);
        const traveledMoba = metersToMoba(p.distanceTraveled ?? 0);
        const scaledRaw = calculateDistanceScaledDamage(minDmg, traveledMoba, maxScaleDistMoba, maxScale);
        const res = applyDamage(
          primary,
          {
            rawAmount: scaledRaw,
            type: p.damageType ?? 'physical',
            sourceEntityId: p.sourceId,
            isSingleTarget: true,
            spellKey: p.spellId,
          },
          world,
          source
        );
        if (source && res.finalDamage > 0) {
          itemHooks.onSpellHit?.(source, primary, res.finalDamage, world, true);
          itemHooks.onDamageReceivedPost?.(primary, source, p.damageType ?? 'physical', false, res.finalDamage, world);
        }
        if (res.isDead || isEntityDead(primary)) {
          onEntityDeath(primary, source);
        }
        const maxDistMeters = p.metadata?.maxScaleDistanceMeters ?? 1;
        onVisualEvent?.({
          type: 'projectile_explode',
          position: impactPos,
          radius: 1.5,
          spellId: p.spellId ?? 'lily_q',
          team: proj.team,
          powerScale: Math.min(1, (p.distanceTraveled ?? 0) / Math.max(0.1, maxDistMeters)),
        });
      }

      if (!p.hasBeenSnapshotted) {
        const startX = p.startX ?? prev.x;
        const startZ = p.startZ ?? prev.z;
        onVisualEvent?.({
          type: 'projectile_flight',
          id: proj.id,
          startPos: { x: startX, yVisual: proj.position.yVisual, z: startZ },
          endPos: { x: impactPos.x, yVisual: proj.position.yVisual, z: impactPos.z },
          speed: p.speed,
          spellId: p.spellId,
          sourceEntityId: p.sourceId,
          sourceChampionId: source?.champion?.championId,
          team: proj.team,
        });
      }

      world.remove(proj);
      continue;
    }

    const outOfBounds =
      next.x < map.bounds.min.x - 2 ||
      next.x > map.bounds.max.x + 2 ||
      next.z < map.bounds.min.z - 2 ||
      next.z > map.bounds.max.z + 2;
    if (outOfBounds || (Number.isFinite(maxDist) && (p.distanceTraveled ?? 0) >= maxDist - 1e-4)) {
      world.remove(proj);
    }
  }
}
