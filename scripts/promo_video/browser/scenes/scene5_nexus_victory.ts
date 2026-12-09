import { Mesh, Scene, Vector3 } from '@babylonjs/core';
import { NexusExplosionEffect } from '@client/game/nexus_explosion';
import { HARVEST_VALLEY_MAP } from '@zoonexus/shared';
import { CameraKeyframe, PromoCameraDirector, ShakeBurst } from '../camera_director';
import { PromoVictoryState } from '../hud_mock_bridge';
import { PromoAudioCue, PromoSceneController } from '../../promo_types';
import { SceneActorRig, ScriptedProjectile } from '../scene_actor_rig';

const DURATION_SEC = 4.5;

const RED_NEXUS_POS = HARVEST_VALLEY_MAP.landmarks.find((l) => l.id === 'red_nexus')?.position ?? {
  x: 117.25,
  z: -3.8,
};
const RED_NEXUS_HEIGHT = 3.0;

const IGNATIUS_ID = 501;
const KIKICHA_ID = 502;
const LILY_ID = 503;

const CAMERA_SPLINE: readonly CameraKeyframe[] = [
  { t: 0.0, pos: [97.5, 13.8, -19.5], target: [RED_NEXUS_POS.x, RED_NEXUS_HEIGHT + 1.8, RED_NEXUS_POS.z], fovRad: 0.8 },
  { t: 0.42, pos: [101.5, 11.4, -17.2], target: [RED_NEXUS_POS.x, RED_NEXUS_HEIGHT + 1.6, RED_NEXUS_POS.z], fovRad: 0.78 },
  { t: 1.0, pos: [103.5, 15.6, -21.0], target: [RED_NEXUS_POS.x, RED_NEXUS_HEIGHT + 1.5, RED_NEXUS_POS.z], fovRad: 0.82 },
];

const SHAKES: readonly ShakeBurst[] = [
  { startSec: 1.85, durationSec: 0.75, amplitudeMeters: 0.48 },
];

