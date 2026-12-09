import {
  GameEntity,
  GameWorld,
  MapDefinition,
  clampToRange,
  computeElevation,
  distance2D,
  resolveMovementCollision,
  stepPath,
  calculateMonsterLevel,
  computeMonsterStats,
  stepMonsterPatience,
  HARVEST_VALLEY_CAMPS,
  MONSTER_DEFINITIONS,
  JungleCampDefinition,
  GameEventBus,
  applyDamage,
  applyBramblehornShred,
  clearEntityMovementAndCC,
  isEntityDead,
  isEntityRooted,
  moveEntityTo,
  RecentCombatTracker,
  getEntityHitboxRadius,
  getEntityWorldMetrics,
  getPureEntityDefinition,
  mobaToMeters,
  SpellVisualEvent,
  BRAMBLEHORN_SHOCKWAVE_COOLDOWN_SEC,
  BRAMBLEHORN_SHOCKWAVE_DAMAGE_MULT,
  BRAMBLEHORN_SHOCKWAVE_RADIUS_MOBA,
  BRAMBLEHORN_SHOCKWAVE_WINDUP_SEC,
  BRAMBLEHORN_SHRED_SHOCKWAVE_STACKS,
} from '@zoonexus/shared';
import { stepAttackWindup } from '../combat/combat_helpers';

export interface JungleCampStepCallbacks {
  onAttackWindupStart?: (
    attacker: GameEntity,
    target: GameEntity,
    windupSec: number,
    cyclePeriodSec: number
  ) => void;
  onMonsterAggro?: (monster: GameEntity, target: GameEntity) => void;
  onShockwaveStart?: (
    monster: GameEntity,
    target: GameEntity,
    windupSec: number,
    durationSec: number
  ) => void;
  onSpellEvent?: (event: SpellVisualEvent) => void;
  onStatsDirty?: (entity: GameEntity) => void;
}

interface ActiveCampState {
  def: JungleCampDefinition;
  isAlive: boolean;
  respawnAtGameTime: number;
  monsterEntityIds: number[];
  campLevel: number;
  provokedTargetId?: number;
  lastCombatTime?: number;
}

export class JungleCampManager {
  private camps = new Map<string, ActiveCampState>();

  public initialize(): void {
    this.camps.clear();
    for (const def of Object.values(HARVEST_VALLEY_CAMPS)) {
      this.camps.set(def.id, {
        def,
        isAlive: false,
        respawnAtGameTime: def.initialSpawnSeconds,
        monsterEntityIds: [],
        campLevel: 1,
        provokedTargetId: undefined,
        lastCombatTime: undefined,
      });
    }
  }

