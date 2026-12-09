import {
  DEFAULT_CHAMPION_ID,
  resolveChampion,
  SUMMONER_SPELL_REGISTRY,
} from '@zoonexus/content';
import {
  ActiveCastComponent,
  applyCrowdControl,
  applyDamage,
  calculateIgniteTickDamage,
  canEntityMove,
  checkCanUpgradeSpell,
  clampToRange,
  clearEntityMovementAndCC,
  DamageInstance,
  displaceEntityBy,
  distance2D,
  GameEntity,
  GameWorld,
  getEntityHitboxRadius,
  getPassiveMilestoneIndex,
  getSpellRankValue,
  isEntityDead,
  MapDefinition,
  mobaToMeters,
  moveEntityTo,
  SpellSlot,
  SpellVisualEvent,
  SummonerSpellId,
  Vector2D,
} from '@zoonexus/shared';
import { resolveEntity } from '../combat/combat_helpers';
import { SpellCastAnimationCallback, SpellItemHooks } from './champion_kit';
import { getChampionKit } from './kits/registry';
import {
  cancelEntityChannel,
  stepChampionDoTs,
  stepChannelsAndPersistentZones,
  stepChargeRecharges,
  stepDeployables,
  stepLinearSkillshots,
  stepPulls,
} from './spell_systems';
import { executeSummonerSpell } from './summoner_spell_executor';

export type { SpellItemHooks, SpellCastAnimationCallback } from './champion_kit';

export class SpellController {
  private itemHooks: SpellItemHooks = {};
  private latestGameTimeSeconds = 0;

  public setItemHooks(hooks: SpellItemHooks): void {
    this.itemHooks = hooks;
  }

  public initializeChampionSpells(
    entity: GameEntity,
    championId = DEFAULT_CHAMPION_ID,
    initialLevel = 1,
    summonerSpells: { D: SummonerSpellId; F: SummonerSpellId } = { D: 'flash', F: 'ignite' }
  ): void {
    const champDef = resolveChampion(championId);
    const pDef = champDef.spells.P;
    const milestoneLevels =
      pDef.castType === 'passive' && 'milestoneLevels' in pDef ? pDef.milestoneLevels : [1, 7, 13];
    const milestone = getPassiveMilestoneIndex(initialLevel, milestoneLevels);

    const slotDDef = SUMMONER_SPELL_REGISTRY[summonerSpells.D];
    const slotFDef = SUMMONER_SPELL_REGISTRY[summonerSpells.F];

    const makeSlot = (slotKey: 'Q' | 'W' | 'E' | 'R') => {
      const def = champDef.spells[slotKey];
      const baseCd = getSpellRankValue(def.cooldownSeconds, 1);
      if ('maxCharges' in def && typeof def.maxCharges === 'number') {
        const maxRecharge = getSpellRankValue(def.rechargeSeconds, 1);
        return {
          rank: 0,
          cooldownRemaining: 0,
          maxCooldown: baseCd,
          charges: 0,
          maxCharges: def.maxCharges,
          rechargeRemaining: 0,
          maxRecharge,
        };
      }
      return { rank: 0, cooldownRemaining: 0, maxCooldown: baseCd };
    };

    const pCooldown =
      pDef.castType === 'passive' && pDef.passiveKind === 'harvest_pickup'
        ? (pDef.spawnIntervalSeconds[milestone] ?? 15)
        : typeof pDef.cooldownSeconds === 'number'
          ? pDef.cooldownSeconds
          : (pDef.cooldownSeconds[0] ?? 16);

    entity.championSpells = {
      spellPoints: initialLevel,
      passiveMilestone: milestone,
      summonerSpells,
      slots: {
        P: {
          rank: 1,
          cooldownRemaining: 0,
          maxCooldown: pCooldown,
        },
        Q: makeSlot('Q'),
        W: makeSlot('W'),
        E: makeSlot('E'),
        R: makeSlot('R'),
        D: {
          rank: 1,
          cooldownRemaining: 0,
          maxCooldown: slotDDef?.cooldownSeconds ?? 300,
        },
        F: {
          rank: 1,
          cooldownRemaining: 0,
          maxCooldown: slotFDef?.cooldownSeconds ?? 210,
        },
      },
    };
  }

