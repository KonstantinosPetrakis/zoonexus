import { AltarRenderer } from '@client/game/altar_renderer';
import { RelicRenderer } from '@client/game/relic_renderer';
import { BushRustleController } from '@client/game/shaders/bush_rustle_shader';
import {
  buildVisionMapIndex,
  HARVEST_VALLEY_ALTARS,
  HARVEST_VALLEY_MAP,
  RELIC_INITIAL_SPAWN_SECONDS,
  VisionMapIndex,
} from '@zoonexus/shared';
import { PromoCameraDirector } from '../camera_director';
import { PromoAudioCue, PromoSceneController } from '../../promo_types';
import { SceneActorRig } from '../scene_actor_rig';

const DURATION_SEC = 7.5;

// High top-down drone corridor flying well above jungle walls (constant 22m elevation)
// moving at uniform linear speed from West (Blue) Altar across Center River/Relic/Meteor to East (Red) Altar.
const CAM_START = { x: -59.5, z: -27.5 };
const CAM_END = { x: 59.0, z: -27.8 };
const LOOK_START = { x: -59.5, z: -18.5 };
const LOOK_END = { x: 59.0, z: -19.2 };

function lerp(a: number, b: number, u: number): number {
  return a + (b - a) * u;
}

export function createScene2RiverAltars(
  rig: SceneActorRig,
  camera: PromoCameraDirector,
  altarRenderer: AltarRenderer,
  relicRenderer: RelicRenderer,
  bushRustleController: BushRustleController
): PromoSceneController {
  const westAltar = HARVEST_VALLEY_ALTARS.altar_west!;
  const eastAltar = HARVEST_VALLEY_ALTARS.altar_east!;
  const lilyId = 201;
  let visionIndex: VisionMapIndex | null = null;

  return {
    id: 2,
    durationSec: DURATION_SEC,
    hasHud: false,
    async setup() {
      visionIndex = buildVisionMapIndex(HARVEST_VALLEY_MAP);
      const gameTime = RELIC_INITIAL_SPAWN_SECONDS + 180;
      altarRenderer.syncAltar(
        {
          id: 901,
          entityType: 'altar',
          team: 'blue',
          altarId: 'altar_west',
          altarRadius: westAltar.radius,
          altarState: 'LOCKED_POST_CAPTURE',
          controllingTeam: 'blue',
          altarProgress: 1,
          altarLockoutSec: 32,
          position: { x: westAltar.position.x, yVisual: 0, z: westAltar.position.z },
        },
        gameTime
      );
      altarRenderer.syncAltar(
        {
          id: 902,
          entityType: 'altar',
          team: 'red',
          altarId: 'altar_east',
          altarRadius: eastAltar.radius,
          altarState: 'LOCKED_POST_CAPTURE',
          controllingTeam: 'red',
          altarProgress: 1,
          altarLockoutSec: 28,
          position: { x: eastAltar.position.x, yVisual: 0, z: eastAltar.position.z },
        },
        gameTime
      );
      relicRenderer.syncRelic(
        {
          id: 903,
          entityType: 'relic',
          team: 'neutral',
          relicState: 'AVAILABLE',
          relicRadius: 3.4,
          position: { x: -0.34, yVisual: 0, z: -19.5 },
        },
        gameTime
      );

      // Ambient champion hopping near river brush for natural foliage movement
      rig.spawnActor({
        id: lilyId,
        entityType: 'champion',
        championId: 'lily',
        team: 'blue',
        x: -24.0,
        z: -15.5,
        yawRad: Math.PI * 0.45,
        maxHealth: 1380,
      });
      rig.setLocomotionOverride(lilyId, 'move_hop');

      camera.setShakes([]);
      this.step(0, 0.016);
    },
    step(elapsedSec, dtSec) {
      const u = Math.max(0, Math.min(1, elapsedSec / DURATION_SEC));
      const camX = lerp(CAM_START.x, CAM_END.x, u);
      const camZ = lerp(CAM_START.z, CAM_END.z, u);
      const lookX = lerp(LOOK_START.x, LOOK_END.x, u);
      const lookZ = lerp(LOOK_START.z, LOOK_END.z, u);

      const camY = 22.0;
      const targetY = 0.6;

      camera.setPose([camX, camY, camZ], [lookX, targetY, lookZ], 0.78, elapsedSec);

      const lilyX = -24.0 + u * 28.0;
      const lilyZ = -15.2 + Math.sin(u * Math.PI) * 2.5;
      rig.setActorPose(lilyId, lilyX, lilyZ, Math.PI * 0.45, true, 1.05);

      altarRenderer.update(dtSec);
      relicRenderer.update(dtSec);
      bushRustleController.update(dtSec, visionIndex, rig.entities);
      rig.flushRenderers(dtSec);
    },
    getAudioCues(): readonly PromoAudioCue[] {
      return [
        { asset: 'audio/core/sfx_fountain_heal.mp3', atSec: 3.6, volume: 0.45 },
      ];
    },
    dispose() {
      altarRenderer.pruneMissing(new Set());
      relicRenderer.pruneMissing(new Set());
      rig.clear();
    },
  };
}
