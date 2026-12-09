import { ITEM_MECHANICS_BY_ID } from '@zoonexus/content';
import {
  EntityShieldComponent,
  GameEntity,
  GameWorld,
  hasItemPassive,
  ITEM_ID,
  MapDefinition,
  PERMANENT_SHIELD_EXPIRY,
} from '@zoonexus/shared';

function stepItemShieldSlot(
  shield: EntityShieldComponent | undefined,
  simDt: number
): EntityShieldComponent | undefined {
  if (!shield || shield.remainingDuration === undefined) return undefined;
  shield.remainingDuration -= simDt;
  if (shield.remainingDuration <= 0 || shield.current <= 0) return undefined;
  return shield;
}
import { VisionManager } from '../vision/vision_manager';
import { ShopManager } from './shop_manager';
import {
  addOrRefreshBuff,
  addOrRefreshDebuff,
  applyItemSlowCC,
  dealItemDamage,
  findOwnedSlotByBehavior,
  getOwnedBehaviorSet,
  hasOwnedItemId,
  ItemPassiveCallbacks,
} from './passives/shared_helpers';
import {
  chargeMovementPassives,
  stepCombatAuras,
  stepHealthAndManaRegenPassives,
  stepPeriodicBurnDebuffs,
  stepRighteousGlory,
  stepSupportAndGoldIncome,
  stepTearAndRoaTimers,
} from './passives/tick_passives';
import { executeOnAttackExecuted, executeOnAutoAttackHit } from './passives/combat_passives';
import {
  executeOnDamageReceivedPost,
  executeOnHealOrShieldAlly,
  executeOnSpellCast,
  executeOnSpellHit,
  executeOnUnitKilled,
  triggerRelicSpoilsShare,
} from './passives/spell_and_defense_passives';

export {
  addOrRefreshBuff,
  addOrRefreshDebuff,
  applyItemSlowCC,
  dealItemDamage,
  findOwnedSlotByBehavior,
  getOwnedBehaviorSet,
  hasOwnedItemId,
  type ItemPassiveCallbacks,
};

export class ItemPassiveEngine {
  private readonly prevPositionByEntity = new Map<number, { x: number; z: number }>();
  private readonly guinsooHitCountByEntity = new Map<number, number>();
  private readonly spoilsConsumedMinions = new WeakSet<GameEntity>();
  private readonly projectilesWithRunaansSpawned = new WeakSet<GameEntity>();

  public reset(): void {
    this.prevPositionByEntity.clear();
    this.guinsooHitCountByEntity.clear();
  }

  public step(
    world: GameWorld,
    simDt: number,
    currentSimSec: number,
    map: MapDefinition,
    shopManager: ShopManager,
    visionManager: VisionManager | null,
    callbacks: ItemPassiveCallbacks,
    entityById?: ReadonlyMap<number, GameEntity>
  ): void {
    const teamVisCache: Partial<Record<'blue' | 'red', ReturnType<VisionManager['computeTeamVisibility']>>> = {};

    const entities: readonly GameEntity[] = world.entities;
    for (const entity of entities) {
      if (!entity.champion || !entity.itemInventory) continue;
      const inv = entity.itemInventory;

      for (const slot of inv.slots) {
        if (slot && slot.cooldownRemaining > 0) {
          slot.cooldownRemaining = Math.max(0, slot.cooldownRemaining - simDt);
        }
      }
      if (inv.passiveCooldowns) {
        for (const [key, cd] of Object.entries(inv.passiveCooldowns)) {
          if (cd > 0) {
            inv.passiveCooldowns[key] = Math.max(0, cd - simDt);
          }
        }
      }

      if (entity.stasisUntilSimSec !== undefined && currentSimSec >= entity.stasisUntilSimSec) {
        entity.stasisUntilSimSec = undefined;
      }
      if (entity.spellShield && currentSimSec >= entity.spellShield.expiresAtSimSec) {
        entity.spellShield = undefined;
      }
      if (inv.activeElixir && currentSimSec >= inv.activeElixir.expiresAtSimSec) {
        inv.activeElixir = null;
      }

      const behaviors = getOwnedBehaviorSet(entity);

      if (
        behaviors.has('banshees_spell_shield') &&
        !entity.spellShield &&
        (inv.passiveCooldowns?.['banshees_spell_shield'] ?? 0) <= 0
      ) {
        entity.spellShield = { sourceItemId: ITEM_ID.BANSHEES_VEIL, expiresAtSimSec: PERMANENT_SHIELD_EXPIRY };
      }

      if (entity.itemShield) {
        entity.itemShield.generic = stepItemShieldSlot(entity.itemShield.generic, simDt);
        entity.itemShield.magic = stepItemShieldSlot(entity.itemShield.magic, simDt);
      }

      const eligibleToTransact = shopManager.isEligibleToTransact(entity, map);
      if (eligibleToTransact && !entity.deathState?.isDead) {
        shopManager.rechargeFountainItems(entity);
      } else if (!entity.deathState?.isDead) {
        shopManager.clearUndoHistory(entity);
      }

      if (!entity.deathState?.isDead) {
        stepSupportAndGoldIncome(entity, behaviors, simDt, callbacks);
        stepHealthAndManaRegenPassives(entity, behaviors, world, simDt, currentSimSec, callbacks);
      }

      if (!entity.deathState?.isDead && entity.position) {
        const prev = this.prevPositionByEntity.get(entity.id);
        let movedVec: { dx: number; dz: number } | null = null;
        if (prev) {
          const dx = entity.position.x - prev.x;
          const dz = entity.position.z - prev.z;
          const moved = Math.hypot(dx, dz);
          if (moved > 0 && moved < 20) {
            chargeMovementPassives(inv.slots, moved);
            movedVec = { dx: dx / moved, dz: dz / moved };
          }
        }
        stepRighteousGlory(entity, world, currentSimSec, movedVec, callbacks);
        this.prevPositionByEntity.set(entity.id, { x: entity.position.x, z: entity.position.z });
      } else {
        this.prevPositionByEntity.delete(entity.id);
      }

      entity.isGhosted = Boolean(
        entity.buffs?.some(
          (b) =>
            (b.id === 'ghost' || b.id === 'item_youmuus_ms' || b.id === 'item_spectral_waltz_ms') &&
            (b.remainingDuration === undefined || b.remainingDuration > 0)
        )
      );

      stepTearAndRoaTimers(entity, simDt);

      if (!entity.deathState?.isDead && entity.position) {
        stepCombatAuras(entity, behaviors, world, simDt, currentSimSec, visionManager, teamVisCache, callbacks);
      }

      if (behaviors.has('haunting_madness')) {
        const inCombat = currentSimSec - inv.lastCombatTimeSimSec < 3;
        if (inCombat) {
          if (inv.hauntingMadnessLastCombatSimSec === undefined) {
            inv.hauntingMadnessLastCombatSimSec = currentSimSec;
            inv.hauntingMadnessStacks = Math.min(5, (inv.hauntingMadnessStacks ?? 0) + 1);
          } else if (currentSimSec - inv.hauntingMadnessLastCombatSimSec >= 1.0) {
            inv.hauntingMadnessStacks = Math.min(5, (inv.hauntingMadnessStacks ?? 0) + 1);
            inv.hauntingMadnessLastCombatSimSec = currentSimSec;
          }
        } else {
          inv.hauntingMadnessStacks = 0;
          inv.hauntingMadnessLastCombatSimSec = undefined;
        }
      } else {
        inv.hauntingMadnessStacks = 0;
        inv.hauntingMadnessLastCombatSimSec = undefined;
      }

      shopManager.recalculateStats(entity, world, currentSimSec);
    }

    stepPeriodicBurnDebuffs(world, simDt, currentSimSec, callbacks, entityById);
  }