  public upgradeSpell(entity: GameEntity, slot: 'Q' | 'W' | 'E' | 'R'): boolean {
    if (!entity.championSpells || entity.championSpells.spellPoints <= 0) return false;

    const slotState = entity.championSpells.slots[slot];
    const championLevel = entity.progression?.level ?? 1;
    if (!checkCanUpgradeSpell(slot, slotState.rank, championLevel, entity.championSpells.spellPoints)) {
      return false;
    }

    const champDef = resolveChampion(entity.champion?.championId);
    const spellDef = champDef.spells[slot];

    entity.championSpells.spellPoints -= 1;
    slotState.rank += 1;
    slotState.maxCooldown = getSpellRankValue(spellDef.cooldownSeconds, slotState.rank);

    if ('maxCharges' in spellDef && typeof spellDef.maxCharges === 'number') {
      const cdr = Math.min(0.4, entity.stats?.cooldownReduction ?? 0);
      slotState.maxCharges = spellDef.maxCharges;
      slotState.maxRecharge =
        Math.round(getSpellRankValue(spellDef.rechargeSeconds, slotState.rank) * (1 - cdr) * 100) / 100;
      if (slotState.rank === 1) {
        slotState.charges = spellDef.maxCharges;
        slotState.rechargeRemaining = 0;
      }
    }

    return true;
  }

  public canCastSpell(entity: GameEntity, slot: SpellSlot, bypassCcCheck = false): boolean {
    if (!entity.championSpells || !entity.position || isEntityDead(entity)) return false;
    if (entity.stasisUntilSimSec !== undefined) return false;
    if (entity.activeCastState && !bypassCcCheck) return false;
    if (entity.pullState && !(slot === 'D' || slot === 'F')) return false;
    if (slot === 'P') return false;

    const slotState = entity.championSpells.slots[slot];
    if (!slotState || slotState.rank <= 0 || slotState.cooldownRemaining > 0) return false;
    if (slotState.maxCharges !== undefined && (slotState.charges ?? 0) <= 0) return false;

    if (slot === 'D' || slot === 'F') {
      const spellId = entity.championSpells.summonerSpells?.[slot];
      if (!spellId) return false;
      if (spellId === 'cleanse') return true;
      if (entity.crowdControl && (entity.crowdControl.type === 'charm' || entity.crowdControl.type === 'stun')) {
        return false;
      }
      if (
        spellId === 'flash' &&
        (entity.crowdControl?.type === 'root' || entity.pullState)
      ) {
        return false;
      }
      return true;
    }

    if (
      !bypassCcCheck &&
      entity.crowdControl &&
      (entity.crowdControl.type === 'charm' || entity.crowdControl.type === 'stun')
    ) {
      return false;
    }

    const champDef = resolveChampion(entity.champion?.championId);
    const spellDef = champDef.spells[slot];
    if (!spellDef) return false;
    const manaCost = getSpellRankValue(spellDef.manaCost, slotState.rank);
    if (entity.mana && entity.mana.current < manaCost) return false;

    return true;
  }

  public getSpellRangeMeters(entity: GameEntity, slot: SpellSlot): number {
    if (slot === 'D' || slot === 'F') {
      const spellId = entity.championSpells?.summonerSpells?.[slot];
      if (!spellId) return 0;
      const def = SUMMONER_SPELL_REGISTRY[spellId];
      return def?.rangeMobaUnits ? mobaToMeters(def.rangeMobaUnits) : 0;
    }

    const champDef = resolveChampion(entity.champion?.championId);
    const spell = champDef.spells[slot];
    if (!spell) return 0;
    if ('range' in spell && typeof spell.range === 'number') {
      return mobaToMeters(spell.range);
    }
    return 0;
  }

  public getEntityTenacity(entity: GameEntity): number {
    const tenacityBuff = entity.buffs?.find((b) => b.id === 'cleanse_tenacity')?.value ?? (entity.stats?.tenacity ?? 0);
    return Math.min(0.9, Math.max(0, tenacityBuff));
  }

