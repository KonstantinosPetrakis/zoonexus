import { ITEM_MECHANICS_BY_ID } from '@zoonexus/content';
import {
  applyHealing,
  BROKEN_STOPWATCH_ITEM_ID,
  canEntityMove,
  clampToRange,
  computeElevation,
  distance2D,
  GameEntity,
  GameWorld,
  grantItemShield,
  isEntityDead,
  ItemActiveSpec,
  MapDefinition,
  mobaToMeters,
  moveEntityTo,
  resolveEffectiveMechanics,
  resolveTeleportDestination,
  Vector2D,
} from '@zoonexus/shared';
import {
  addOrRefreshBuff,
  applyItemSlowCC,
  dealItemDamage,
  ItemPassiveCallbacks,
  ItemPassiveEngine,
} from './passive_engine';
import { ShopManager } from './shop_manager';

interface PendingDelayedItemEffect {
  type: 'redemption' | 'face_of_mountain_nova';
  remainingSec: number;
  casterId: number;
  targetEntityId?: number;
  team: 'blue' | 'red';
  position: Vector2D;
  yVisual?: number;
  radiusMeters: number;
}

export class ItemActiveEngine {
  private readonly pendingEffects: PendingDelayedItemEffect[] = [];

  public reset(): void {
    this.pendingEffects.length = 0;
  }

  public step(
    world: GameWorld,
    simDt: number,
    currentSimSec: number,
    callbacks: ItemPassiveCallbacks,
    passiveEngine?: ItemPassiveEngine,
    entityById?: ReadonlyMap<number, GameEntity>
  ): void {
    const resolveEntity = (id: number): GameEntity | undefined =>
      entityById ? entityById.get(id) : world.entities.find((e: GameEntity) => e.id === id);

    for (let i = this.pendingEffects.length - 1; i >= 0; i -= 1) {
      const effect = this.pendingEffects[i]!;
      effect.remainingSec -= simDt;
      if (effect.remainingSec > 0) continue;
      this.pendingEffects.splice(i, 1);

      const caster = resolveEntity(effect.casterId);
      if (!caster) continue;

      if (effect.type === 'redemption') {
        const level = caster.progression?.level ?? 1;
        const healAmt = Math.round(30 + ((370 - 30) * (level - 1)) / 17);
        const hspMult = 1 + (caster.stats?.healAndShieldPower ?? 0) * 3;
        for (const other of world.entities) {
          if (!other.position || !other.health || other.deathState?.isDead || other.objectiveState) continue;
          if (distance2D(effect.position, other.position) > effect.radiusMeters) continue;
          if (other.team === effect.team && other.champion) {
            applyHealing(other, healAmt * hspMult, { healer: caster });
            passiveEngine?.onHealOrShieldAlly(caster, other);
          } else if (other.team !== effect.team && other.champion) {
            dealItemDamage(caster, other, other.health.max * 0.1, 'true', world, currentSimSec, callbacks);
          }
        }
        callbacks.onVisualEvent?.({
          type: 'item_active_vfx',
          casterId: caster.id,
          behaviorId: 'active_redemption_detonate',
          position: { x: effect.position.x, yVisual: effect.yVisual ?? 0, z: effect.position.z },
          radius: effect.radiusMeters,
          team: effect.team,
        });
      } else if (effect.type === 'face_of_mountain_nova') {
        const carrier = effect.targetEntityId
          ? resolveEntity(effect.targetEntityId)
          : undefined;
        const epicenter = carrier?.position ?? effect.position;
        for (const other of world.entities) {
          if (other.team === effect.team || other.deathState?.isDead || !other.position || other.objectiveState) {
            continue;
          }
          if (distance2D(epicenter, other.position) <= effect.radiusMeters) {
            applyItemSlowCC(other, 0.4, 2.0, caster.id);
          }
        }
      }
    }
  }

