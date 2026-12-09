import { ITEM_MECHANICS_BY_ID } from '@zoonexus/content';
import {
  applyHealing,
  distance2D,
  GameEntity,
  GameWorld,
  grantItemShield,
  InventorySlot,
  ITEM_ID,
  mobaToMeters,
  resolveEffectiveMechanics,
  scaleByLevel,
} from '@zoonexus/shared';
import {
  addOrRefreshBuff,
  addOrRefreshDebuff,
  applyItemSlowCC,
  dealItemDamage,
  executeChainLightning,
  findNearestAlliedChampion,
  findOwnedSlotByBehavior,
  getOwnedBehaviorSet,
  hasOwnedItemId,
  ItemPassiveCallbacks,
  triggerMuramanaShock,
  tryTriggerTribute,
} from './shared_helpers';

export function executeOnSpellCast(
  caster: GameEntity,
  slot: 'Q' | 'W' | 'E' | 'R',
  manaSpent: number,
  world: GameWorld,
  currentSimSec: number
): void {
  const inv = caster.itemInventory;
  if (!inv) return;
  inv.passiveCooldowns = inv.passiveCooldowns ?? {};

  const behaviors = getOwnedBehaviorSet(caster);

  for (const slotItem of inv.slots) {
    if (!slotItem) continue;
    const spec = resolveEffectiveMechanics(slotItem.itemId, ITEM_MECHANICS_BY_ID);
    if (spec?.passiveBehaviors?.includes('echo_proc')) {
      slotItem.stacks = Math.min(100, (slotItem.stacks ?? 0) + 10);
    }
  }

  if (!inv.spellbladeCooldownUntilSimSec || currentSimSec >= inv.spellbladeCooldownUntilSimSec) {
    if (
      behaviors.has('spellblade_sheen') ||
      behaviors.has('spellblade_iceborn') ||
      behaviors.has('spellblade_trinity') ||
      behaviors.has('spellblade_lich_bane')
    ) {
      inv.spellbladeReadyUntilSimSec = currentSimSec + 10;
    }
  }

  const tearSlot = inv.slots.find((s) => s && (s.itemId === '3070' || s.itemId === '3003' || s.itemId === '3004'));
  if (tearSlot && (inv.tearCharges ?? 3) > 0 && (tearSlot.stacks ?? 0) < 750) {
    inv.tearCharges = (inv.tearCharges ?? 3) - 1;
    const gain = tearSlot.itemId === '3070' ? 4 : 5;
    tearSlot.stacks = Math.min(750, (tearSlot.stacks ?? 0) + gain);
  }
  if (manaSpent > 0 && caster.mana) {
    const hasSeraph = hasOwnedItemId(caster, '3003') || hasOwnedItemId(caster, '3040');
    const hasManamune = hasOwnedItemId(caster, '3004') || hasOwnedItemId(caster, '3042');
    const hasTear = hasOwnedItemId(caster, '3070');
    const refundPct = hasSeraph ? 0.25 : hasManamune ? 0.15 : hasTear ? 0.1 : 0;
    if (refundPct > 0) {
      caster.mana.current = Math.min(caster.mana.max, caster.mana.current + manaSpent * refundPct);
    }
    if (behaviors.has('eternity') && caster.health && !caster.deathState?.isDead) {
      applyHealing(caster, Math.min(25, manaSpent * 0.2), { healer: caster });
    }
  }

  if (slot === 'R') {
    if (behaviors.has('shojin_awakened_dragon') && (inv.passiveCooldowns['shojin_awakened_dragon'] ?? 0) <= 0) {
      addOrRefreshBuff(caster, { id: 'item_shojin_primed', duration: 10.0 });
    }
    if (behaviors.has('zekes_passive') && inv.partnerEntityId) {
      addOrRefreshBuff(caster, { id: 'item_zekes_storm', duration: 10.0 });
    }
  }

  if (caster.position) {
    const range = mobaToMeters(1800);
    const entities: readonly GameEntity[] = world.entities;
    for (const other of entities) {
      if (!other.champion || !other.itemInventory || !other.position || other.deathState?.isDead) continue;
      if (distance2D(caster.position, other.position) <= range) {
        const sbSlot = other.itemInventory.slots.find((s) => s?.itemId === '3907');
        if (sbSlot) {
          sbSlot.stacks = Math.min(100, (sbSlot.stacks ?? 0) + 1);
        }
      }
    }
  }
}