  public cancelChannel(
    entity: GameEntity,
    world: GameWorld,
    onVisualEvent?: (evt: SpellVisualEvent) => void
  ): void {
    cancelEntityChannel(entity, world, onVisualEvent);
  }

  public startSpellCast(
    entity: GameEntity,
    slot: SpellSlot,
    world: GameWorld,
    nextEntityId: () => number,
    map: MapDefinition,
    targetPos?: Vector2D,
    targetEntityId?: number,
    onVisualEvent?: (evt: SpellVisualEvent) => void,
    onEntityDeath?: (target: GameEntity, killer?: GameEntity) => void,
    canSeeTarget?: (caster: GameEntity, target: GameEntity) => boolean,
    onOffensiveTargetedCast?: (caster: GameEntity, target: GameEntity) => void,
    entityById?: ReadonlyMap<number, GameEntity>,
    onSpellCastAnimation?: SpellCastAnimationCallback
  ): boolean {
    if (slot === 'D' || slot === 'F' || slot === 'P') {
      return this.castSpell(
        entity,
        slot,
        world,
        nextEntityId,
        map,
        targetPos,
        targetEntityId,
        onVisualEvent,
        onEntityDeath,
        canSeeTarget,
        onOffensiveTargetedCast,
        entityById,
        onSpellCastAnimation
      );
    }

    if (!this.canCastSpell(entity, slot) || !entity.championSpells || !entity.position) return false;
    const champDef = resolveChampion(entity.champion?.championId);
    const spellDef = champDef.spells[slot];
    const castTime = spellDef.castTimeSeconds ?? 0;

    if (castTime <= 0) {
      return this.castSpell(
        entity,
        slot,
        world,
        nextEntityId,
        map,
        targetPos,
        targetEntityId,
        onVisualEvent,
        onEntityDeath,
        canSeeTarget,
        onOffensiveTargetedCast,
        entityById,
        onSpellCastAnimation
      );
    }

    const validatedTarget = this.validateChampionSpellTarget(entity, slot, world, targetPos, targetEntityId, canSeeTarget);
    if (validatedTarget === false) return false;

    if (entity.recallState) entity.recallState = undefined;
    if (entity.autoAttack) entity.autoAttack.windupRemaining = undefined;

    let facingPos: Vector2D | undefined = targetPos;
    if (validatedTarget && validatedTarget.position) {
      facingPos = { x: validatedTarget.position.x, z: validatedTarget.position.z };
    } else if (spellDef.castType === 'ground_target' && targetPos && 'range' in spellDef) {
      facingPos = clampToRange(
        { x: entity.position.x, z: entity.position.z },
        targetPos,
        mobaToMeters(spellDef.range)
      );
    }

    entity.activeCastState = {
      slot,
      spellName: spellDef.name,
      elapsed: 0,
      duration: castTime,
      targetPos: facingPos,
      targetEntityId,
    };

    onSpellCastAnimation?.(entity, slot, facingPos, castTime);
    return true;
  }

  private validateChampionSpellTarget(
    entity: GameEntity,
    slot: 'Q' | 'W' | 'E' | 'R',
    world: GameWorld,
    targetPos?: Vector2D,
    targetEntityId?: number,
    canSeeTarget?: (caster: GameEntity, target: GameEntity) => boolean
  ): GameEntity | undefined | false {
    const champDef = resolveChampion(entity.champion?.championId);
    const spellDef = champDef.spells[slot];

    if (spellDef.castType === 'target_unit') {
      if (targetEntityId === undefined) return false;
      const target = world.entities.find((e: GameEntity) => e.id === targetEntityId);
      if (
        !target ||
        !target.position ||
        target.altarState ||
        target.relicState ||
        target.deployableState ||
        target.persistentZoneState ||
        target.projectile ||
        target.deathState?.isDead ||
        target.team === entity.team ||
        (canSeeTarget && !canSeeTarget(entity, target))
      ) {
        return false;
      }
      if (target.objectiveState && (!spellDef.canHitStructures || target.objectiveState.untargetable)) {
        return false;
      }
      return target;
    }

    if (spellDef.castType === 'ground_target' && !targetPos) {
      return false;
    }
    return undefined;
  }

