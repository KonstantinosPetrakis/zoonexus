import { HARVEST_VALLEY_CAMPS } from '@zoonexus/shared';
import { CameraKeyframe, computeGroundY, PromoCameraDirector, ShakeBurst } from '../camera_director';
import { PromoAudioCue, PromoSceneController } from '../../promo_types';
import { SceneActorRig, ScriptedProjectile } from '../scene_actor_rig';

const DURATION_SEC = 5.5;

const BOSS_ID = 401;
const IGNATIUS_ID = 402;
const LILY_ID = 403;
const KIKICHA_ID = 404;

const BOSS_POS = HARVEST_VALLEY_CAMPS.boss_vilemaw?.position ?? { x: 2.45, z: 55.21 };

const CAMERA_SPLINE: readonly CameraKeyframe[] = [
  { t: 0.0, pos: [-7.5, 14.5, 43.0], target: [BOSS_POS.x, 1.8, 53.5], fovRad: 0.78 },
  { t: 0.4, pos: [1.5, 15.2, 42.2], target: [2.2, 1.6, 53.2], fovRad: 0.78 },
  { t: 1.0, pos: [9.5, 13.8, 44.5], target: [2.4, 1.8, 53.5], fovRad: 0.78 },
];

const SHAKES: readonly ShakeBurst[] = [
  { startSec: 2.58, durationSec: 0.32, amplitudeMeters: 0.26 },
  { startSec: 3.72, durationSec: 0.55, amplitudeMeters: 0.42 },
];

