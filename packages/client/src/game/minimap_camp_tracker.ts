import {
  JungleCampDefinition,
  HARVEST_VALLEY_CAMPS,
  distance2D,
} from '@zoonexus/shared';
import { MinimapCampMarkerState, MinimapEntityMarker } from './minimap_types';

interface TrackedCampEntry {
  def: JungleCampDefinition;
  status: 'unspawned' | 'alive' | 'cleared';
  respawnAtGameTime: number;
}

/**
 * Tracks client-side jungle camp visibility memory without leaking server state:
 * camp cleared status only updates when allied vision directly observes the camp center empty.
 */
export class MinimapCampTracker {
  private readonly camps = new Map<string, TrackedCampEntry>();
  private lastGameTimeSeconds = 0;

  constructor(
    private readonly definitions: Record<string, JungleCampDefinition> = HARVEST_VALLEY_CAMPS
  ) {
    this.reset();
  }

  public reset(): void {
    this.camps.clear();
    for (const def of Object.values(this.definitions)) {
      this.camps.set(def.id, {
        def,
        status: 'unspawned',
        respawnAtGameTime: def.initialSpawnSeconds,
      });
    }
    this.lastGameTimeSeconds = 0;
  }

  public update(
    gameTimeSeconds: number,
    entities: readonly MinimapEntityMarker[],
    isPointVisible: (x: number, z: number) => boolean
  ): MinimapCampMarkerState[] {
    if (gameTimeSeconds + 2 < this.lastGameTimeSeconds) {
      this.reset();
    }
    this.lastGameTimeSeconds = gameTimeSeconds;

    const liveMonsters = entities.filter((e) => e.entityType === 'monster' && !e.isDead);
    const results: MinimapCampMarkerState[] = [];

    for (const entry of this.camps.values()) {
      const { def } = entry;
      const sightRange = def.leashRadius + 3.0;
      const hasVisibleMonsters = liveMonsters.some(
        (m) => distance2D(def.position, m) <= sightRange
      );

      if (gameTimeSeconds < def.initialSpawnSeconds) {
        entry.status = 'unspawned';
        entry.respawnAtGameTime = def.initialSpawnSeconds;
      } else if (hasVisibleMonsters) {
        entry.status = 'alive';
      } else if (entry.status === 'unspawned') {
        entry.status = 'alive';
      } else if (entry.status === 'cleared' && gameTimeSeconds >= entry.respawnAtGameTime) {
        entry.status = 'alive';
      }

      if (
        entry.status === 'alive' &&
        !hasVisibleMonsters &&
        gameTimeSeconds >= def.initialSpawnSeconds &&
        isPointVisible(def.position.x, def.position.z)
      ) {
        entry.status = 'cleared';
        entry.respawnAtGameTime = gameTimeSeconds + def.respawnSeconds;
      }

      results.push({
        campId: def.id,
        x: def.position.x,
        z: def.position.z,
        isBoss: def.id === 'boss_vilemaw' || def.monsters.some((m) => m.type === 'vilemaw'),
        status: entry.status,
        hasVisibleMonsters,
        respawnRemainingSec:
          entry.status === 'alive' ? 0 : Math.max(0, entry.respawnAtGameTime - gameTimeSeconds),
      });
    }

    return results;
  }
}