  public castSpell(
    entity: GameEntity,
    slot: SpellSlot,
    world: GameWorld,
    nextEntityId: () => number,
    map: MapDefinition,
    targetPos?: Vector2D,
    targetEntityId?: number,
    onVisualEvent?: (evt: SpellVisualEvent) => void,
    onEntityDeath?: (target: GameEntity, killer?: GameEntity) => void,
    canSeeTarget?: (caster: GameEntity, target: GameEntity) => boolean,
    onOffensiveTargetedCast?: (caster: GameEntity, target: GameEntity) => void,
    entityById?: ReadonlyMap<number, GameEntity>,
    onSpellCastAnimation?: SpellCastAnimationCallback,
    options?: { skipAnimationCallback?: boolean; bypassCcCheck?: boolean }
  ): boolean {
    if (!this.canCastSpell(entity, slot, options?.bypassCcCheck) || !entity.championSpells || !entity.position) {
      return false;
    }

    if (slot === 'D' || slot === 'F') {
      const spellId = entity.championSpells.summonerSpells?.[slot];
      if (!spellId) return false;
      return executeSummonerSpell({
        entity,
        spellId,
        slotState: entity.championSpells.slots[slot],
        world,
        map,
        targetPos,
        targetEntityId,
        entityTenacity: (tgt) => this.getEntityTenacity(tgt),
        onHealOrShieldAlly: this.itemHooks.onHealOrShieldAlly,
        onVisualEvent,
        onEntityDeath,
        canSeeTarget,
        onOffensiveTargetedCast,
        entityById,
      });
    }

    if (slot === 'P') return false;
    const champDef = resolveChampion(entity.champion?.championId);
    const spellDef = champDef.spells[slot];
    const slotState = entity.championSpells.slots[slot];
    const rank = slotState.rank;

    const validatedTarget = this.validateChampionSpellTarget(
      entity,
      slot,
      world,
      targetPos,
      targetEntityId,
      canSeeTarget
    );
    if (validatedTarget === false) return false;

    const kit = getChampionKit(champDef.id);
    if (!kit) return false;

    const manaCost = getSpellRankValue(spellDef.manaCost, rank);
    const cooldown = getSpellRankValue(spellDef.cooldownSeconds, rank);
    const cdr = Math.min(0.4, entity.stats?.cooldownReduction ?? 0);
    const effectiveCooldown = Math.round(cooldown * (1 - cdr) * 100) / 100;

    if (entity.mana) {
      entity.mana.current = Math.max(0, entity.mana.current - manaCost);
    }

    if (slotState.maxCharges !== undefined && slotState.charges !== undefined) {
      slotState.charges = Math.max(0, slotState.charges - 1);
      slotState.cooldownRemaining = effectiveCooldown;
      slotState.maxCooldown = effectiveCooldown;
      if ('rechargeSeconds' in spellDef) {
        const recharge = Math.round(getSpellRankValue(spellDef.rechargeSeconds, rank) * (1 - cdr) * 100) / 100;
        slotState.maxRecharge = recharge;
        if ((slotState.rechargeRemaining ?? 0) <= 0 && slotState.charges < slotState.maxCharges) {
          slotState.rechargeRemaining = recharge;
        }
      }
    } else {
      slotState.cooldownRemaining = effectiveCooldown;
      slotState.maxCooldown = effectiveCooldown;
    }

    this.itemHooks.onSpellCast?.(entity, slot, manaCost, world);
    if (entity.recallState) entity.recallState = undefined;
    if (entity.autoAttack) entity.autoAttack.windupRemaining = undefined;

    const aimPos = validatedTarget?.position ?? targetPos;
    if (aimPos && spellDef.castType !== 'self') {
      const dx = aimPos.x - entity.position.x;
      const dz = aimPos.z - entity.position.z;
      const len = Math.hypot(dx, dz);
      if (len > 1e-4) {
        entity.facingDir = { x: dx / len, z: dz / len };
      }
    }

    return kit.executeSpell({
      caster: entity,
      champDef,
      slot,
      rank,
      world,
      map,
      gameTimeSeconds: this.latestGameTimeSeconds,
      targetPos,
      targetEntity: validatedTarget,
      nextEntityId,
      itemHooks: this.itemHooks,
      getEntityTenacity: (tgt) => this.getEntityTenacity(tgt),
      onVisualEvent,
      onEntityDeath,
      onOffensiveTargetedCast,
      onSpellCastAnimation,
      skipAnimationCallback: options?.skipAnimationCallback,
    });
  }