  public step(
    world: GameWorld,
    simDt: number,
    gameTimeSeconds: number,
    nextEntityId: () => number,
    map: MapDefinition,
    combatTracker: RecentCombatTracker,
    onMonsterDeath: (target: GameEntity, killer?: GameEntity) => void,
    onMeleeHit?: (attacker: GameEntity, target: GameEntity) => void,
    onPostDamage?: (
      target: GameEntity,
      source: GameEntity | undefined,
      damageType: 'magic' | 'physical' | 'true',
      isAutoAttack: boolean,
      finalDamage: number
    ) => void,
    callbacks?: JungleCampStepCallbacks
  ): void {
    // 1. Check Camp Spawns & Respawns
    for (const camp of this.camps.values()) {
      if (!camp.isAlive && gameTimeSeconds >= camp.respawnAtGameTime) {
        this.spawnCamp(camp, world, nextEntityId, map);
      }
    }

    // 2. Update Provocation State for Each Active Camp
    for (const camp of this.camps.values()) {
      if (!camp.isAlive) continue;

      // Check if any monster in this camp was provoked / attacked
      let provokingAttackerId: number | undefined = undefined;

      for (const mId of camp.monsterEntityIds) {
        const monsterEnt = world.entities.find((e: GameEntity) => e.id === mId && !e.deathState?.isDead);
        if (!monsterEnt?.monster) continue;

        if (monsterEnt.monster.provokedByEntityId) {
          provokingAttackerId ??= monsterEnt.monster.provokedByEntityId;
          monsterEnt.monster.provokedByEntityId = undefined;
          continue;
        }

        if (provokingAttackerId === undefined) {
          const attackers = combatTracker.getRecentAttackersOf(mId, gameTimeSeconds, 3.5);
          if (attackers.length > 0) {
            provokingAttackerId = attackers[0];
          }
        }
      }

      if (provokingAttackerId !== undefined) {
        camp.provokedTargetId = provokingAttackerId;
        camp.lastCombatTime = gameTimeSeconds;
      } else if (camp.provokedTargetId !== undefined) {
        const targetChamp = world.entities.find((e: GameEntity) => e.id === camp.provokedTargetId);
        if (!targetChamp || targetChamp.deathState?.isDead || !targetChamp.position) {
          camp.provokedTargetId = undefined;
        } else if (camp.lastCombatTime && gameTimeSeconds - camp.lastCombatTime > 4.5) {
          // Combat dropped after 4.5s without any attacks
          camp.provokedTargetId = undefined;
        }
      }
    }

    // 3. Step Active Monsters (AI, Leashing & Combat)
    for (const entity of world.entities) {
      if (!entity.monster || !entity.position || isEntityDead(entity)) continue;

      const monster = entity.monster;
      const camp = this.camps.get(monster.campId);

      // Epic bosses (Bramblehorn) are immune to all crowd control
      if (monster.isEpicBoss) {
        if (entity.crowdControl) entity.crowdControl = undefined;
        if (entity.pullState) entity.pullState = undefined;
      }

      // Charmed, stunned, or pulled monsters are pacified and cannot attack or pathfind
      if (
        !monster.isEpicBoss &&
        (entity.crowdControl?.type === 'charm' ||
          entity.crowdControl?.type === 'stun' ||
          entity.pullState)
      ) {
        entity.combatTarget = undefined;
        if (entity.autoAttack) {
          entity.autoAttack.windupRemaining = undefined;
        }
        continue;
      }

      const rooted = !monster.isEpicBoss && isEntityRooted(entity);

      // Decrement auto-attack and shockwave cooldowns
      if (entity.autoAttack && entity.autoAttack.cooldownRemaining > 0) {
        entity.autoAttack.cooldownRemaining -= simDt;
      }
      if (monster.shockwaveCooldownRemaining && monster.shockwaveCooldownRemaining > 0) {
        monster.shockwaveCooldownRemaining = Math.max(0, monster.shockwaveCooldownRemaining - simDt);
      }

      // Handle Resetting State
      if (monster.isResetting) {
        entity.combatTarget = undefined;
        monster.hasTriggeredAggro = false;
        monster.shockwaveWindupRemaining = undefined;
        if (entity.autoAttack) entity.autoAttack.windupRemaining = undefined;

        // Rapidly regenerate health during reset (25% max HP / s)
        if (entity.health) {
          entity.health.current = Math.min(
            entity.health.max,
            entity.health.current + entity.health.max * 0.25 * simDt
          );
        }

        const distToSpawn = distance2D(
          { x: entity.position.x, z: entity.position.z },
          monster.spawnPosition
        );

        if (distToSpawn <= 0.8) {
          // Arrived back at spawn anchor: reset complete
          moveEntityTo(entity, monster.spawnPosition, map);
          monster.isResetting = false;
          monster.patience = monster.maxPatience;
          if (entity.health) entity.health.current = entity.health.max;
        } else if (!monster.isEpicBoss && entity.stats && entity.stats.moveSpeed > 0) {
          // Path back towards spawn
          const step = stepPath(
            { x: entity.position.x, z: entity.position.z },
            [monster.spawnPosition],
            entity.stats.moveSpeed,
            simDt,
            0.5,
            map
          );
          moveEntityTo(entity, step.nextPos, map);
        }
        continue;
      }

      // Handle Unprovoked / Idle State
      const targetChampId = camp?.provokedTargetId;
      const targetChamp = targetChampId ? world.entities.find((e: GameEntity) => e.id === targetChampId) : null;

      if (!targetChamp || !targetChamp.position || targetChamp.deathState?.isDead) {
        entity.combatTarget = undefined;
        monster.hasTriggeredAggro = false;
        monster.shockwaveWindupRemaining = undefined;
        if (entity.autoAttack) entity.autoAttack.windupRemaining = undefined;

        // Out-of-combat health regeneration (15% max HP / s)
        if (entity.health && entity.health.current < entity.health.max) {
          entity.health.current = Math.min(
            entity.health.max,
            entity.health.current + entity.health.max * 0.15 * simDt
          );
        }

        // Return to spawn anchor if displaced
        const distFromSpawn = distance2D(
          { x: entity.position.x, z: entity.position.z },
          monster.spawnPosition
        );

        if (distFromSpawn > 0.5 && !monster.isEpicBoss && entity.stats && entity.stats.moveSpeed > 0) {
          const step = stepPath(
            { x: entity.position.x, z: entity.position.z },
            [monster.spawnPosition],
            entity.stats.moveSpeed,
            simDt,
            0.5,
            map
          );
          moveEntityTo(entity, step.nextPos, map);

          if (distFromSpawn <= 0.8 && entity.health) {
            entity.health.current = entity.health.max;
          }
        }
        continue;
      }

      // Active Provoked Combat State
      const distFromSpawn = distance2D(
        { x: entity.position.x, z: entity.position.z },
        monster.spawnPosition
      );
      const isBeyondTether = distFromSpawn > monster.leashRadius;

      const distTargetFromSpawn = distance2D(
        { x: targetChamp.position.x, z: targetChamp.position.z },
        monster.spawnPosition
      );
      const isTargetBeyondLeash = distTargetFromSpawn > monster.leashRadius;

      // Hard leash boundary: if monster is pulled > 1.3x leash radius, hard reset
      if (distFromSpawn > monster.leashRadius * 1.3) {
        monster.isResetting = true;
        entity.combatTarget = undefined;
        if (camp) camp.provokedTargetId = undefined;
        continue;
      }

      let didSwapAggro = false;
      if (entity.combatTarget && entity.combatTarget.targetEntityId !== targetChamp.id) {
        didSwapAggro = true;
      }
      entity.combatTarget = { targetEntityId: targetChamp.id };

      // Attack or chase target
      const targetRadius = getEntityHitboxRadius(targetChamp);
      const monsterRange =
        entity.autoAttack?.attackRange ??
        getEntityWorldMetrics('monster', monster.monsterType).attackRange;
      const attackRange = monsterRange + targetRadius;
      const distToTarget = distance2D(
        { x: entity.position.x, z: entity.position.z },
        { x: targetChamp.position.x, z: targetChamp.position.z }
      );

      // Drain patience if monster is beyond tether, or if target is outside leash AND out of monster attack range
      const isOutOfReach = isTargetBeyondLeash && distToTarget > attackRange;
      const patienceResult = stepMonsterPatience(
        monster.patience,
        isBeyondTether || isOutOfReach,
        didSwapAggro,
        simDt
      );
      monster.patience = patienceResult.newPatience;

      if (patienceResult.isResetTriggered) {
        monster.isResetting = true;
        monster.hasTriggeredAggro = false;
        monster.shockwaveWindupRemaining = undefined;
        if (entity.autoAttack) entity.autoAttack.windupRemaining = undefined;
        entity.combatTarget = undefined;
        if (camp) camp.provokedTargetId = undefined;
        continue;
      }

      if (!monster.hasTriggeredAggro) {
        monster.hasTriggeredAggro = true;
        if (monster.monsterType === 'vilemaw') {
          callbacks?.onMonsterAggro?.(entity, targetChamp);
        }
      }

      // Step active Bramblehorn shockwave slam windup
      if (monster.shockwaveWindupRemaining !== undefined) {
        monster.shockwaveWindupRemaining -= simDt;
        if (monster.shockwaveWindupRemaining <= 0) {
          monster.shockwaveWindupRemaining = undefined;
          monster.shockwaveCooldownRemaining = BRAMBLEHORN_SHOCKWAVE_COOLDOWN_SEC;
          const shockwaveRadius = mobaToMeters(BRAMBLEHORN_SHOCKWAVE_RADIUS_MOBA);
          const slamDamage = (entity.autoAttack?.attackDamage ?? 120) * BRAMBLEHORN_SHOCKWAVE_DAMAGE_MULT;
          for (const candidate of world.entities) {
            if (
              candidate.id === entity.id ||
              candidate.team === 'neutral' ||
              !candidate.position ||
              !candidate.health ||
              candidate.deathState?.isDead ||
              (!candidate.champion && !candidate.minion)
            ) {
              continue;
            }
            const dist = distance2D(entity.position, candidate.position);
            if (dist > shockwaveRadius + getEntityHitboxRadius(candidate)) continue;
            combatTracker.recordAttack(entity.id, candidate.id, gameTimeSeconds);
            const result = applyDamage(
              candidate,
              {
                rawAmount: slamDamage,
                type: 'physical',
                sourceEntityId: entity.id,
                isSingleTarget: false,
                spellKey: 'bramblehorn_shockwave',
              },
              world,
              entity,
              {
                currentSimSec: gameTimeSeconds,
                onPostDamage: (tgt, src, dmg, res) => {
                  if (res.finalDamage > 0 && tgt.champion) {
                    onPostDamage?.(tgt, src, dmg.type, false, res.finalDamage);
                  }
                },
              }
            );
            if (!result.isDead) {
              applyBramblehornShred(candidate, BRAMBLEHORN_SHRED_SHOCKWAVE_STACKS, entity.id);
              callbacks?.onStatsDirty?.(candidate);
            } else {
              onMonsterDeath(candidate, entity);
            }
          }
          callbacks?.onSpellEvent?.({
            type: 'dash_impact',
            position: {
              x: entity.position.x,
              yVisual: entity.position.yVisual ?? 0,
              z: entity.position.z,
            },
            radius: shockwaveRadius,
            team: 'neutral',
            spellId: 'bramblehorn_shockwave',
          });
        }
        continue;
      }

      if (distToTarget <= attackRange) {
        // Refresh combat timer while actively engaging the target in range
        if (camp) camp.lastCombatTime = gameTimeSeconds;
        // Attack on cooldown with windup delay
        if (entity.autoAttack && entity.autoAttack.cooldownRemaining <= 0) {
          const shockwaveRadius = mobaToMeters(BRAMBLEHORN_SHOCKWAVE_RADIUS_MOBA);
          if (
            monster.monsterType === 'vilemaw' &&
            (monster.shockwaveCooldownRemaining ?? 0) <= 0 &&
            distToTarget <= shockwaveRadius + targetRadius
          ) {
            monster.shockwaveWindupRemaining = BRAMBLEHORN_SHOCKWAVE_WINDUP_SEC;
            entity.autoAttack.windupRemaining = undefined;
            entity.autoAttack.cooldownRemaining =
              1 / Math.max(0.1, entity.autoAttack.attackSpeed);
            callbacks?.onShockwaveStart?.(
              entity,
              targetChamp,
              BRAMBLEHORN_SHOCKWAVE_WINDUP_SEC,
              1.42
            );
            callbacks?.onSpellEvent?.({
              type: 'ground_aoe_start',
              id: nextEntityId(),
              position: {
                x: entity.position.x,
                yVisual: entity.position.yVisual ?? 0,
                z: entity.position.z,
              },
              radius: shockwaveRadius,
              delaySeconds: BRAMBLEHORN_SHOCKWAVE_WINDUP_SEC,
              team: 'neutral',
              spellId: 'bramblehorn_shockwave',
            });
          } else {
            stepAttackWindup({
              attacker: entity,
              target: targetChamp,
              simDt,
              gameTimeSeconds,
              nextEntityId,
              world,
              combatTracker,
              fallbackWindupDuration: getPureEntityDefinition('monster', monster.monsterType).combat.windupDuration,
              onAttackWindupStart: callbacks?.onAttackWindupStart,
              onMeleeHit: (tgt, result, att) => {
                onMeleeHit?.(att, tgt);
                if (result.isDead) {
                  onMonsterDeath(tgt, entity);
                }
              },
              onPostDamage: (tgt, src, dmg, res) => {
                if (res.finalDamage > 0 && tgt.champion) {
                  onPostDamage?.(tgt, src, dmg.type, Boolean(dmg.isAutoAttack), res.finalDamage);
                }
              },
            });
          }
        } else if (entity.autoAttack) {
          entity.autoAttack.windupRemaining = undefined;
        }
      } else if (!rooted && !monster.isEpicBoss && !isBeyondTether && entity.stats && entity.stats.moveSpeed > 0) {
        if (entity.autoAttack) entity.autoAttack.windupRemaining = undefined;
        // Chase provoked target up to the camp's leash boundary (Vilemaw is stationary and never chases)
        const step = stepPath(
          { x: entity.position.x, z: entity.position.z },
          [{ x: targetChamp.position.x, z: targetChamp.position.z }],
          entity.stats.moveSpeed,
          simDt,
          0.5,
          map
        );
        const clampedPos =
          distance2D(step.nextPos, monster.spawnPosition) > monster.leashRadius
            ? resolveMovementCollision(
                entity.position,
                clampToRange(monster.spawnPosition, step.nextPos, monster.leashRadius),
                0.5,
                map
              )
            : step.nextPos;
        moveEntityTo(entity, clampedPos, map);
      }
    }
  }

