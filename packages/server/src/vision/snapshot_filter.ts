import {
  ChampionScoreboardKda,
  EntityAnimationEvent,
  EntitySnapshot,
  GameEntity,
  MeleeHitEffect,
  SnapshotPacket,
  SpellVisualEvent,
} from '@zoonexus/shared';
import { TeamVisibilityView, VisionManager } from './vision_manager';

export interface QueuedSpellEvent {
  event: SpellVisualEvent;
}

function buildBushStatusEffects(
  rawEntity: GameEntity,
  baseStatus: EntitySnapshot['statusEffects'],
  visionManager: VisionManager,
  opposingTeamVis: TeamVisibilityView
): EntitySnapshot['statusEffects'] {
  if (!rawEntity.position || !rawEntity.champion || rawEntity.deathState?.isDead) {
    return baseStatus;
  }

  const isInBush = visionManager.getContainingBushId(rawEntity.position) !== null;
  if (!isInBush) {
    return baseStatus;
  }

  const isRevealedInBush = opposingTeamVis.canSeeEntity(rawEntity);
  return {
    ...(baseStatus ?? {}),
    isInBush: true,
    isRevealedInBush,
  };
}

/**
 * Filters a full EntitySnapshot list down to only what viewerTeam is allowed to see,
 * stripping unseen enemies/monsters, live objective HP in fog, and active altar capture progress.
 */
export function filterEntitiesForTeam(
  allSnapshots: EntitySnapshot[],
  entityById: Map<number, GameEntity>,
  viewerTeam: 'blue' | 'red',
  viewerVis: TeamVisibilityView,
  opposingVis: TeamVisibilityView,
  visionManager: VisionManager
): EntitySnapshot[] {
  const result: EntitySnapshot[] = [];

  for (const snap of allSnapshots) {
    const raw = entityById.get(snap.id);
    if (!raw || !raw.position) continue;

    // 1. Allied entities (units, turrets, projectiles): always visible to own team
    if (snap.team === viewerTeam) {
      const statusEffects = buildBushStatusEffects(
        raw,
        snap.statusEffects,
        visionManager,
        opposingVis
      );
      result.push(statusEffects ? { ...snap, statusEffects } : snap);
      continue;
    }

    const isVisible =
      snap.entityType === 'projectile'
        ? viewerVis.canSeePoint(raw.position)
        : viewerVis.canSeeEntity(raw);

    // 2. Enemy / Neutral static Objectives (Turrets, Inhibitors, Nexus):
    // Keep terrain structure identity while hiding live HP/shield/targeting when fogged
    if (snap.entityType === 'objective') {
      if (isVisible) {
        result.push({ ...snap, isFogged: false });
      } else {
        result.push({
          id: snap.id,
          position: snap.position,
          team: snap.team,
          entityType: 'objective',
          objectiveId: snap.objectiveId,
          isActive: snap.isActive,
          isDead: snap.isDead,
          untargetable: snap.untargetable,
          isFogged: true,
        });
      }
      continue;
    }

    // 3. Neutral Altars: keep crystal state, mask contested progress & CAPTURING state when fogged
    if (snap.entityType === 'altar') {
      if (isVisible) {
        result.push(snap);
      } else {
        result.push({
          ...snap,
          altarState: snap.altarState === 'CAPTURING' ? 'UNLOCKED' : snap.altarState,
          altarProgress: undefined,
          altarCapturingTeam: undefined,
          altarLockoutSec:
            snap.altarState === 'LOCKED_POST_CAPTURE' ? snap.altarLockoutSec : undefined,
        });
      }
      continue;
    }

    // 3.5. Neutral Health Relics: always keep shrine state & timer visible on the map
    if (snap.entityType === 'relic') {
      result.push(snap);
      continue;
    }

    // 4. All dynamic units (enemy champions, minions, projectiles, jungle monsters, deployables):
    if (snap.entityType === 'trap' && snap.isArmed) {
      if (!viewerVis.canTrueSeePoint?.(raw.position)) continue;
    } else if (!isVisible) {
      continue;
    }

    const statusEffects = buildBushStatusEffects(
      raw,
      snap.statusEffects,
      visionManager,
      opposingVis
    );
    result.push(statusEffects ? { ...snap, statusEffects } : snap);
  }

  return result;
}

export function filterMeleeHitsForTeam(
  hits: readonly MeleeHitEffect[],
  viewerVis: TeamVisibilityView
): MeleeHitEffect[] | undefined {
  const visible = hits.filter(
    (hit) =>
      viewerVis.canSeePoint(hit.attackerPos) || viewerVis.canSeePoint(hit.targetPos)
  );
  return visible.length > 0 ? visible : undefined;
}