  public handleAutoAttackExecuted(attacker: GameEntity): void {
    if (!attacker.champion) return;
    getChampionKit(attacker.champion.championId)?.onAutoAttackExecuted?.({
      attacker,
      itemHooks: this.itemHooks,
    });
  }

  public handleAutoAttackHit(
    attacker: GameEntity,
    target: GameEntity,
    world: GameWorld,
    onEntityDeath: (target: GameEntity, killer?: GameEntity) => void,
    onVisualEvent?: (evt: SpellVisualEvent) => void
  ): void {
    if (!attacker.champion || isEntityDead(target) || !target.health) return;
    getChampionKit(attacker.champion.championId)?.onAutoAttackHit?.({
      attacker,
      target,
      world,
      onEntityDeath,
      getEntityTenacity: (tgt) => this.getEntityTenacity(tgt),
      onVisualEvent,
    });
  }

  public handleDamageReceived(
    target: GameEntity,
    source: GameEntity | undefined,
    damage: DamageInstance,
    finalDamage: number
  ): void {
    if (!target.champion) return;
    getChampionKit(target.champion.championId)?.onDamageReceived?.({
      target,
      source,
      damage,
      finalDamage,
      itemHooks: this.itemHooks,
    });
  }

  public step(
    world: GameWorld,
    simDt: number,
    map: MapDefinition,
    onEntityDeath: (target: GameEntity, killer?: GameEntity) => void,
    onVisualEvent?: (evt: SpellVisualEvent) => void,
    entityById?: ReadonlyMap<number, GameEntity>,
    onCastWindupReady?: (caster: GameEntity, cast: ActiveCastComponent) => void,
    nextEntityId?: () => number,
    gameTimeSeconds?: number
  ): void {
    if (gameTimeSeconds !== undefined) {
      this.latestGameTimeSeconds = gameTimeSeconds;
    } else {
      this.latestGameTimeSeconds += simDt;
    }

    this.stepCooldownsAndCastWindups(world, simDt, map, onCastWindupReady, onVisualEvent, nextEntityId);
    stepChargeRecharges(world, simDt);
    this.stepBuffsAndDebuffs(world, simDt, onEntityDeath, entityById);
    stepChampionDoTs(world, simDt, entityById, this.itemHooks, onEntityDeath);
    this.stepCrowdControlAndCharm(world, simDt, map, entityById);
    stepPulls(world, simDt, map, (tgt) => this.getEntityTenacity(tgt));
    stepChannelsAndPersistentZones(
      world,
      simDt,
      map,
      entityById,
      this.itemHooks,
      (tgt) => this.getEntityTenacity(tgt),
      onEntityDeath,
      onVisualEvent
    );
    stepDeployables(
      world,
      simDt,
      this.latestGameTimeSeconds,
      entityById,
      this.itemHooks,
      (tgt) => this.getEntityTenacity(tgt),
      onVisualEvent
    );
    stepLinearSkillshots(
      world,
      simDt,
      map,
      entityById,
      this.itemHooks,
      (tgt) => this.getEntityTenacity(tgt),
      onEntityDeath,
      onVisualEvent
    );
    this.stepDelayedAoEs(world, simDt, onEntityDeath, onVisualEvent, entityById);
    this.stepDashes(world, simDt, map, onEntityDeath, onVisualEvent);
  }