  public useItemSlot(params: {
    entity: GameEntity;
    slotIndex: number;
    world: GameWorld;
    map: MapDefinition;
    currentSimSec: number;
    shopManager: ShopManager;
    callbacks: ItemPassiveCallbacks;
    passiveEngine?: ItemPassiveEngine;
    targetPos?: Vector2D;
    targetEntityId?: number;
    nextEntityId?: () => number;
  }): boolean {
    const {
      entity,
      slotIndex,
      world,
      map,
      currentSimSec,
      shopManager,
      callbacks,
      passiveEngine,
      targetPos,
      targetEntityId,
      nextEntityId,
    } = params;

    const inv = entity.itemInventory;
    if (!inv || slotIndex < 0 || slotIndex >= inv.slots.length) return false;
    const slot = inv.slots[slotIndex];
    if (!slot || slot.cooldownRemaining > 0) return false;

    const spec = resolveEffectiveMechanics(slot.itemId, ITEM_MECHANICS_BY_ID);
    const active = spec?.active;
    if (!active) return false;

    // Dead guard
    if (isEntityDead(entity) && !active.usableWhileDead) return false;
    // Stasis guard
    if (entity.stasisUntilSimSec !== undefined && currentSimSec < entity.stasisUntilSimSec) {
      return false;
    }
    // Hard CC guard (except Quicksilver / Mercurial Scimitar)
    if (
      entity.crowdControl &&
      (entity.crowdControl.type === 'charm' || entity.crowdControl.type === 'stun') &&
      !active.usableDuringCrowdControl
    ) {
      return false;
    }

    // Charges check (Refillable / Corrupting)
    if (spec.maxCharges !== undefined && (slot.charges ?? 0) <= 0) {
      return false;
    }

    const level = entity.progression?.level ?? 1;
    const ap = entity.stats?.abilityPower ?? 0;
    const ad = entity.stats?.attackDamage ?? 50;
    const team: 'blue' | 'red' = entity.team === 'red' ? 'red' : 'blue';
    const executed = this.executeActiveBehavior({
      entity,
      slotIndex,
      active,
      world,
      map,
      currentSimSec,
      level,
      ap,
      ad,
      team,
      callbacks,
      passiveEngine,
      targetPos,
      targetEntityId,
      nextEntityId,
    });

    if (!executed) return false;

    // Apply cooldown across matching item & shared cooldownGroupId (stasis / hextech / crescent / quicksilver)
    this.startSlotCooldown(inv.slots, slotIndex, active);

    // Consume stackable consumable or charge
    if (active.consumedOnUse) {
      if (slot.quantity > 1) {
        slot.quantity -= 1;
      } else {
        inv.slots[slotIndex] = null;
      }
    } else if (spec.maxCharges !== undefined) {
      slot.charges = Math.max(0, (slot.charges ?? 0) - 1);
    } else if (active.singleUseStopwatch) {
      slot.itemId = BROKEN_STOPWATCH_ITEM_ID;
      slot.cooldownRemaining = 0;
      slot.maxCooldown = 0;
    }

    shopManager.recalculateStats(entity, world, currentSimSec);

    const skipGenericVfx =
      active.behaviorId === 'active_redemption' ||
      active.behaviorId === 'active_crescent_titanic' ||
      active.behaviorId === 'active_righteous_glory' ||
      active.behaviorId === 'active_hextech_glp' ||
      active.behaviorId === 'active_hextech_protobelt' ||
      active.behaviorId === 'active_twin_shadows' ||
      active.behaviorId === 'active_frost_queens_claim';
    if (entity.position && !skipGenericVfx) {
      callbacks.onVisualEvent?.({
        type: 'item_active_vfx',
        casterId: entity.id,
        behaviorId: active.behaviorId,
        isActive: true,
        position: {
          x: entity.position.x,
          yVisual: entity.position.yVisual ?? 0,
          z: entity.position.z,
        },
        targetPosition: targetPos ? { x: targetPos.x, yVisual: 0, z: targetPos.z } : undefined,
        radius: active.radiusMobaUnits ? mobaToMeters(active.radiusMobaUnits) : undefined,
        team: entity.team,
      });
    }

    return true;
  }

  private startSlotCooldown(
    slots: (NonNullable<GameEntity['itemInventory']>['slots'][number])[],
    usedIndex: number,
    active: ItemActiveSpec
  ): void {
    const cd = active.cooldownSeconds;
    const usedSlot = slots[usedIndex];
    if (usedSlot && cd > 0) {
      usedSlot.cooldownRemaining = cd;
      usedSlot.maxCooldown = cd;
    }
    if (active.cooldownGroupId && cd > 0) {
      for (const s of slots) {
        if (!s) continue;
        const otherActive = resolveEffectiveMechanics(s.itemId, ITEM_MECHANICS_BY_ID)?.active;
        if (otherActive?.cooldownGroupId === active.cooldownGroupId) {
          s.cooldownRemaining = Math.max(s.cooldownRemaining, cd);
          s.maxCooldown = Math.max(s.maxCooldown, cd);
        }
      }
    }
  }