export function executeOnSpellHit(
  attacker: GameEntity,
  target: GameEntity,
  rawDamage: number,
  world: GameWorld,
  currentSimSec: number,
  isSingleTarget: boolean,
  callbacks: ItemPassiveCallbacks
): void {
  if (!attacker.champion || !attacker.itemInventory || target.deathState?.isDead) return;
  const inv = attacker.itemInventory;
  inv.passiveCooldowns = inv.passiveCooldowns ?? {};
  const behaviors = getOwnedBehaviorSet(attacker);

  if (behaviors.has('echo_proc') && target.position) {
    const echoSlots = inv.slots.filter((s) => {
      if (!s) return false;
      const spec = resolveEffectiveMechanics(s.itemId, ITEM_MECHANICS_BY_ID);
      return Boolean(spec?.passiveBehaviors?.includes('echo_proc'));
    });
    const isEchoReady = echoSlots.some((s) => (s?.stacks ?? 0) >= 100);
    if (isEchoReady) {
      for (const s of echoSlots) {
        if (s) s.stacks = 0;
      }
      const echoDmg = 100 + 0.1 * (attacker.stats?.abilityPower ?? 0);
      dealItemDamage(attacker, target, echoDmg, 'magic', world, currentSimSec, callbacks, {
        isSingleTarget: false,
      });
      const bounceRadius = mobaToMeters(400);
      executeChainLightning({
        attacker,
        primaryTarget: target,
        damage: echoDmg,
        bounceRadiusMeters: bounceRadius,
        maxBounces: 3,
        color: 'purple',
        world,
        currentSimSec,
        callbacks,
      });
      callbacks.onVisualEvent?.({
        type: 'item_active_vfx',
        casterId: attacker.id,
        behaviorId: 'echo_proc',
        position: { x: target.position.x, yVisual: target.position.yVisual ?? 0, z: target.position.z },
        radius: bounceRadius,
        team: attacker.team,
      });
    }
  }

  if (behaviors.has('rylais_slow')) {
    applyItemSlowCC(target, 0.2, 1.0, attacker.id);
  }

  if (behaviors.has('liandrys_torment') && target.health && !target.objectiveState) {
    const isImpaired = Boolean(target.crowdControl);
    const tickPct = isImpaired ? 0.0125 : 0.0075;
    addOrRefreshDebuff(target, {
      id: 'liandrys_burn',
      duration: 3.0,
      value: Math.min(50, target.health.max * tickPct),
      sourceEntityId: attacker.id,
      tickTimer: 0.5,
    });
  }

  if (behaviors.has('grievous_magic') && target.champion) {
    addOrRefreshDebuff(target, { id: 'grievous_wounds', duration: 3.0, value: 0.4, sourceEntityId: attacker.id });
  }

  if (isSingleTarget && behaviors.has('muramana_shock')) {
    triggerMuramanaShock(attacker, target, world, currentSimSec, callbacks);
  }

  if (behaviors.has('athe_unholy_grail') && target.champion && rawDamage > 0) {
    const atheneSlot = inv.slots.find((s) => s?.itemId === ITEM_ID.ATHENES_UNHOLY_GRAIL);
    if (atheneSlot) {
      const cap = scaleByLevel(100, 250, attacker.progression?.level ?? 1);
      atheneSlot.stacks = Math.min(cap, (atheneSlot.stacks ?? 0) + Math.round(rawDamage * 0.35));
    }
  }

  if (
    behaviors.has('serrated_dirk_headhunter') &&
    attacker.buffs?.some((b) => b.id === 'item_headhunter_ready')
  ) {
    attacker.buffs = (attacker.buffs ?? []).filter((b) => b.id !== 'item_headhunter_ready');
    dealItemDamage(attacker, target, 40, 'physical', world, currentSimSec, callbacks);
  }

  tryTriggerTribute(attacker, target, world, currentSimSec, callbacks);
}

export function executeOnHealOrShieldAlly(healer: GameEntity, ally: GameEntity): void {
  if (!healer.itemInventory || !ally.health || ally.deathState?.isDead) return;
  const behaviors = getOwnedBehaviorSet(healer);
  const level = healer.progression?.level ?? 1;

  if (behaviors.has('ardent_censer')) {
    const asBonus = 0.1 + ((0.3 - 0.1) * (level - 1)) / 17;
    addOrRefreshBuff(ally, { id: 'item_ardent_censer', duration: 6.0, value: asBonus });
    if (ally.id !== healer.id) {
      addOrRefreshBuff(healer, { id: 'item_ardent_censer', duration: 6.0, value: asBonus });
    }
  }

  if (behaviors.has('athe_unholy_grail')) {
    const slot = healer.itemInventory.slots.find((s) => s?.itemId === '3174');
    if (slot && (slot.stacks ?? 0) > 0) {
      const missing = Math.max(0, ally.health.max - ally.health.current);
      const healAmt = Math.min(slot.stacks ?? 0, missing);
      if (healAmt > 0) {
        applyHealing(ally, healAmt, { healer, isAffectedByHealPower: true });
        slot.stacks = (slot.stacks ?? 0) - Math.round(healAmt);
      }
    }
  }
}