  private stepCooldownsAndCastWindups(
    world: GameWorld,
    simDt: number,
    map: MapDefinition,
    onCastWindupReady?: (caster: GameEntity, cast: ActiveCastComponent) => void,
    onVisualEvent?: (evt: SpellVisualEvent) => void,
    nextEntityId?: () => number
  ): void {
    let fallbackAlloc = -100000;
    const allocId = nextEntityId ?? (() => --fallbackAlloc);

    for (const entity of world.entities) {
      if (entity.championSpells) {
        const champDef = resolveChampion(entity.champion?.championId);
        const pDef = champDef.spells.P;
        const milestoneLevels =
          pDef.castType === 'passive' && 'milestoneLevels' in pDef ? pDef.milestoneLevels : [1, 7, 13];
        const level = entity.progression?.level ?? 1;
        entity.championSpells.passiveMilestone = getPassiveMilestoneIndex(level, milestoneLevels);
        for (const slotKey of ['P', 'Q', 'W', 'E', 'R', 'D', 'F'] as const) {
          const slot = entity.championSpells.slots[slotKey];
          if (slot && slot.cooldownRemaining > 0) {
            slot.cooldownRemaining = Math.max(0, slot.cooldownRemaining - simDt);
          }
        }
        if (entity.champion && !entity.champion.isPracticeDummy) {
          getChampionKit(entity.champion.championId)?.onTick?.({
            entity,
            world,
            map,
            simDt,
            gameTimeSeconds: this.latestGameTimeSeconds,
            nextEntityId: allocId,
            itemHooks: this.itemHooks,
            onVisualEvent,
          });
        }
      }

      const activeCast = entity.activeCastState;
      if (!activeCast) continue;
      if (isEntityDead(entity)) {
        entity.activeCastState = undefined;
        continue;
      }
      activeCast.elapsed += simDt;
      if (activeCast.elapsed >= activeCast.duration) {
        entity.activeCastState = undefined;
        onCastWindupReady?.(entity, activeCast);
      }
    }
  }

  private stepBuffsAndDebuffs(
    world: GameWorld,
    simDt: number,
    onEntityDeath: (target: GameEntity, killer?: GameEntity) => void,
    entityById?: ReadonlyMap<number, GameEntity>
  ): void {
    for (const entity of world.entities) {
      if (entity.shield) {
        if (entity.shield.remainingDuration !== undefined) {
          entity.shield.remainingDuration -= simDt;
        }
        const expired =
          entity.shield.remainingDuration !== undefined ? entity.shield.remainingDuration <= 0 : true;
        if (entity.shield.current <= 0 || expired) {
          entity.shield = undefined;
        }
      }

      if (entity.buffs && entity.buffs.length > 0) {
        const activeBuffs: typeof entity.buffs = [];
        let statsDirty = false;
        for (const buff of entity.buffs) {
          const remaining = (buff.remainingDuration ?? 0) - simDt;
          buff.remainingDuration = remaining;
          if (remaining <= 0) {
            if (buff.id === 'curseclaw' && entity.autoAttack) {
              if (this.itemHooks.onStatsDirty) {
                statsDirty = true;
              } else {
                const cDef = resolveChampion(entity.champion?.championId);
                entity.autoAttack.attackRange = mobaToMeters(cDef.baseStats.attackRange ?? 525);
              }
            }
            if (
              buff.id === 'fresh_harvest' ||
              buff.id === 'carrot_feast' ||
              buff.id === 'infernal_quagmire_buff' ||
              buff.id === 'primal_harvest'
            ) {
              statsDirty = true;
            }
            if (buff.id === 'ghost') entity.isGhosted = false;
          } else {
            if (buff.decay) statsDirty = true;
            activeBuffs.push(buff);
          }
        }
        entity.buffs = activeBuffs;
        if (statsDirty) this.itemHooks.onStatsDirty?.(entity);
      }

      if (entity.activeDebuffs && entity.activeDebuffs.length > 0) {
        const activeDebuffs: typeof entity.activeDebuffs = [];
        let statsDirty = false;
        for (const debuff of entity.activeDebuffs) {
          const remaining = (debuff.remainingDuration ?? 0) - simDt;
          debuff.remainingDuration = remaining;

          if (debuff.id === 'ignite' && !isEntityDead(entity) && entity.health) {
            debuff.tickTimer = (debuff.tickTimer ?? 1.0) - simDt;
            if (debuff.tickTimer <= 0) {
              debuff.tickTimer += 1.0;
              const tickDamage = calculateIgniteTickDamage(debuff.value);
              const source = debuff.sourceEntityId ? resolveEntity(world, entityById, debuff.sourceEntityId) : undefined;
              const dmgResult = applyDamage(
                entity,
                { rawAmount: tickDamage, type: 'true', sourceEntityId: debuff.sourceEntityId },
                world,
                source
              );
              if (dmgResult.isDead) onEntityDeath(entity, source);
            }
          }

          if (remaining > 0) {
            activeDebuffs.push(debuff);
          } else if (debuff.id === 'bramblehorn_shred' || debuff.id === 'infernal_quagmire_debuff') {
            statsDirty = true;
          }
        }
        entity.activeDebuffs = activeDebuffs;
        if (statsDirty) this.itemHooks.onStatsDirty?.(entity);
      }
    }
  }

