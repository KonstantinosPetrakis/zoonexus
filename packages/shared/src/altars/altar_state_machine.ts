import {
  ALTAR_ABANDON_DECAY_RATE,
  ALTAR_ABANDON_GRACE_SECONDS,
  ALTAR_LOCKOUT_DURATION_SECONDS,
  ALTAR_UNLOCK_TIME_SECONDS,
  AltarData,
  AltarDefinition,
  getCaptureRate,
} from './types';
import { AltarCapturedEvent } from '../events/game_events';

export function createInitialAltar(def: AltarDefinition): AltarData {
  return {
    id: def.id,
    name: def.name,
    position: { x: def.position.x, z: def.position.z },
    radius: def.radius,
    state: 'LOCKED_PRE_MATCH',
    controllingTeam: def.initialTeam,
    capturingTeam: null,
    captureProgress: 0,
    lockoutRemainingSec: 0,
    abandonElapsedSec: 0,
  };
}

export interface AltarChampionPresence {
  id: number;
  team: 'blue' | 'red';
  isDead: boolean;
}

export interface AltarStepResult {
  capturedEvent?: AltarCapturedEvent;
  unlockedEvent?: boolean;
}

/**
 * Steps the altar state machine for delta time dt.
 */
export function stepAltar(
  altar: AltarData,
  presentChampions: AltarChampionPresence[],
  dt: number,
  gameTimeSeconds: number
): AltarStepResult {
  const result: AltarStepResult = {};

  // 1. Check pre-match lock (unlocks at 3:00 / 180s)
  if (altar.state === 'LOCKED_PRE_MATCH') {
    if (gameTimeSeconds >= ALTAR_UNLOCK_TIME_SECONDS) {
      altar.state = 'UNLOCKED';
      altar.lockoutRemainingSec = 0;
      result.unlockedEvent = true;
    } else {
      return result;
    }
  }

  // 2. Check post-capture lockout (90 seconds)
  if (altar.state === 'LOCKED_POST_CAPTURE') {
    altar.lockoutRemainingSec = Math.max(0, altar.lockoutRemainingSec - dt);
    if (altar.lockoutRemainingSec <= 0) {
      altar.state = 'UNLOCKED';
      result.unlockedEvent = true;
    }
    return result;
  }

  // 3. Evaluate presence of active (alive) champions
  const aliveChamps = presentChampions.filter((c) => !c.isDead);
  let blueCount = 0;
  let redCount = 0;
  const blueIds: number[] = [];
  const redIds: number[] = [];

  for (const c of aliveChamps) {
    if (c.team === 'blue') {
      blueCount++;
      blueIds.push(c.id);
    } else if (c.team === 'red') {
      redCount++;
      redIds.push(c.id);
    }
  }

  // If tied (0v0, 1v1, 2v2, 3v3)
  if (blueCount === redCount) {
    if (blueCount > 0) {
      altar.state = 'CAPTURING';
      altar.abandonElapsedSec = 0;
    } else {
      altar.state = 'UNLOCKED';
      const prevAbandoned = altar.abandonElapsedSec ?? 0;
      const nextAbandoned = prevAbandoned + dt;
      altar.abandonElapsedSec = nextAbandoned;
      const decayDt = Math.max(0, nextAbandoned - Math.max(prevAbandoned, ALTAR_ABANDON_GRACE_SECONDS));

      if (decayDt > 0) {
        if (altar.controllingTeam === 'neutral' && altar.captureProgress > 0) {
          altar.captureProgress = Math.max(0, altar.captureProgress - ALTAR_ABANDON_DECAY_RATE * decayDt);
        } else if (altar.controllingTeam !== 'neutral' && altar.captureProgress < 1.0) {
          altar.captureProgress = Math.min(1.0, altar.captureProgress + ALTAR_ABANDON_DECAY_RATE * decayDt);
        }
      }

      const isRestingNeutral = altar.controllingTeam === 'neutral' && altar.captureProgress <= 0;
      const isRestingControlled = altar.controllingTeam !== 'neutral' && altar.captureProgress >= 1.0;
      if (isRestingNeutral || isRestingControlled) {
        altar.capturingTeam = null;
      }
    }
    return result;
  }

  altar.abandonElapsedSec = 0;
  altar.state = 'CAPTURING';
  const advTeam: 'blue' | 'red' = blueCount > redCount ? 'blue' : 'red';
  const netAdv = Math.abs(blueCount - redCount);
  const captureRate = getCaptureRate(netAdv);
  const progressDelta = captureRate * dt;

  // Case A: Altar is controlled by the enemy team -> Neutralize first
  if (altar.controllingTeam !== 'neutral' && altar.controllingTeam !== advTeam) {
    altar.capturingTeam = advTeam;
    altar.captureProgress -= progressDelta;
    if (altar.captureProgress <= 0) {
      const leftover = Math.abs(altar.captureProgress);
      altar.controllingTeam = 'neutral';
      altar.capturingTeam = advTeam;
      altar.captureProgress = Math.min(1.0, leftover);
    }
    return result;
  }

  // Case B: Altar is already controlled by advancing team -> Defending/restoring control
  if (altar.controllingTeam === advTeam) {
    altar.captureProgress = Math.min(1.0, altar.captureProgress + progressDelta);
    if (altar.captureProgress >= 1.0) {
      altar.state = 'UNLOCKED';
      altar.capturingTeam = null;
    } else {
      altar.capturingTeam = advTeam;
    }
    return result;
  }

  // Case C: Altar is neutral -> Progress towards capturing
  if (altar.controllingTeam === 'neutral') {
    if (altar.capturingTeam === null || altar.capturingTeam === advTeam) {
      altar.capturingTeam = advTeam;
      altar.captureProgress += progressDelta;

      if (altar.captureProgress >= 1.0) {
        // Altar captured!
        altar.controllingTeam = advTeam;
        altar.capturingTeam = null;
        altar.captureProgress = 1.0;
        altar.state = 'LOCKED_POST_CAPTURE';
        altar.lockoutRemainingSec = ALTAR_LOCKOUT_DURATION_SECONDS;

        result.capturedEvent = {
          gameTime: gameTimeSeconds,
          altarId: altar.id,
          capturedByTeam: advTeam,
          previousTeam: 'neutral',
          contributingChampionIds: advTeam === 'blue' ? blueIds : redIds,
        };
      }
    } else {
      // Reversing enemy partial capture on neutral altar
      altar.captureProgress -= progressDelta;
      if (altar.captureProgress <= 0) {
        const leftover = Math.abs(altar.captureProgress);
        altar.capturingTeam = advTeam;
        altar.captureProgress = leftover;
      }
    }
  }

  return result;
}