export function createScene5NexusVictory(
  scene: Scene,
  rig: SceneActorRig,
  camera: PromoCameraDirector,
  objectiveMeshes: Map<string, Mesh[]>,
  onVictoryChange: (victory: PromoVictoryState) => void
): PromoSceneController {
  const firedEvents = new Set<string>();
  let explosion: NexusExplosionEffect | null = null;
  let originalNexusMeshes: Mesh[] = [];

  const ignPos = { x: 111.2, z: -3.2 };
  const kikiPos = { x: 108.4, z: -8.0 };
  const lilyPos = { x: 108.8, z: 2.2 };
  const targetY = RED_NEXUS_HEIGHT + 2.0;

  const projectiles: readonly ScriptedProjectile[] = [
    {
      id: 5001,
      startX: kikiPos.x,
      startY: RED_NEXUS_HEIGHT + 1.4,
      startZ: kikiPos.z,
      endX: RED_NEXUS_POS.x,
      endY: targetY,
      endZ: RED_NEXUS_POS.z,
      startSec: 0.35,
      durationSec: 0.34,
      team: 'blue',
      sourceEntityId: KIKICHA_ID,
      sourceChampionId: 'kikicha',
    },
    {
      id: 5002,
      startX: lilyPos.x,
      startY: RED_NEXUS_HEIGHT + 1.35,
      startZ: lilyPos.z,
      endX: RED_NEXUS_POS.x,
      endY: targetY,
      endZ: RED_NEXUS_POS.z,
      startSec: 0.75,
      durationSec: 0.36,
      team: 'blue',
      spellId: 'lily_q',
      sourceEntityId: LILY_ID,
      sourceChampionId: 'lily',
    },
    {
      id: 5003,
      startX: kikiPos.x,
      startY: RED_NEXUS_HEIGHT + 1.45,
      startZ: kikiPos.z,
      endX: RED_NEXUS_POS.x,
      endY: targetY,
      endZ: RED_NEXUS_POS.z,
      startSec: 1.45,
      durationSec: 0.4,
      team: 'blue',
      spellId: 'kikicha_q',
      sourceEntityId: KIKICHA_ID,
      sourceChampionId: 'kikicha',
      isEmpowered: true,
    },
  ];

  const setNexusMeshesEnabled = (enabled: boolean): void => {
    for (const m of originalNexusMeshes) {
      m.setEnabled(enabled);
    }
  };

  return {
    id: 5,
    durationSec: DURATION_SEC,
    hasHud: false,
    async setup() {
      firedEvents.clear();
      originalNexusMeshes = objectiveMeshes.get('red_nexus') ?? [];
      setNexusMeshesEnabled(true);
      onVictoryChange({ visible: false, winningTeam: 'blue', destroyedNexusTeam: 'red' });

      rig.spawnActor({
        id: IGNATIUS_ID,
        entityType: 'champion',
        championId: 'ignatius',
        team: 'blue',
        x: ignPos.x,
        z: ignPos.z,
        yawRad: Math.atan2(RED_NEXUS_POS.x - ignPos.x, RED_NEXUS_POS.z - ignPos.z),
        maxHealth: 2450,
      });
      rig.spawnActor({
        id: KIKICHA_ID,
        entityType: 'champion',
        championId: 'kikicha',
        team: 'blue',
        x: kikiPos.x,
        z: kikiPos.z,
        yawRad: Math.atan2(RED_NEXUS_POS.x - kikiPos.x, RED_NEXUS_POS.z - kikiPos.z),
        maxHealth: 1420,
      });
      rig.spawnActor({
        id: LILY_ID,
        entityType: 'champion',
        championId: 'lily',
        team: 'blue',
        x: lilyPos.x,
        z: lilyPos.z,
        yawRad: Math.atan2(RED_NEXUS_POS.x - lilyPos.x, RED_NEXUS_POS.z - lilyPos.z),
        maxHealth: 1380,
      });

      rig.spawnActor({
        id: 511,
        entityType: 'minion',
        minionType: 'melee',
        team: 'blue',
        x: 112.0,
        z: -6.5,
        yawRad: Math.PI * 0.38,
        maxHealth: 470,
      });
      rig.spawnActor({
        id: 512,
        entityType: 'minion',
        minionType: 'ranged',
        team: 'blue',
        x: 109.2,
        z: -1.0,
        yawRad: Math.PI * 0.45,
        maxHealth: 290,
      });

      camera.setShakes(SHAKES);
      camera.applySpline(CAMERA_SPLINE, 0, 0);
    },
    step(elapsedSec, dtSec) {
      const u = Math.max(0, Math.min(1, elapsedSec / DURATION_SEC));
      const fireOnce = (key: string, fn: () => void): void => {
        if (firedEvents.has(key)) return;
        firedEvents.add(key);
        fn();
      };

      if (elapsedSec >= 0.3) {
        fireOnce('k_aa', () => rig.triggerAnimation(KIKICHA_ID, 'attack'));
      }
      if (elapsedSec >= 0.55) {
        fireOnce('i_atk1', () => rig.triggerAnimation(IGNATIUS_ID, 'attack'));
      }
      if (elapsedSec >= 0.72) {
        fireOnce('l_q', () => rig.triggerAnimation(LILY_ID, 'cast_q'));
      }
      if (elapsedSec >= 1.15) {
        fireOnce('i_atk2', () => rig.triggerAnimation(IGNATIUS_ID, 'attack'));
      }
      if (elapsedSec >= 1.42) {
        fireOnce('k_q_lethal', () => rig.triggerAnimation(KIKICHA_ID, 'cast_q'));
      }
      if (elapsedSec >= 1.85) {
        fireOnce('nexus_boom', () => {
          setNexusMeshesEnabled(false);
          explosion = new NexusExplosionEffect(
            scene,
            new Vector3(RED_NEXUS_POS.x, RED_NEXUS_HEIGHT, RED_NEXUS_POS.z),
            'red'
          );
          rig.dispatchSpellVfx({
            type: 'projectile_explode',
            spellId: 'lily_r',
            position: { x: RED_NEXUS_POS.x, yVisual: RED_NEXUS_HEIGHT + 1.0, z: RED_NEXUS_POS.z },
            radius: 6.5,
          });
        });
      }
      if (elapsedSec >= 3.05) {
        fireOnce('victory_banner', () => {
          onVictoryChange({ visible: true, winningTeam: 'blue', destroyedNexusTeam: 'red' });
        });
      }

      rig.stepProjectiles(projectiles, elapsedSec);
      camera.applySpline(CAMERA_SPLINE, u, elapsedSec);
      rig.flushRenderers(dtSec);
    },
    getAudioCues(): readonly PromoAudioCue[] {
      return [
        { asset: 'audio/champions/kikicha/sfx/sfx_kikicha_aa_cast.mp3', atSec: 0.35, volume: 0.75 },
        { asset: 'audio/champions/lily/sfx/sfx_lily_q_cast.mp3', atSec: 0.75, volume: 0.8 },
        { asset: 'audio/champions/kikicha/sfx/sfx_kikicha_q_cast.mp3', atSec: 1.45, volume: 0.85 },
        { asset: 'audio/structures/sfx_obj_nexus_explode.mp3', atSec: 1.85, volume: 1.0 },
        { asset: 'audio/announcer/ann_victory.mp3', atSec: 3.1, volume: 1.0 },
      ];
    },
    dispose() {
      onVictoryChange({ visible: false, winningTeam: 'blue', destroyedNexusTeam: 'red' });
      explosion?.dispose();
      explosion = null;
      setNexusMeshesEnabled(true);
      rig.clear();
    },
  };
}
