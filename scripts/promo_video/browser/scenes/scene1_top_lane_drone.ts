import { VILEMAW_IDLE_YAW_RAD } from '@client/game/entity_sync_manager';
import { HARVEST_VALLEY_CAMPS } from '@zoonexus/shared';
import { CameraKeyframe, PromoCameraDirector } from '../camera_director';
import { PromoAudioCue, PromoSceneController } from '../../promo_types';
import { SceneActorRig } from '../scene_actor_rig';

const DURATION_SEC = 5.0;

const CAMERA_SPLINE: readonly CameraKeyframe[] = [
  { t: 0.0, pos: [-164.0, 26.5, -15.5], target: [-118.0, 3.0, 2.0], fovRad: 0.78 },
  { t: 0.25, pos: [-144.0, 21.0, 24.0], target: [-112.0, 2.5, 48.0], fovRad: 0.78 },
  { t: 0.56, pos: [-96.0, 15.5, 42.0], target: [-62.0, 1.0, 48.0], fovRad: 0.76 },
  { t: 0.82, pos: [-26.0, 13.5, 34.0], target: [-2.0, 1.5, 48.0], fovRad: 0.78 },
  { t: 1.0, pos: [3.2, 12.2, 42.5], target: [2.45, 1.8, 55.21], fovRad: 0.76 },
];

interface MarchingMinion {
  id: number;
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  yaw: number;
}

const MARCHING_MINIONS: readonly MarchingMinion[] = [
  { id: 101, startX: -124.5, startZ: 52.0, endX: -82.0, endZ: 49.6, yaw: Math.PI * 0.48 },
  { id: 102, startX: -127.0, startZ: 54.5, endX: -84.5, endZ: 51.8, yaw: Math.PI * 0.48 },
  { id: 103, startX: -131.5, startZ: 52.8, endX: -89.0, endZ: 50.4, yaw: Math.PI * 0.48 },
  { id: 104, startX: -135.0, startZ: 51.0, endX: -92.5, endZ: 48.8, yaw: Math.PI * 0.48 },
];

export function createScene1TopLaneDrone(
  rig: SceneActorRig,
  camera: PromoCameraDirector
): PromoSceneController {
  const bossCamp = HARVEST_VALLEY_CAMPS.boss_vilemaw;
  const bossId = 199;
  let triggeredRoar = false;

  return {
    id: 1,
    durationSec: DURATION_SEC,
    hasHud: false,
    async setup() {
      triggeredRoar = false;
      rig.spawnActor({
        id: 101,
        entityType: 'minion',
        minionType: 'melee',
        team: 'blue',
        x: MARCHING_MINIONS[0]!.startX,
        z: MARCHING_MINIONS[0]!.startZ,
        yawRad: MARCHING_MINIONS[0]!.yaw,
        maxHealth: 470,
      });
      rig.spawnActor({
        id: 102,
        entityType: 'minion',
        minionType: 'melee',
        team: 'blue',
        x: MARCHING_MINIONS[1]!.startX,
        z: MARCHING_MINIONS[1]!.startZ,
        yawRad: MARCHING_MINIONS[1]!.yaw,
        maxHealth: 470,
      });
      rig.spawnActor({
        id: 103,
        entityType: 'minion',
        minionType: 'ranged',
        team: 'blue',
        x: MARCHING_MINIONS[2]!.startX,
        z: MARCHING_MINIONS[2]!.startZ,
        yawRad: MARCHING_MINIONS[2]!.yaw,
        maxHealth: 290,
      });
      rig.spawnActor({
        id: 104,
        entityType: 'minion',
        minionType: 'siege',
        team: 'blue',
        x: MARCHING_MINIONS[3]!.startX,
        z: MARCHING_MINIONS[3]!.startZ,
        yawRad: MARCHING_MINIONS[3]!.yaw,
        maxHealth: 850,
      });

      rig.spawnActor({
        id: bossId,
        entityType: 'monster',
        monsterType: 'vilemaw',
        team: 'neutral',
        x: bossCamp?.position.x ?? 2.45,
        z: bossCamp?.position.z ?? 55.21,
        yawRad: VILEMAW_IDLE_YAW_RAD,
        maxHealth: 12000,
      });

      camera.setShakes([]);
      camera.applySpline(CAMERA_SPLINE, 0, 0);
    },
    step(elapsedSec, dtSec) {
      const u = Math.max(0, Math.min(1, elapsedSec / DURATION_SEC));
      const easedU = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;

      for (const m of MARCHING_MINIONS) {
        const x = m.startX + (m.endX - m.startX) * u;
        const z = m.startZ + (m.endZ - m.startZ) * u;
        rig.setActorPose(m.id, x, z, m.yaw, true, 1.1);
      }

      if (!triggeredRoar && elapsedSec >= 4.05) {
        triggeredRoar = true;
        rig.triggerAnimation(bossId, 'aggro');
      }

      camera.applySpline(CAMERA_SPLINE, easedU, elapsedSec);
      rig.flushRenderers(dtSec);
    },
    getAudioCues(): readonly PromoAudioCue[] {
      return [
        { asset: 'audio/announcer/ann_welcome.mp3', atSec: 0.25, volume: 0.7 },
        { asset: 'audio/monsters/boss/sfx_boss_bramblehorn_aggro.mp3', atSec: 4.05, volume: 0.85 },
      ];
    },
    dispose() {
      rig.clear();
    },
  };
}