export function executeOnDamageReceivedPost(
  target: GameEntity,
  source: GameEntity | undefined,
  damageType: 'magic' | 'physical' | 'true',
  isAutoAttack: boolean,
  finalDamage: number,
  world: GameWorld,
  currentSimSec: number,
  callbacks: ItemPassiveCallbacks
): void {
  if (!target.champion || !target.itemInventory || target.deathState?.isDead) return;
  const inv = target.itemInventory;
  inv.passiveCooldowns = inv.passiveCooldowns ?? {};
  const behaviors = getOwnedBehaviorSet(target);

  if (source?.champion) {
    if (behaviors.has('dorans_shield_regen')) {
      addOrRefreshBuff(target, { id: 'item_dorans_shield_hot', duration: 8.0 });
    }
    if (behaviors.has('spectres_cowl_regen')) {
      addOrRefreshBuff(target, { id: 'item_spectres_cowl_hot', duration: 10.0 });
    }
  }

  if (source && !source.objectiveState && isAutoAttack) {
    if (behaviors.has('cold_steel')) {
      addOrRefreshDebuff(source, { id: 'cold_steel_as_slow', duration: 1.0, value: 0.15, sourceEntityId: target.id });
    }
    if (behaviors.has('thorns_thornmail') || behaviors.has('thorns_bramble')) {
      const bonusArmor = Math.max(0, (target.stats?.armor ?? 0) - 25);
      const baseThorns = behaviors.has('thorns_thornmail') ? 25 : 3;
      dealItemDamage(target, source, baseThorns + bonusArmor * 0.1, 'magic', world, currentSimSec, callbacks);
      if (source.champion) {
        addOrRefreshDebuff(source, { id: 'grievous_wounds', duration: 3.0, value: 0.4, sourceEntityId: target.id });
      }
      const thornsPos = source.position ?? target.position;
      if (thornsPos) {
        callbacks.onVisualEvent?.({
          type: 'item_active_vfx',
          casterId: target.id,
          behaviorId: 'thorns_reflect',
          position: { x: thornsPos.x, yVisual: thornsPos.yVisual ?? 0, z: thornsPos.z },
          radius: 1.1,
          team: target.team,
        });
      }
    }
  }

  if (target.health && target.health.current > 0 && target.health.current < target.health.max * 0.3) {
    if ((inv.passiveCooldowns['lifeline'] ?? 0) <= 0) {
      const level = target.progression?.level ?? 1;
      let triggeredLifeline = false;
      if (behaviors.has('lifeline_steraks')) {
        inv.passiveCooldowns['lifeline'] = 90;
        const bonusHp = Math.max(200, (target.health.max - 1500) * 0.75);
        grantItemShield(target, 'generic', bonusHp, 3.75, target);
        addOrRefreshBuff(target, { id: 'item_steraks_fury', duration: 8.0, value: 0.3 });
        triggeredLifeline = true;
      } else if (behaviors.has('lifeline_maw') && damageType === 'magic') {
        inv.passiveCooldowns['lifeline'] = 90;
        grantItemShield(target, 'magic', 350, 5.0, target);
        addOrRefreshBuff(target, { id: 'item_maw_lifegrip', duration: 8.0 });
        triggeredLifeline = true;
      } else if (behaviors.has('lifeline_hexdrinker') && damageType === 'magic') {
        inv.passiveCooldowns['lifeline'] = 90;
        grantItemShield(target, 'magic', Math.round(110 + (170 * (level - 1)) / 17), 5.0, target);
        triggeredLifeline = true;
      } else if (behaviors.has('lifeline_pd')) {
        inv.passiveCooldowns['lifeline'] = 90;
        grantItemShield(target, 'generic', Math.round(240 + (360 * (level - 1)) / 17), 2.0, target);
        triggeredLifeline = true;
      }
      if (triggeredLifeline && target.position) {
        callbacks.onVisualEvent?.({
          type: 'item_active_vfx',
          casterId: target.id,
          behaviorId: 'lifeline_proc',
          position: { x: target.position.x, yVisual: target.position.yVisual ?? 0, z: target.position.z },
          radius: 2.2,
          team: target.team,
        });
      }
    }
  }

  if (target.itemInventory.knightVowSourceId && source?.champion && finalDamage > 0) {
    const holder = world.entities.find((e: GameEntity) => e.id === target.itemInventory?.knightVowSourceId);
    if (holder && holder.health && !holder.deathState?.isDead && holder.position && target.position) {
      if (distance2D(holder.position, target.position) <= mobaToMeters(1000)) {
        dealItemDamage(target, holder, finalDamage * 0.12, 'true', world, currentSimSec, callbacks, {
          isDoT: true,
        });
      }
    }
  }
  if (source?.champion && source.itemInventory?.knightVowSourceId && target.champion && finalDamage > 0) {
    const holder = world.entities.find((e: GameEntity) => e.id === source.itemInventory?.knightVowSourceId);
    if (holder && holder.id !== source.id && holder.health && !holder.deathState?.isDead && holder.position && source.position) {
      if (distance2D(holder.position, source.position) <= mobaToMeters(1000)) {
        const healMult = (holder.stats?.attackRange ?? 175) > 250 ? 0.06 : 0.12;
        applyHealing(holder, finalDamage * healMult);
      }
    }
  }
}