  private stepCrowdControlAndCharm(
    world: GameWorld,
    simDt: number,
    map: MapDefinition,
    entityById?: ReadonlyMap<number, GameEntity>
  ): void {
    for (const entity of world.entities) {
      if (!entity.crowdControl) continue;
      if (isEntityDead(entity)) {
        clearEntityMovementAndCC(entity);
        continue;
      }

      const remaining = (entity.crowdControl.remainingDuration ?? 0) - simDt;
      entity.crowdControl.remainingDuration = remaining;
      if (remaining <= 0) {
        entity.crowdControl = undefined;
        continue;
      }

      if (entity.crowdControl.type === 'charm' && entity.position && canEntityMove(entity)) {
        const charmer = entity.crowdControl.sourceEntityId
          ? resolveEntity(world, entityById, entity.crowdControl.sourceEntityId)
          : undefined;

        if (charmer?.position && !isEntityDead(charmer)) {
          const dx = charmer.position.x - entity.position.x;
          const dz = charmer.position.z - entity.position.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.4) {
            const moveSpeed = mobaToMeters(entity.stats?.moveSpeed ?? 330);
            const step = Math.min(dist, moveSpeed * simDt);
            displaceEntityBy(entity, (dx / dist) * step, (dz / dist) * step, map);
          }
        }
      }
    }
  }

  private applyAoEDamageToEnemiesInRadius(params: {
    world: GameWorld;
    source: GameEntity | undefined;
    sourceId: number;
    sourceTeam: GameEntity['team'];
    excludeEntityId: number;
    center: Vector2D;
    radius: number;
    damage: number;
    damageType: 'magic' | 'physical' | 'true';
    spellId: string;
    canHitStructures: boolean;
    onEntityDeath: (target: GameEntity, killer?: GameEntity) => void;
    onLivingTargetHit?: (target: GameEntity) => void;
  }): void {
    const {
      world,
      source,
      sourceId,
      sourceTeam,
      excludeEntityId,
      center,
      radius,
      damage,
      damageType,
      spellId,
      canHitStructures,
      onEntityDeath,
      onLivingTargetHit,
    } = params;

    for (const target of world.entities) {
      if (
        !target.position ||
        isEntityDead(target) ||
        target.team === sourceTeam ||
        target.id === excludeEntityId
      ) {
        continue;
      }
      if (target.objectiveState && (!canHitStructures || target.objectiveState.untargetable)) {
        continue;
      }
      const dist = distance2D(center, { x: target.position.x, z: target.position.z });
      if (dist > radius + getEntityHitboxRadius(target)) continue;

      const dmgResult = applyDamage(
        target,
        {
          rawAmount: damage,
          type: damageType,
          sourceEntityId: sourceId,
          isSingleTarget: false,
          spellKey: spellId,
        },
        world,
        source
      );

      if (source && dmgResult.finalDamage > 0) {
        this.itemHooks.onSpellHit?.(source, target, dmgResult.finalDamage, world, false);
        this.itemHooks.onDamageReceivedPost?.(
          target,
          source,
          damageType,
          false,
          dmgResult.finalDamage,
          world
        );
      }

      if (dmgResult.isDead || isEntityDead(target)) {
        onEntityDeath(target, source);
        continue;
      }

      onLivingTargetHit?.(target);
    }
  }

  private stepDelayedAoEs(
    world: GameWorld,
    simDt: number,
    onEntityDeath: (target: GameEntity, killer?: GameEntity) => void,
    onVisualEvent?: (evt: SpellVisualEvent) => void,
    entityById?: ReadonlyMap<number, GameEntity>
  ): void {
    const delayedAoEs = world.entities.filter((e: GameEntity) => !!e.delayedAoEState);
    for (const aoe of delayedAoEs) {
      const state = aoe.delayedAoEState!;
      state.delayRemaining -= simDt;
      if (state.delayRemaining > 0) continue;

      const source = resolveEntity(world, entityById, state.sourceId);
      this.applyAoEDamageToEnemiesInRadius({
        world,
        source,
        sourceId: state.sourceId,
        sourceTeam: state.team,
        excludeEntityId: aoe.id,
        center: state.position,
        radius: state.radius,
        damage: state.damage,
        damageType: state.damageType ?? 'magic',
        spellId: state.spellId,
        canHitStructures: state.canHitStructures ?? false,
        onEntityDeath,
      });

      onVisualEvent?.({
        type: 'ground_aoe_detonate',
        position: {
          x: state.position.x,
          yVisual: aoe.position?.yVisual ?? 0,
          z: state.position.z,
        },
        radius: state.radius,
        team: state.team,
        spellId: state.spellId,
      });
      world.remove(aoe);
    }
  }

  private stepDashes(
    world: GameWorld,
    simDt: number,
    map: MapDefinition,
    onEntityDeath: (target: GameEntity, killer?: GameEntity) => void,
    onVisualEvent?: (evt: SpellVisualEvent) => void
  ): void {
    for (const entity of world.entities) {
      if (!entity.dashState || !entity.position) continue;

      if (!canEntityMove(entity)) {
        entity.dashState = undefined;
        continue;
      }

      const dash = entity.dashState;
      const dx = dash.targetPos.x - entity.position.x;
      const dz = dash.targetPos.z - entity.position.z;
      const dist = Math.hypot(dx, dz);
      const step = dash.speed * simDt;

      if (!Number.isFinite(dist) || !Number.isFinite(step) || step <= 0) {
        entity.dashState = undefined;
        continue;
      }

      if (dist <= Math.max(0.2, step)) {
        moveEntityTo(entity, dash.targetPos, map);
        const epicenter = { x: entity.position.x, z: entity.position.z };

        this.applyAoEDamageToEnemiesInRadius({
          world,
          source: entity,
          sourceId: entity.id,
          sourceTeam: entity.team,
          excludeEntityId: entity.id,
          center: epicenter,
          radius: dash.impactRadius,
          damage: dash.damage,
          damageType: 'magic',
          spellId: dash.spellId,
          canHitStructures: dash.canHitStructures ?? false,
          onEntityDeath,
          onLivingTargetHit: (target) => {
            const targetTenacity = this.getEntityTenacity(target);
            const effectiveSlowDuration = dash.slowDuration * (1 - targetTenacity);
            applyCrowdControl(target, {
              type: 'slow',
              duration: effectiveSlowDuration,
              remainingDuration: effectiveSlowDuration,
              expiresAt: 0,
              slowPercent: dash.slowPercent,
              decay: true,
            });
          },
        });

        onVisualEvent?.({
          type: 'dash_impact',
          position: {
            x: epicenter.x,
            yVisual: entity.position.yVisual,
            z: epicenter.z,
          },
          radius: dash.impactRadius,
          team: entity.team,
          spellId: dash.spellId,
        });

        entity.dashState = undefined;
      } else {
        displaceEntityBy(entity, (dx / dist) * step, (dz / dist) * step, map);
      }
    }
  }
}