export function createScene4BossFight(
  rig: SceneActorRig,
  camera: PromoCameraDirector
): PromoSceneController {
  const firedEvents = new Set<string>();
  const bossY = computeGroundY(BOSS_POS.x, BOSS_POS.z);

  const ignPos = { x: 2.2, z: 51.8 };
  const lilyPos = { x: -2.8, z: 51.4 };
  const kikiPos = { x: 6.9, z: 51.2 };

  const projectiles: readonly ScriptedProjectile[] = [
    {
      id: 4001,
      startX: lilyPos.x,
      startY: bossY + 1.35,
      startZ: lilyPos.z,
      endX: BOSS_POS.x,
      endY: bossY + 2.2,
      endZ: BOSS_POS.z,
      startSec: 0.65,
      durationSec: 0.34,
      team: 'blue',
      sourceEntityId: LILY_ID,
      sourceChampionId: 'lily',
      targetEntityId: BOSS_ID,
    },
    {
      id: 4002,
      startX: lilyPos.x,
      startY: bossY + 1.4,
      startZ: lilyPos.z,
      endX: BOSS_POS.x,
      endY: bossY + 2.3,
      endZ: BOSS_POS.z,
      startSec: 1.25,
      durationSec: 0.4,
      team: 'blue',
      spellId: 'lily_q',
      sourceEntityId: LILY_ID,
      sourceChampionId: 'lily',
      targetEntityId: BOSS_ID,
    },
    {
      id: 4003,
      startX: kikiPos.x,
      startY: bossY + 1.4,
      startZ: kikiPos.z,
      endX: BOSS_POS.x,
      endY: bossY + 2.2,
      endZ: BOSS_POS.z,
      startSec: 1.55,
      durationSec: 0.36,
      team: 'blue',
      spellId: 'kikicha_q',
      sourceEntityId: KIKICHA_ID,
      sourceChampionId: 'kikicha',
      targetEntityId: BOSS_ID,
      isEmpowered: true,
    },
    {
      id: 4004,
      startX: BOSS_POS.x,
      startY: bossY + 2.8,
      startZ: BOSS_POS.z,
      endX: ignPos.x,
      endY: bossY + 1.5,
      endZ: ignPos.z,
      startSec: 1.9,
      durationSec: 0.38,
      arcHeight: 1.1,
      team: 'neutral',
      sourceEntityId: BOSS_ID,
      monsterType: 'vilemaw',
      targetEntityId: IGNATIUS_ID,
    },
    {
      id: 4005,
      startX: -12.0,
      startY: bossY + 1.8,
      startZ: 41.5,
      endX: BOSS_POS.x,
      endY: bossY + 2.2,
      endZ: BOSS_POS.z,
      startSec: 2.1,
      durationSec: 0.48,
      team: 'blue',
      spellId: 'lily_r',
      sourceEntityId: LILY_ID,
      sourceChampionId: 'lily',
      targetEntityId: BOSS_ID,
    },
    {
      id: 4006,
      startX: kikiPos.x - 1.5,
      startY: bossY + 1.4,
      startZ: kikiPos.z + 0.5,
      endX: BOSS_POS.x,
      endY: bossY + 2.1,
      endZ: BOSS_POS.z,
      startSec: 4.3,
      durationSec: 0.32,
      team: 'blue',
      sourceEntityId: KIKICHA_ID,
      sourceChampionId: 'kikicha',
      targetEntityId: BOSS_ID,
    },
    {
      id: 4007,
      startX: lilyPos.x + 1.2,
      startY: bossY + 1.35,
      startZ: lilyPos.z + 1.1,
      endX: BOSS_POS.x,
      endY: bossY + 2.1,
      endZ: BOSS_POS.z,
      startSec: 4.55,
      durationSec: 0.34,
      team: 'blue',
      sourceEntityId: LILY_ID,
      sourceChampionId: 'lily',
      targetEntityId: BOSS_ID,
    },
  ];

  return {
    id: 4,
    durationSec: DURATION_SEC,
    hasHud: false,
    async setup() {
      firedEvents.clear();

      rig.spawnActor({
        id: BOSS_ID,
        entityType: 'monster',
        monsterType: 'vilemaw',
        team: 'neutral',
        x: BOSS_POS.x,
        z: BOSS_POS.z,
        yawRad: Math.PI,
        maxHealth: 12000,
      });

      rig.spawnActor({
        id: IGNATIUS_ID,
        entityType: 'champion',
        championId: 'ignatius',
        team: 'blue',
        x: ignPos.x,
        z: ignPos.z,
        yawRad: Math.atan2(BOSS_POS.x - ignPos.x, BOSS_POS.z - ignPos.z),
        maxHealth: 2450,
      });

      rig.spawnActor({
        id: LILY_ID,
        entityType: 'champion',
        championId: 'lily',
        team: 'blue',
        x: lilyPos.x,
        z: lilyPos.z,
        yawRad: Math.atan2(BOSS_POS.x - lilyPos.x, BOSS_POS.z - lilyPos.z),
        maxHealth: 1380,
      });

      rig.spawnActor({
        id: KIKICHA_ID,
        entityType: 'champion',
        championId: 'kikicha',
        team: 'blue',
        x: kikiPos.x,
        z: kikiPos.z,
        yawRad: Math.atan2(BOSS_POS.x - kikiPos.x, BOSS_POS.z - kikiPos.z),
        maxHealth: 1420,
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

      // Subtle kiting arc for Lily & Kikicha around pit floor while Ignatius tanks center
      const kAngle = Math.sin(u * Math.PI) * 0.35;
      const kx = kikiPos.x - kAngle * 2.2;
      const kz = kikiPos.z + Math.sin(u * Math.PI * 1.4) * 1.5;
      const lx = lilyPos.x + Math.sin(u * Math.PI) * 1.6;
      const lz = lilyPos.z + Math.cos(u * Math.PI) * 1.1;

      rig.setActorPose(IGNATIUS_ID, ignPos.x, ignPos.z, Math.atan2(BOSS_POS.x - ignPos.x, BOSS_POS.z - ignPos.z), false);
      rig.setActorPose(
        KIKICHA_ID,
        kx,
        kz,
        Math.atan2(BOSS_POS.x - kx, BOSS_POS.z - kz),
        elapsedSec > 1.7 && elapsedSec < 3.4,
        1.05
      );
      rig.setActorPose(
        LILY_ID,
        lx,
        lz,
        Math.atan2(BOSS_POS.x - lx, BOSS_POS.z - lz),
        elapsedSec > 2.7 && elapsedSec < 4.2,
        1.05
      );
      rig.setActorPose(BOSS_ID, BOSS_POS.x, BOSS_POS.z, Math.atan2(ignPos.x - BOSS_POS.x, ignPos.z - BOSS_POS.z), false);

      if (elapsedSec >= 0.15) {
        fireOnce('boss_aggro', () => rig.triggerAnimation(BOSS_ID, 'aggro'));
      }
      if (elapsedSec >= 0.6) {
        fireOnce('l_aa1', () => rig.triggerAnimation(LILY_ID, 'attack'));
      }
      if (elapsedSec >= 0.78) {
        fireOnce('ign_r', () => {
          rig.triggerAnimation(IGNATIUS_ID, 'cast_r');
          rig.dispatchSpellVfx({
            type: 'zone_start',
            id: 4401,
            casterId: IGNATIUS_ID,
            spellId: 'ignatius_r',
            position: { x: BOSS_POS.x, yVisual: 0, z: BOSS_POS.z },
            radius: 5.5,
            duration: 2.5,
            followCaster: false,
          });
        });
      }
      if (elapsedSec >= 1.2) {
        fireOnce('l_q', () => rig.triggerAnimation(LILY_ID, 'cast_q'));
      }
      if (elapsedSec >= 1.5) {
        fireOnce('k_q', () => rig.triggerAnimation(KIKICHA_ID, 'cast_q'));
      }
      if (elapsedSec >= 1.85) {
        fireOnce('boss_atk', () => rig.triggerAnimation(BOSS_ID, 'attack'));
      }
      if (elapsedSec >= 2.0) {
        fireOnce('l_r_cast', () => rig.triggerAnimation(LILY_ID, 'cast_r'));
      }
      if (elapsedSec >= 2.58) {
        fireOnce('l_r_boom', () => {
          rig.dispatchSpellVfx({
            type: 'projectile_explode',
            spellId: 'lily_r',
            position: { x: BOSS_POS.x, yVisual: 0.4, z: BOSS_POS.z },
            radius: 4.5,
          });
        });
      }
      if (elapsedSec >= 2.75) {
        fireOnce('k_w_aoe', () => {
          rig.triggerAnimation(KIKICHA_ID, 'cast_w');
          rig.dispatchSpellVfx({
            type: 'ground_aoe_start',
            id: 4402,
            spellId: 'kikicha_w',
            position: { x: BOSS_POS.x, yVisual: 0, z: BOSS_POS.z },
            radius: 3.4,
            delaySeconds: 0.625,
          });
        });
      }
      if (elapsedSec >= 3.05) {
        fireOnce('boss_sw_windup', () => {
          rig.triggerAnimation(BOSS_ID, 'attack_shockwave', { durationSec: 1.1 });
          rig.dispatchSpellVfx({
            type: 'ground_aoe_start',
            id: 4403,
            spellId: 'bramblehorn_shockwave',
            position: { x: BOSS_POS.x, yVisual: 0, z: BOSS_POS.z },
            radius: 7.4,
            delaySeconds: 0.65,
          });
        });
      }
      if (elapsedSec >= 3.38) {
        fireOnce('k_w_detonate', () => {
          rig.dispatchSpellVfx({
            type: 'ground_aoe_detonate',
            spellId: 'kikicha_w',
            position: { x: BOSS_POS.x, yVisual: 0, z: BOSS_POS.z },
            radius: 3.4,
          });
        });
      }
      if (elapsedSec >= 3.72) {
        fireOnce('boss_sw_slam', () => {
          rig.dispatchSpellVfx({
            type: 'ground_aoe_detonate',
            spellId: 'bramblehorn_shockwave',
            position: { x: BOSS_POS.x, yVisual: 0, z: BOSS_POS.z },
            radius: 7.4,
          });
        });
      }
      if (elapsedSec >= 4.05) {
        fireOnce('ign_slash', () => {
          rig.triggerAnimation(IGNATIUS_ID, 'attack');
          rig.spawnSlash(IGNATIUS_ID, BOSS_ID, 3.6);
        });
      }
      if (elapsedSec >= 4.6) {
        fireOnce('ign_q_finisher', () => {
          rig.triggerAnimation(IGNATIUS_ID, 'cast_q');
          rig.dispatchSpellVfx({
            type: 'cone_blast',
            id: 4404,
            casterId: IGNATIUS_ID,
            spellId: 'ignatius_q',
            origin: { x: ignPos.x, yVisual: 0, z: ignPos.z },
            direction: { x: BOSS_POS.x - ignPos.x, z: BOSS_POS.z - ignPos.z },
            range: 6.5,
            angleDeg: 65,
            duration: 0.9,
            followCaster: false,
          });
        });
      }

      rig.stepProjectiles(projectiles, elapsedSec);
      camera.applySpline(CAMERA_SPLINE, u, elapsedSec);
      rig.flushRenderers(dtSec);
    },
    getAudioCues(): readonly PromoAudioCue[] {
      return [
        { asset: 'audio/monsters/boss/sfx_boss_bramblehorn_aggro.mp3', atSec: 0.15, volume: 0.9 },
        { asset: 'audio/champions/ignatius/sfx/sfx_ignatius_r_surge.mp3', atSec: 0.78, volume: 0.9 },
        { asset: 'audio/champions/lily/sfx/sfx_lily_q_cast.mp3', atSec: 1.2, volume: 0.8 },
        { asset: 'audio/champions/kikicha/sfx/sfx_kikicha_q_cast.mp3', atSec: 1.5, volume: 0.8 },
        { asset: 'audio/monsters/boss/sfx_boss_bramblehorn_atk.mp3', atSec: 1.85, volume: 0.8 },
        { asset: 'audio/champions/lily/sfx/sfx_lily_r_cast.mp3', atSec: 2.0, volume: 0.85 },
        { asset: 'audio/champions/lily/sfx/sfx_lily_r_impact.mp3', atSec: 2.58, volume: 0.95 },
        { asset: 'audio/monsters/boss/sfx_boss_bramblehorn_shockwave_windup.mp3', atSec: 3.05, volume: 0.9 },
        { asset: 'audio/monsters/boss/sfx_boss_bramblehorn_shockwave_slam.mp3', atSec: 3.72, volume: 1.0 },
        { asset: 'audio/champions/ignatius/sfx/sfx_ignatius_q_burst.mp3', atSec: 4.6, volume: 0.85 },
      ];
    },
    dispose() {
      rig.clear();
    },
  };
}