export function triggerRelicSpoilsShare(
  killer: GameEntity,
  victim: GameEntity,
  spoilsSlot: InventorySlot,
  world: GameWorld,
  spoilsConsumedMinions: WeakSet<GameEntity>,
  callbacks: ItemPassiveCallbacks
): void {
  const inv = killer.itemInventory;
  if (!inv || (inv.spoilsCharges ?? 0) <= 0 || spoilsConsumedMinions.has(victim)) return;
  const ally = findNearestAlliedChampion(killer, world, mobaToMeters(1050));
  if (!ally) return;

  spoilsConsumedMinions.add(victim);
  inv.spoilsCharges = (inv.spoilsCharges ?? 1) - 1;
  const heal = spoilsSlot.itemId === '3307' ? 15 : spoilsSlot.itemId === '3308' ? 40 : 50;
  applyHealing(killer, heal);
  applyHealing(ally, heal);
  callbacks.grantGold(ally, 20);
  spoilsSlot.questProgress = (spoilsSlot.questProgress ?? 0) + 20;
}

export function executeOnUnitKilled(
  killer: GameEntity,
  victim: GameEntity,
  assistIds: number[],
  world: GameWorld,
  currentSimSec: number,
  spoilsConsumedMinions: WeakSet<GameEntity>,
  callbacks: ItemPassiveCallbacks
): void {
  const inv = killer.itemInventory;
  if (killer.champion && inv) {
    const behaviors = getOwnedBehaviorSet(killer);

    const cullSlot = inv.slots.find((s) => s?.itemId === '1083');
    if (cullSlot && victim.minion && !cullSlot.questCompleted) {
      cullSlot.questProgress = (cullSlot.questProgress ?? 0) + 1;
      callbacks.grantGold(killer, 1);
      if (cullSlot.questProgress >= 100) {
        cullSlot.questCompleted = true;
        callbacks.grantGold(killer, 350);
      }
    }

    const jaurimSlot = inv.slots.find((s) => s?.itemId === '3052');
    if (jaurimSlot && (jaurimSlot.stacks ?? 0) < 20) {
      jaurimSlot.stacks = Math.min(20, (jaurimSlot.stacks ?? 0) + 1);
    }

    const seekersSlot = inv.slots.find((s) => s?.itemId === '3191');
    if (seekersSlot && (seekersSlot.stacks ?? 0) < 30) {
      seekersSlot.stacks = Math.min(30, (seekersSlot.stacks ?? 0) + 1);
    }

    if (behaviors.has('serrated_dirk_headhunter')) {
      addOrRefreshBuff(killer, { id: 'item_headhunter_ready', duration: 30.0 });
    }

    if (behaviors.has('rage_ms')) {
      addOrRefreshBuff(killer, { id: 'item_rage_ms', duration: 2.0, value: 60 });
    }

    const tributeSlot = findOwnedSlotByBehavior(killer, 'support_spellthief_tribute');
    if (tributeSlot && !tributeSlot.questCompleted && victim.minion) {
      inv.tributeLockoutUntilSimSec = currentSimSec + 12;
    }

    const spoilsSlot = findOwnedSlotByBehavior(killer, 'support_relic_spoils');
    if (spoilsSlot && victim.minion && (inv.spoilsCharges ?? 0) > 0 && killer.position) {
      triggerRelicSpoilsShare(killer, victim, spoilsSlot, world, spoilsConsumedMinions, callbacks);
    }
  }

  if (victim.minion && victim.position) {
    for (const other of world.entities) {
      if (!other.champion || other.id === killer.id || !other.itemInventory || !other.position || other.deathState?.isDead) {
        continue;
      }
      const coinSlot = findOwnedSlotByBehavior(other, 'support_coin_favor');
      if (coinSlot && distance2D(victim.position, other.position) <= mobaToMeters(1400)) {
        const coinGold = coinSlot.itemId === '3304' ? 25 : 40;
        callbacks.grantGold(other, coinGold);
        coinSlot.questProgress = (coinSlot.questProgress ?? 0) + coinGold;
      }
    }
  }

  if (victim.champion) {
    for (const participantId of [killer.id, ...assistIds]) {
      const participant = world.entities.find((e: GameEntity) => e.id === participantId);
      if (participant?.itemInventory?.activeElixir?.itemId === '2140') {
        participant.itemInventory.activeElixir.expiresAtSimSec += 30;
      }
    }
  }
}