  private resolveTargetChampion(
    entity: GameEntity,
    world: GameWorld,
    rangeMoba: number,
    wantAlly: boolean,
    allowSelf: boolean,
    targetEntityId?: number
  ): GameEntity | undefined {
    const rangeMeters = mobaToMeters(rangeMoba);
    let target =
      targetEntityId !== undefined
        ? world.entities.find((e: GameEntity) => e.id === targetEntityId)
        : undefined;
    if (!target && allowSelf && !wantAlly) return undefined;
    if (!target && allowSelf && wantAlly) target = entity;
    if (!target || !target.champion || !target.position || target.deathState?.isDead) return undefined;
    if (wantAlly && target.team !== entity.team) return undefined;
    if (!wantAlly && target.team === entity.team) return undefined;
    if (!allowSelf && target.id === entity.id) return undefined;
    if (entity.position && distance2D(entity.position, target.position) > rangeMeters) return undefined;
    return target;
  }

  private executeActiveBehavior(ctx: {
    entity: GameEntity;
    slotIndex: number;
    active: ItemActiveSpec;
    world: GameWorld;
    map: MapDefinition;
    currentSimSec: number;
    level: number;
    ap: number;
    ad: number;
    team: 'blue' | 'red';
    callbacks: ItemPassiveCallbacks;
    passiveEngine?: ItemPassiveEngine;
    targetPos?: Vector2D;
    targetEntityId?: number;
    nextEntityId?: () => number;
  }): boolean {
    const { entity, active, world, map, currentSimSec, level, ap, ad, team, callbacks, passiveEngine, targetPos, targetEntityId, nextEntityId } = ctx;
    const inv = entity.itemInventory!;

    switch (active.behaviorId) {
      case 'consume_health_potion':
        addOrRefreshBuff(entity, { id: 'item_pot_health', duration: 15.0 });
        return true;

      case 'consume_refillable_potion':
        addOrRefreshBuff(entity, { id: 'item_pot_refillable', duration: 12.0 });
        return true;

      case 'consume_corrupting_potion':
        addOrRefreshBuff(entity, { id: 'item_pot_corrupting', duration: 12.0 });
        return true;

      case 'consume_elixir_iron':
      case 'consume_elixir_sorcery':
      case 'consume_elixir_wrath': {
        const slot = inv.slots[ctx.slotIndex];
        if (!slot) return false;
        inv.activeElixir = { itemId: slot.itemId, durationSec: 180, expiresAtSimSec: currentSimSec + 180 };
        return true;
      }

      case 'stasis_stopwatch':
      case 'stasis_wooglet':
        entity.stasisUntilSimSec = currentSimSec + 2.5;
        if (entity.pathNav) entity.pathNav.waypoints = [];
        return true;

      case 'mana_shield_seraphs': {
        if (!entity.mana) return false;
        const drain = entity.mana.current * 0.15;
        entity.mana.current = Math.max(0, entity.mana.current - drain);
        grantItemShield(entity, 'generic', 150 + drain, 2.0, entity);
        return true;
      }

      case 'active_quicksilver':
      case 'active_scimitar':
        entity.crowdControl = undefined;
        entity.activeDebuffs = (entity.activeDebuffs ?? []).filter(
          (d) => d.id !== 'ignite' && d.id !== 'exhaust' && d.id !== 'grievous_wounds' && d.id !== 'challenging_smite_mark'
        );
        if (active.behaviorId === 'active_scimitar') {
          addOrRefreshBuff(entity, { id: 'item_scimitar_ms', duration: 1.0, value: 0.5 });
        }
        return true;

      case 'active_mikaels': {
        const ally = this.resolveTargetChampion(entity, world, active.rangeMobaUnits ?? 600, true, true, targetEntityId);
        if (!ally) return false;
        ally.crowdControl = undefined;
        addOrRefreshBuff(ally, { id: 'item_mikaels_ms', duration: 2.0, value: 0.4 });
        passiveEngine?.onHealOrShieldAlly(entity, ally);
        return true;
      }

      case 'active_youmuus':
        addOrRefreshBuff(entity, { id: 'item_youmuus_ms', duration: 6.0, value: 0.2 });
        entity.isGhosted = true;
        return true;

      case 'active_randuins': {
        if (!entity.position) return false;
        const radius = mobaToMeters(active.radiusMobaUnits ?? 500);
        for (const other of world.entities) {
          if (other.team !== entity.team && !other.deathState?.isDead && other.position && !other.objectiveState) {
            if (distance2D(entity.position, other.position) <= radius) {
              applyItemSlowCC(other, 0.55, 2.0, entity.id);
            }
          }
        }
        return true;
      }

      case 'active_cutlass': {
        const enemy = this.resolveTargetChampion(entity, world, active.rangeMobaUnits ?? 550, false, false, targetEntityId);
        if (!enemy) return false;
        dealItemDamage(entity, enemy, 100, 'magic', world, currentSimSec, callbacks);
        applyItemSlowCC(enemy, 0.25, 2.0, entity.id);
        return true;
      }

      case 'active_botrk': {
        const enemy = this.resolveTargetChampion(entity, world, active.rangeMobaUnits ?? 550, false, false, targetEntityId);
        if (!enemy) return false;
        dealItemDamage(entity, enemy, 100, 'magic', world, currentSimSec, callbacks);
        applyItemSlowCC(enemy, 0.25, 3.0, entity.id);
        addOrRefreshBuff(entity, { id: 'item_botrk_ms', duration: 3.0, value: 0.25 });
        return true;
      }

      case 'active_hextech_gunblade': {
        const enemy = this.resolveTargetChampion(entity, world, active.rangeMobaUnits ?? 700, false, false, targetEntityId);
        if (!enemy) return false;
        const baseDmg = Math.round(175 + ((253 - 175) * (level - 1)) / 17);
        dealItemDamage(entity, enemy, baseDmg + 0.3 * ap, 'magic', world, currentSimSec, callbacks);
        applyItemSlowCC(enemy, 0.4, 2.0, entity.id);
        return true;
      }

      case 'active_hextech_glp': {
        if (!entity.position || !targetPos) return false;
        const dir = normalizeOrForward(entity.position, targetPos);
        const coneRange = mobaToMeters(active.rangeMobaUnits ?? 800);
        const dmg = Math.round(100 + ((200 - 100) * (level - 1)) / 17) + 0.2 * ap;
        for (const other of world.entities) {
          if (other.team === entity.team || other.deathState?.isDead || !other.position || other.objectiveState) continue;
          const dx = other.position.x - entity.position.x;
          const dz = other.position.z - entity.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist > coneRange || dist === 0) continue;
          const dot = (dx / dist) * dir.x + (dz / dist) * dir.z;
          if (dot >= 0.6) {
            dealItemDamage(entity, other, dmg, 'magic', world, currentSimSec, callbacks, { isSingleTarget: false });
            applyItemSlowCC(other, 0.65, 2.0, entity.id, true);
          }
        }
        const yVis = entity.position.yVisual ?? 0;
        const glpTargets = [-0.44, -0.22, 0, 0.22, 0.44].map((ang) => {
          const c = Math.cos(ang);
          const s = Math.sin(ang);
          return {
            x: entity.position!.x + (dir.x * c - dir.z * s) * coneRange,
            yVisual: yVis,
            z: entity.position!.z + (dir.x * s + dir.z * c) * coneRange,
          };
        });
        callbacks.onVisualEvent?.({
          type: 'item_projectile_volley',
          origin: { x: entity.position.x, yVisual: yVis, z: entity.position.z },
          targets: glpTargets,
          style: 'ice_bolt',
        });
        return true;
      }

      case 'active_hextech_protobelt': {
        if (!canEntityMove(entity) || !entity.position || !targetPos) return false;
        const dir = normalizeOrForward(entity.position, targetPos);
        const dest = resolveTeleportDestination(entity.position, targetPos, mobaToMeters(300), map);
        moveEntityTo(entity, dest, map);
        const dmg = Math.round(75 + ((150 - 75) * (level - 1)) / 17) + 0.25 * ap;
        const arcRange = mobaToMeters(550);
        for (const other of world.entities) {
          if (other.team === entity.team || other.deathState?.isDead || !other.position || other.objectiveState) continue;
          if (distance2D(dest, other.position) <= arcRange) {
            dealItemDamage(entity, other, dmg, 'magic', world, currentSimSec, callbacks, { isSingleTarget: false });
          }
        }
        const fireTargets = [-0.54, -0.36, -0.18, 0, 0.18, 0.36, 0.54].map((ang) => {
          const c = Math.cos(ang);
          const s = Math.sin(ang);
          return {
            x: dest.x + (dir.x * c - dir.z * s) * arcRange,
            yVisual: entity.position!.yVisual ?? 0,
            z: dest.z + (dir.x * s + dir.z * c) * arcRange,
          };
        });
        callbacks.onVisualEvent?.({
          type: 'item_projectile_volley',
          origin: { x: dest.x, yVisual: entity.position.yVisual ?? 0, z: dest.z },
          targets: fireTargets,
          style: 'fire_bolt',
        });
        return true;
      }

      case 'active_crescent_tiamat': {
        if (!entity.position) return false;
        const radius = mobaToMeters(active.radiusMobaUnits ?? 400);
        for (const other of world.entities) {
          if (other.team === entity.team || other.deathState?.isDead || !other.position || other.objectiveState) continue;
          if (distance2D(entity.position, other.position) <= radius) {
            dealItemDamage(entity, other, ad, 'physical', world, currentSimSec, callbacks, { isSingleTarget: false });
          }
        }
        return true;
      }

      case 'active_crescent_titanic': {
        if (!entity.position) return false;
        addOrRefreshBuff(entity, { id: 'item_titanic_crescent', duration: 6.0 });
        if (entity.autoAttack) {
          entity.autoAttack.cooldownRemaining = 0;
        }
        return true;
      }

      case 'active_edge_of_night':
        entity.spellShield = { sourceItemId: '3814', expiresAtSimSec: currentSimSec + 7 };
        return true;

      case 'active_zekes_conduit': {
        const ally = this.resolveTargetChampion(entity, world, active.rangeMobaUnits ?? 1200, true, false, targetEntityId);
        if (!ally) return false;
        inv.partnerEntityId = ally.id;
        return true;
      }

      case 'active_knights_vow_partner': {
        const ally = this.resolveTargetChampion(entity, world, active.rangeMobaUnits ?? 1200, true, false, targetEntityId);
        if (!ally || !ally.itemInventory) return false;
        inv.knightVowTargetId = ally.id;
        ally.itemInventory.knightVowSourceId = entity.id;
        return true;
      }

      case 'active_locket_shield': {
        if (!entity.position) return false;
        const radius = mobaToMeters(active.radiusMobaUnits ?? 600);
        const bonusHp = Math.max(0, (entity.health?.max ?? 1000) - 800);
        const amount = 30 + 15 * level + 0.2 * bonusHp;
        for (const other of world.entities) {
          if (other.team === entity.team && other.champion && !other.deathState?.isDead && other.position) {
            if (distance2D(entity.position, other.position) <= radius) {
              grantItemShield(other, 'generic', amount, 2.5, entity);
              passiveEngine?.onHealOrShieldAlly(entity, other);
            }
          }
        }
        return true;
      }

      case 'active_redemption': {
        if (!targetPos) return false;
        const center = entity.position
          ? clampToRange(entity.position, targetPos, mobaToMeters(active.rangeMobaUnits ?? 5500))
          : targetPos;
        const radiusMeters = mobaToMeters(active.radiusMobaUnits ?? 550);
        const yVisual = computeElevation(center.x, center.z, map);
        this.pendingEffects.push({
          type: 'redemption',
          remainingSec: 2.5,
          casterId: entity.id,
          team,
          position: center,
          yVisual,
          radiusMeters,
        });
        callbacks.onVisualEvent?.({
          type: 'item_active_vfx',
          casterId: entity.id,
          behaviorId: 'active_redemption_start',
          position: { x: center.x, yVisual, z: center.z },
          radius: radiusMeters,
          duration: 2.5,
          team,
        });
        return true;
      }

      case 'active_gargoyle_metallicize': {
        let nearbyEnemies = 0;
        if (entity.position) {
          const checkRange = mobaToMeters(850);
          for (const other of world.entities) {
            if (other.champion && other.team !== entity.team && !other.deathState?.isDead && other.position) {
              if (distance2D(entity.position, other.position) <= checkRange) nearbyEnemies += 1;
            }
          }
        }
        const mult = nearbyEnemies >= 3 ? 2.0 : 1.4;
        addOrRefreshBuff(entity, { id: 'item_gargoyle_metallicize', duration: 4.0, value: mult });
        return true;
      }

      case 'active_righteous_glory': {
        addOrRefreshBuff(entity, { id: 'item_righteous_glory_chase', duration: 4.0, value: currentSimSec });
        if (entity.position) {
          callbacks.onVisualEvent?.({
            type: 'item_active_vfx',
            casterId: entity.id,
            behaviorId: 'active_righteous_glory_start',
            position: { x: entity.position.x, yVisual: entity.position.yVisual ?? 0, z: entity.position.z },
            radius: 1.6,
            team,
          });
        }
        return true;
      }

      case 'active_twin_shadows':
      case 'active_frost_queens_claim': {
        if (!entity.position) return false;
        const enemies = world.entities
          .filter((e: GameEntity) => e.champion && e.team !== entity.team && !e.deathState?.isDead && e.position)
          .sort((a: GameEntity, b: GameEntity) => distance2D(entity.position!, a.position!) - distance2D(entity.position!, b.position!))
          .slice(0, 2);
        const viewerTeam: 'blue' | 'red' = team;
        for (const enemy of enemies) {
          if (nextEntityId) {
            world.add({
              id: nextEntityId(),
              position: {
                x: entity.position.x,
                z: entity.position.z,
                yVisual: (entity.position.yVisual ?? 0) + 1.0,
              },
              velocity: { vx: 0, vz: 0 },
              team: entity.team,
              projectile: {
                sourceId: entity.id,
                targetId: enemy.id,
                speed: 12,
                damage: 0,
                damageType: 'magic',
                spellId: 'item_spooky_ghost',
                isAutoAttack: false,
                isSingleTarget: true,
                startX: entity.position.x,
                startZ: entity.position.z,
              },
            });
          } else {
            applyItemSlowCC(enemy, 0.4, 3.0, entity.id);
            enemy.revealState = enemy.revealState ?? { blueUntilSimSec: 0, redUntilSimSec: 0 };
            if (viewerTeam === 'blue') {
              enemy.revealState.blueUntilSimSec = Math.max(enemy.revealState.blueUntilSimSec, currentSimSec + 4);
            } else {
              enemy.revealState.redUntilSimSec = Math.max(enemy.revealState.redUntilSimSec, currentSimSec + 4);
            }
          }
        }
        return enemies.length > 0;
      }

      case 'active_spellbinder': {
        const slot = inv.slots[ctx.slotIndex];
        const stacks = Math.min(100, slot?.stacks ?? 0);
        if (slot) slot.stacks = 0;
        const frac = stacks / 100;
        addOrRefreshBuff(entity, { id: 'item_spellbinder_ap', duration: 4.0, value: 80 * frac });
        addOrRefreshBuff(entity, { id: 'item_spellbinder_ms', duration: 4.0, value: 0.5 * frac });
        return true;
      }

      case 'active_talisman_ascension': {
        if (!entity.position) return false;
        const radius = mobaToMeters(active.radiusMobaUnits ?? 700);
        for (const other of world.entities) {
          if (other.team === entity.team && other.champion && !other.deathState?.isDead && other.position) {
            if (distance2D(entity.position, other.position) <= radius) {
              addOrRefreshBuff(other, { id: 'item_talisman_ms', duration: 3.0, value: 0.4 });
            }
          }
        }
        return true;
      }

      case 'active_face_of_mountain': {
        const ally = this.resolveTargetChampion(entity, world, active.rangeMobaUnits ?? 850, true, true, targetEntityId);
        if (!ally || !ally.position) return false;
        const shieldAmt = (entity.health?.max ?? 1000) * 0.1;
        grantItemShield(ally, 'generic', shieldAmt, 4.0, entity);
        passiveEngine?.onHealOrShieldAlly(entity, ally);
        this.pendingEffects.push({
          type: 'face_of_mountain_nova',
          remainingSec: 4.0,
          casterId: entity.id,
          targetEntityId: ally.id,
          team,
          position: { x: ally.position.x, z: ally.position.z },
          radiusMeters: mobaToMeters(400),
        });
        return true;
      }
    }
  }
}

function normalizeOrForward(from: Vector2D, to: Vector2D): Vector2D {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dz);
  if (len <= 0.001) return { x: 1, z: 0 };
  return { x: dx / len, z: dz / len };
}
