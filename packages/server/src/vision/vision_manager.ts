import {
  ATTACK_REVEAL_DURATION_SECONDS,
  ATTACK_REVEAL_RADIUS_METERS,
  GameEntity,
  GameWorld,
  MapDefinition,
  Vector2D,
  VisionMapIndex,
  VisionObserver,
  VisionRevealZone,
  buildVisionMapIndex,
  findContainingBushId,
  getEntityMetricsForEntity,
  isPointTrueSeenByTeam,
  isPointVisibleToTeam,
} from '@zoonexus/shared';

type PlayerTeam = 'blue' | 'red';

interface TimedRevealZone extends VisionRevealZone {
  sourceEntityId: number;
  expiresAtSimSec: number;
}

export interface TeamVisibilityView {
  team: PlayerTeam;
  observers: VisionObserver[];
  revealZones: VisionRevealZone[];
  canSeePoint(point: Vector2D): boolean;
  canTrueSeePoint?(point: Vector2D): boolean;
  canSeeEntity(entity: GameEntity): boolean;
  canSeeEntityId(entityId: number): boolean;
}

function isPlayerTeam(team: string | undefined): team is PlayerTeam {
  return team === 'blue' || team === 'red';
}

function setEntityRevealUntil(entity: GameEntity, viewerTeam: PlayerTeam, untilSimSec: number): void {
  const existing = entity.revealState ?? { blueUntilSimSec: 0, redUntilSimSec: 0 };
  if (viewerTeam === 'blue') {
    existing.blueUntilSimSec = Math.max(existing.blueUntilSimSec, untilSimSec);
  } else {
    existing.redUntilSimSec = Math.max(existing.redUntilSimSec, untilSimSec);
  }
  entity.revealState = existing;
}

function getEntityRevealUntil(entity: GameEntity, viewerTeam: PlayerTeam): number {
  if (!entity.revealState) return 0;
  return viewerTeam === 'blue'
    ? entity.revealState.blueUntilSimSec
    : entity.revealState.redUntilSimSec;
}

/**
 * Authoritative server visibility & stealth manager.
 * Evaluates team line-of-sight unions, bush invisibility, turret true sight,
 * and temporary reveals triggered when attacking from fog or brush.
 */
export class VisionManager {
  private readonly index: VisionMapIndex;
  private readonly revealZonesByTeam: Record<PlayerTeam, Map<number, TimedRevealZone>> = {
    blue: new Map(),
    red: new Map(),
  };

  constructor(map: MapDefinition) {
    this.index = buildVisionMapIndex(map);
  }

  public getMapIndex(): VisionMapIndex {
    return this.index;
  }

  public reset(): void {
    this.revealZonesByTeam.blue.clear();
    this.revealZonesByTeam.red.clear();
  }

  public pruneExpired(gameTimeSeconds: number): void {
    for (const zones of [this.revealZonesByTeam.blue, this.revealZonesByTeam.red]) {
      for (const [id, zone] of zones.entries()) {
        if (zone.expiresAtSimSec <= gameTimeSeconds) {
          zones.delete(id);
        }
      }
    }
  }

  /**
   * Reveals an attacker (and any allies sharing the attacker's bush) to the opposing
   * player team for ATTACK_REVEAL_DURATION_SECONDS when attacking an enemy team unit.
   */
  public recordAttackReveal(
    attacker: GameEntity,
    victim: GameEntity,
    world: GameWorld,
    gameTimeSeconds: number
  ): void {
    if (!attacker.position || !isPlayerTeam(attacker.team) || !isPlayerTeam(victim.team)) {
      return;
    }
    if (attacker.team === victim.team) return;

    const viewerTeam: PlayerTeam = attacker.team === 'blue' ? 'red' : 'blue';
    const untilSimSec = gameTimeSeconds + ATTACK_REVEAL_DURATION_SECONDS;

    setEntityRevealUntil(attacker, viewerTeam, untilSimSec);

    this.revealZonesByTeam[viewerTeam].set(attacker.id, {
      sourceEntityId: attacker.id,
      x: attacker.position.x,
      z: attacker.position.z,
      radius: ATTACK_REVEAL_RADIUS_METERS,
      expiresAtSimSec: untilSimSec,
    });

    // LoL rule: attacking from inside a bush reveals all allied units inside that same bush
    const attackerBushId = findContainingBushId(this.index, attacker.position);
    if (!attackerBushId) return;

    for (const ally of world.entities) {
      if (
        ally.id !== attacker.id &&
        ally.team === attacker.team &&
        ally.position &&
        !ally.deathState?.isDead &&
        !ally.projectile &&
        !ally.delayedAoEState
      ) {
        if (findContainingBushId(this.index, ally.position) === attackerBushId) {
          setEntityRevealUntil(ally, viewerTeam, untilSimSec);
        }
      }
    }
  }