  public handleMonsterDeath(
    monsterEntity: GameEntity,
    killer: GameEntity | undefined,
    _world: GameWorld,
    gameTimeSeconds: number,
    eventBus: GameEventBus,
    broadcastChat: (sender: string, text: string) => void
  ): void {
    if (!monsterEntity.monster || monsterEntity.deathState?.isDead) return;

    const campId = monsterEntity.monster.campId;
    const camp = this.camps.get(campId);

    // Remove from active monster entity list
    if (camp) {
      camp.monsterEntityIds = camp.monsterEntityIds.filter((id) => id !== monsterEntity.id);
      if (camp.monsterEntityIds.length === 0) {
        camp.isAlive = false;
        camp.respawnAtGameTime = gameTimeSeconds + camp.def.respawnSeconds;

        if (monsterEntity.monster.isEpicBoss) {
          const killerTeam = killer?.team?.toUpperCase() ?? 'A TEAM';
          broadcastChat(
            'System',
            `👑 VILEMAW HAS BEEN SLAIN BY ${killerTeam}! Primal Harvest & Crest of Crushing Wrath awarded.`
          );
        }
      }
    }

    eventBus.emit('monster:kill', {
      gameTime: gameTimeSeconds,
      victimId: monsterEntity.id,
      killerId: killer?.id ?? 0,
      campId,
      monsterId: monsterEntity.monster.monsterType,
      monsterType: monsterEntity.monster.monsterType,
      monsterLevel: monsterEntity.monster.monsterLevel,
      isEpicBoss: monsterEntity.monster.isEpicBoss,
      position: {
        x: monsterEntity.position?.x ?? 0,
        z: monsterEntity.position?.z ?? 0,
      },
    });

    clearEntityMovementAndCC(monsterEntity);
    monsterEntity.monster.shockwaveWindupRemaining = undefined;
    monsterEntity.deathState = {
      isDead: true,
      respawnAt: 0,
      corpseDespawnRemainingSec: monsterEntity.monster.isEpicBoss ? 1.9 : 1.5,
    };
  }