function isSpellEventVisible(
  evt: SpellVisualEvent,
  viewerVis: TeamVisibilityView
): SpellVisualEvent | null {
  switch (evt.type) {
    case 'ground_aoe_start':
    case 'ground_aoe_detonate':
    case 'dash_impact':
      return viewerVis.canSeePoint(evt.position) ? evt : null;

    case 'charm_applied':
    case 'ignite_applied':
    case 'exhaust_applied':
      return viewerVis.canSeeEntityId(evt.targetId) ? evt : null;

    case 'curseclaw_activated':
    case 'barrier_activated':
    case 'ghost_activated':
      return viewerVis.canSeeEntityId(evt.entityId) ? evt : null;

    case 'smite_impact':
      return viewerVis.canSeeEntityId(evt.targetId) || viewerVis.canSeePoint(evt.position)
        ? evt
        : null;

    case 'heal_cast':
      return viewerVis.canSeeEntityId(evt.casterId) ||
        (evt.targetId !== undefined && viewerVis.canSeeEntityId(evt.targetId))
        ? evt
        : null;

    case 'cleanse_activated':
      return viewerVis.canSeeEntityId(evt.entityId) ||
        (evt.position !== undefined && viewerVis.canSeePoint(evt.position))
        ? evt
        : null;

    case 'flash_blink': {
      const originVis = viewerVis.canSeePoint(evt.origin);
      const destVis = viewerVis.canSeePoint(evt.destination);
      if (!originVis && !destVis) return null;
      return {
        type: 'flash_blink',
        origin: originVis ? evt.origin : evt.destination,
        destination: destVis ? evt.destination : evt.origin,
      };
    }

    case 'item_active_vfx':
      return viewerVis.canSeeEntityId(evt.casterId) ||
        viewerVis.canSeePoint(evt.position) ||
        (evt.targetPosition !== undefined && viewerVis.canSeePoint(evt.targetPosition))
        ? evt
        : null;

    case 'fountain_laser':
      return viewerVis.canSeeEntityId(evt.targetId) ||
        viewerVis.canSeePoint(evt.sourcePos) ||
        viewerVis.canSeePoint(evt.targetPos)
        ? evt
        : null;

    case 'item_chain_lightning':
      return evt.points.some((p) => viewerVis.canSeePoint(p)) ? evt : null;

    case 'item_projectile_volley':
      return viewerVis.canSeePoint(evt.origin) ||
        evt.targets.some((t) => viewerVis.canSeePoint(t))
        ? evt
        : null;

    case 'mana_restore_popup':
      return viewerVis.canSeeEntityId(evt.entityId) || viewerVis.canSeePoint(evt.position)
        ? evt
        : null;

    case 'cone_blast':
      return viewerVis.canSeeEntityId(evt.casterId) || viewerVis.canSeePoint(evt.origin)
        ? evt
        : null;

    case 'zone_start':
      return viewerVis.canSeePoint(evt.position) || viewerVis.canSeeEntityId(evt.casterId)
        ? evt
        : null;

    case 'zone_end':
      return evt;

    case 'tether_update':
      return viewerVis.canSeeEntityId(evt.casterId) || viewerVis.canSeePoint(evt.targetPos)
        ? evt
        : null;

    case 'trap_triggered':
      return viewerVis.canSeePoint(evt.position) || viewerVis.canSeeEntityId(evt.targetId)
        ? evt
        : null;

    case 'projectile_explode':
      return viewerVis.canSeePoint(evt.position) ? evt : null;

    case 'pickup_collected':
      return viewerVis.canSeeEntityId(evt.collectorId) || viewerVis.canSeePoint(evt.position)
        ? evt
        : null;

    case 'self_buff_burst':
      return viewerVis.canSeeEntityId(evt.entityId) || viewerVis.canSeePoint(evt.position)
        ? evt
        : null;

    case 'projectile_flight':
      return viewerVis.canSeePoint(evt.startPos) || viewerVis.canSeePoint(evt.endPos) ? evt : null;
  }
}

export function filterSpellEventsForTeam(
  events: readonly SpellVisualEvent[],
  viewerVis: TeamVisibilityView
): SpellVisualEvent[] | undefined {
  const filtered: SpellVisualEvent[] = [];
  for (const evt of events) {
    const clean = isSpellEventVisible(evt, viewerVis);
    if (clean) filtered.push(clean);
  }
  return filtered.length > 0 ? filtered : undefined;
}

export function filterAnimationEventsForTeam(
  events: readonly EntityAnimationEvent[],
  viewerVis: TeamVisibilityView
): EntityAnimationEvent[] | undefined {
  const visible = events.filter((evt) => viewerVis.canSeeEntityId(evt.entityId));
  return visible.length > 0 ? visible : undefined;
}

/**
 * Builds a zero-leakage SnapshotPacket tailored strictly for viewerTeam.
 */
export function buildTeamSnapshotPacket(
  baseTick: number,
  serverTime: number,
  gameTimeSeconds: number,
  speedMultiplier: number,
  allEntities: EntitySnapshot[],
  entityById: Map<number, GameEntity>,
  allMeleeHits: readonly MeleeHitEffect[],
  allSpellEvents: readonly SpellVisualEvent[],
  viewerTeam: 'blue' | 'red',
  viewerVis: TeamVisibilityView,
  opposingVis: TeamVisibilityView,
  visionManager: VisionManager,
  serverTickMs?: number,
  allAnimationEvents: readonly EntityAnimationEvent[] = []
): SnapshotPacket {
  const scoreboardKda: ChampionScoreboardKda[] = [];
  for (const snap of allEntities) {
    if ((snap.entityType ?? 'champion') !== 'champion' || !snap.championId || snap.isPracticeDummy) {
      continue;
    }
    scoreboardKda.push({
      entityId: snap.id,
      playerId: snap.playerId,
      championId: snap.championId,
      team: snap.team === 'red' ? 'red' : 'blue',
      kills: snap.kills ?? 0,
      deaths: snap.deaths ?? 0,
      assists: snap.assists ?? 0,
    });
  }

  return {
    tick: baseTick,
    serverTime,
    serverTickMs,
    gameTimeSeconds: Math.floor(gameTimeSeconds),
    speedMultiplier,
    entities: filterEntitiesForTeam(
      allEntities,
      entityById,
      viewerTeam,
      viewerVis,
      opposingVis,
      visionManager
    ),
    scoreboardKda: scoreboardKda.length > 0 ? scoreboardKda : undefined,
    meleeHits: filterMeleeHitsForTeam(allMeleeHits, viewerVis),
    spellEvents: filterSpellEventsForTeam(allSpellEvents, viewerVis),
    animationEvents: filterAnimationEventsForTeam(allAnimationEvents, viewerVis),
    revealZones: viewerVis.revealZones.length > 0 ? viewerVis.revealZones : undefined,
  };
}