  public collectTeamObservers(world: GameWorld, team: PlayerTeam): VisionObserver[] {
    const observers: VisionObserver[] = [];

    for (const entity of world.entities) {
      if (!entity.position || entity.team !== team) continue;
      if (entity.deathState?.isDead) continue;
      if (
        entity.projectile ||
        entity.delayedAoEState ||
        entity.deployableState ||
        entity.persistentZoneState ||
        entity.altarState ||
        entity.relicState ||
        entity.monster
      ) {
        continue;
      }
      if (entity.champion?.isPracticeDummy) continue;
      if (entity.objectiveState?.destroyed) {
        continue;
      }

      const metrics = getEntityMetricsForEntity(entity);
      if (metrics.visionRadius <= 0 && metrics.trueSightRadius <= 0) continue;

      const pos = { x: entity.position.x, z: entity.position.z };
      observers.push({
        position: pos,
        visionRadius: metrics.visionRadius,
        trueSightRadius: metrics.trueSightRadius > 0 ? metrics.trueSightRadius : undefined,
        observerBushId: findContainingBushId(this.index, pos),
      });
    }

    return observers;
  }

  public computeTeamVisibility(
    world: GameWorld,
    team: PlayerTeam,
    gameTimeSeconds: number,
    precomputedEntityById?: ReadonlyMap<number, GameEntity>
  ): TeamVisibilityView {
    const observers = this.collectTeamObservers(world, team);
    const activeZones: VisionRevealZone[] = [];

    for (const zone of this.revealZonesByTeam[team].values()) {
      if (zone.expiresAtSimSec > gameTimeSeconds) {
        activeZones.push({ x: zone.x, z: zone.z, radius: zone.radius });
      }
    }

    let entityById: ReadonlyMap<number, GameEntity>;
    if (precomputedEntityById) {
      entityById = precomputedEntityById;
    } else {
      const map = new Map<number, GameEntity>();
      for (const entity of world.entities) {
        map.set(entity.id, entity);
      }
      entityById = map;
    }

    const visibilityCache = new Map<number, boolean>();

    const canSeePoint = (point: Vector2D): boolean =>
      isPointVisibleToTeam(this.index, observers, activeZones, point);

    const canTrueSeePoint = (point: Vector2D): boolean =>
      isPointTrueSeenByTeam(this.index, observers, point);

    const canSeeEntity = (entity: GameEntity): boolean => {
      const cached = visibilityCache.get(entity.id);
      if (cached !== undefined) return cached;

      let visible = false;
      if (entity.position) {
        if (entity.team === team) {
          visible = true;
        } else if (getEntityRevealUntil(entity, team) > gameTimeSeconds) {
          visible = true;
        } else {
          visible = canSeePoint(entity.position);
        }
      }

      visibilityCache.set(entity.id, visible);
      return visible;
    };

    const canSeeEntityId = (entityId: number): boolean => {
      const entity = entityById.get(entityId);
      return entity ? canSeeEntity(entity) : false;
    };

    return {
      team,
      observers,
      revealZones: activeZones,
      canSeePoint,
      canTrueSeePoint,
      canSeeEntity,
      canSeeEntityId,
    };
  }

  public getContainingBushId(pos: Vector2D): string | null {
    return findContainingBushId(this.index, pos);
  }
}