  private spawnCamp(
    camp: ActiveCampState,
    world: GameWorld,
    nextEntityId: () => number,
    map: MapDefinition
  ): void {
    // Calculate monster level strictly on spawn
    const championLevels = world.entities
      .filter((e: GameEntity) => !!e.champion && !e.deathState?.isDead)
      .map((e: GameEntity) => e.progression?.level ?? 1);

    const monsterLevel = calculateMonsterLevel(championLevels);
    camp.campLevel = monsterLevel;
    camp.isAlive = true;
    camp.monsterEntityIds = [];

    for (const mInfo of camp.def.monsters) {
      const def = MONSTER_DEFINITIONS[mInfo.type];
      const stats = computeMonsterStats(def, monsterLevel);
      const posX = camp.def.position.x + mInfo.offset.x;
      const posZ = camp.def.position.z + mInfo.offset.z;
      const yVisual = computeElevation(posX, posZ, map);

      const entityId = nextEntityId();
      camp.monsterEntityIds.push(entityId);

      const entity: GameEntity = {
        id: entityId,
        position: { x: posX, z: posZ, yVisual },
        velocity: { vx: 0, vz: 0 },
        health: { current: stats.maxHealth, max: stats.maxHealth },
        stats: {
          attackDamage: stats.attackDamage,
          abilityPower: 0,
          armor: stats.armor,
          magicResist: stats.magicResist,
          moveSpeed: stats.moveSpeed,
        },
        team: 'neutral',
        monster: {
          campId: camp.def.id,
          monsterType: def.type,
          monsterLevel,
          baseGoldPayout: stats.goldPayout,
          baseXpPayout: stats.baseXpPayout,
          isEpicBoss: stats.isEpicBoss,
          spawnPosition: { x: posX, z: posZ },
          leashRadius: camp.def.leashRadius,
          patience: 100,
          maxPatience: 100,
          isResetting: false,
        },
        autoAttack: {
          attackRange: stats.attackRangeMeters,
          attackDamage: stats.attackDamage,
          cooldownRemaining: 0,
          attackSpeed: stats.attackSpeed,
          projectileSpeed: stats.projectileSpeedMeters,
          windupDuration: getPureEntityDefinition('monster', def.type).combat.windupDuration,
        },
      };

      world.add(entity);
    }
  }

  public reset(): void {
    this.camps.clear();
  }
}
