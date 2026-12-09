import {
  RELIC_INITIAL_SPAWN_SECONDS,
  RELIC_RESPAWN_SECONDS,
  RelicData,
  RelicDefinition,
} from './types';

export function createInitialRelic(def: RelicDefinition): RelicData {
  return {
    id: def.id,
    name: def.name,
    position: { x: def.position.x, z: def.position.z },
    pickupRadius: def.pickupRadius,
    state: 'UNSPAWNED',
    respawnRemainingSec: RELIC_INITIAL_SPAWN_SECONDS,
  };
}

export interface RelicChampionPresence {
  id: number;
  team: 'blue' | 'red';
  isDead: boolean;
  healthRatio: number;
  distanceMeters: number;
}

export interface RelicPickedUpEvent {
  gameTime: number;
  relicId: string;
  recipientId: number;
  recipientTeam: 'blue' | 'red';
}

export interface RelicStepResult {
  spawnedEvent?: boolean;
  pickedUpEvent?: RelicPickedUpEvent;
}

/**
 * Steps the health relic state machine for delta time dt.
 */
export function stepRelic(
  relic: RelicData,
  presentChampions: readonly RelicChampionPresence[],
  dt: number,
  gameTimeSeconds: number
): RelicStepResult {
  const result: RelicStepResult = {};

  if (relic.state === 'UNSPAWNED') {
    relic.respawnRemainingSec = Math.max(0, RELIC_INITIAL_SPAWN_SECONDS - gameTimeSeconds);
    if (gameTimeSeconds >= RELIC_INITIAL_SPAWN_SECONDS) {
      relic.state = 'AVAILABLE';
      relic.respawnRemainingSec = 0;
      result.spawnedEvent = true;
    } else {
      return result;
    }
  }

  if (relic.state === 'ON_COOLDOWN') {
    relic.respawnRemainingSec = Math.max(0, relic.respawnRemainingSec - dt);
    if (relic.respawnRemainingSec <= 0) {
      relic.state = 'AVAILABLE';
      relic.respawnRemainingSec = 0;
      result.spawnedEvent = true;
    } else {
      return result;
    }
  }

  if (relic.state === 'AVAILABLE') {
    const eligible = presentChampions.filter((c) => !c.isDead);
    if (eligible.length === 0) return result;

    // Prioritize most injured champion; tie-break by closest to relic center
    let recipient = eligible[0]!;
    for (let i = 1; i < eligible.length; i++) {
      const candidate = eligible[i]!;
      if (
        candidate.healthRatio < recipient.healthRatio ||
        (candidate.healthRatio === recipient.healthRatio &&
          candidate.distanceMeters < recipient.distanceMeters)
      ) {
        recipient = candidate;
      }
    }

    relic.state = 'ON_COOLDOWN';
    relic.respawnRemainingSec = RELIC_RESPAWN_SECONDS;
    result.pickedUpEvent = {
      gameTime: gameTimeSeconds,
      relicId: relic.id,
      recipientId: recipient.id,
      recipientTeam: recipient.team,
    };
  }

  return result;
}