  public onAttackExecuted(
    attacker: GameEntity,
    target: GameEntity,
    projectile: GameEntity | null | undefined,
    world: GameWorld,
    currentSimSec: number,
    nextEntityId: () => number,
    shopManager: ShopManager,
    _callbacks: ItemPassiveCallbacks
  ): void {
    executeOnAttackExecuted({
      attacker,
      target,
      projectile,
      world,
      currentSimSec,
      nextEntityId,
      shopManager,
      projectilesWithRunaansSpawned: this.projectilesWithRunaansSpawned,
    });
  }

  public onAutoAttackHit(
    attacker: GameEntity,
    target: GameEntity,
    world: GameWorld,
    currentSimSec: number,
    callbacks: ItemPassiveCallbacks,
    options?: { skipRunaans?: boolean; projectile?: GameEntity }
  ): void {
    executeOnAutoAttackHit({
      attacker,
      target,
      world,
      currentSimSec,
      callbacks,
      guinsooHitCountByEntity: this.guinsooHitCountByEntity,
      projectilesWithRunaansSpawned: this.projectilesWithRunaansSpawned,
      triggerSpoilsShare: (att, tgt) => {
        const spoilsSlot = findOwnedSlotByBehavior(att, 'support_relic_spoils');
        if (spoilsSlot) {
          triggerRelicSpoilsShare(att, tgt, spoilsSlot, world, this.spoilsConsumedMinions, callbacks);
        }
      },
      options,
    });
  }

  public onSpellCast(
    caster: GameEntity,
    slot: 'Q' | 'W' | 'E' | 'R',
    manaSpent: number,
    world: GameWorld,
    currentSimSec: number
  ): void {
    executeOnSpellCast(caster, slot, manaSpent, world, currentSimSec);
  }

  public onSpellHit(
    attacker: GameEntity,
    target: GameEntity,
    rawDamage: number,
    world: GameWorld,
    currentSimSec: number,
    isSingleTarget: boolean,
    callbacks: ItemPassiveCallbacks
  ): void {
    executeOnSpellHit(attacker, target, rawDamage, world, currentSimSec, isSingleTarget, callbacks);
  }

  public onHealOrShieldAlly(healer: GameEntity, ally: GameEntity): void {
    executeOnHealOrShieldAlly(healer, ally);
  }

  public onDamageReceivedPost(
    target: GameEntity,
    source: GameEntity | undefined,
    damageType: 'magic' | 'physical' | 'true',
    isAutoAttack: boolean,
    finalDamage: number,
    world: GameWorld,
    currentSimSec: number,
    callbacks: ItemPassiveCallbacks
  ): void {
    executeOnDamageReceivedPost(target, source, damageType, isAutoAttack, finalDamage, world, currentSimSec, callbacks);
  }

  public onUnitKilled(
    killer: GameEntity,
    victim: GameEntity,
    assistIds: number[],
    world: GameWorld,
    currentSimSec: number,
    callbacks: ItemPassiveCallbacks
  ): void {
    executeOnUnitKilled(killer, victim, assistIds, world, currentSimSec, this.spoilsConsumedMinions, callbacks);
  }

  public onLevelUp(entity: GameEntity): void {
    if (!entity.itemInventory || !entity.mana) return;
    if (hasItemPassive(entity.itemInventory.slots, 'lost_chapter_levelup', ITEM_MECHANICS_BY_ID)) {
      entity.mana.current = Math.min(entity.mana.max, entity.mana.current + entity.mana.max * 0.2);
    }
  }
}
