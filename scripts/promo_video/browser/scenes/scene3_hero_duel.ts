import { ChampionSpellsSnapshot } from '@zoonexus/shared';
import { computeGroundY, PromoCameraDirector, ShakeBurst } from '../camera_director';
import { createDefaultKikichaHudState, PromoHudState } from '../hud_mock_bridge';
import { PromoAudioCue, PromoSceneController } from '../../promo_types';
import { SceneActorRig, ScriptedProjectile } from '../scene_actor_rig';

const DURATION_SEC = 5.5;

const KIKICHA_ID = 301;
const IGNATIUS_ID = 302;

const SHAKES: readonly ShakeBurst[] = [
  { startSec: 1.72, durationSec: 0.28, amplitudeMeters: 0.14 },
  { startSec: 3.12, durationSec: 0.35, amplitudeMeters: 0.24 },
  { startSec: 4.35, durationSec: 0.48, amplitudeMeters: 0.36 },
];

export function createScene3HeroDuel(
  rig: SceneActorRig,
  camera: PromoCameraDirector,
  onHudUpdate: (hud: PromoHudState) => void
): PromoSceneController {
  const firedEvents = new Set<string>();
  // Wide open Top Lane sandy arena clearing (zero trees/foliage occluding heroes)
  const startKikicha = { x: -63.0, z: 42.0 };
  const startIgnatius = { x: -52.5, z: 38.0 };

  const buildProjectiles = (): ScriptedProjectile[] => {
    const kY = computeGroundY(startKikicha.x, startKikicha.z) + 1.45;
    const iY = computeGroundY(startIgnatius.x, startIgnatius.z) + 1.45;
    return [
      {
        id: 3001,
        startX: -61.6,
        startY: kY,
        startZ: 41.5,
        endX: -53.8,
        endY: iY,
        endZ: 38.5,
        startSec: 0.35,
        durationSec: 0.42,
        team: 'blue',
        sourceEntityId: KIKICHA_ID,
        sourceChampionId: 'kikicha',
        targetEntityId: IGNATIUS_ID,
      },
      {
        id: 3002,
        startX: -53.7,
        startY: iY,
        startZ: 38.5,
        endX: -60.4,
        endY: kY,
        endZ: 41.0,
        startSec: 1.02,
        durationSec: 0.36,
        team: 'red',
        spellId: 'ignatius_e',
        sourceEntityId: IGNATIUS_ID,
        sourceChampionId: 'ignatius',
        targetEntityId: KIKICHA_ID,
      },
      {
        id: 3003,
        startX: -59.0,
        startY: kY,
        startZ: 40.5,
        endX: -54.7,
        endY: iY,
        endZ: 38.8,
        startSec: 2.05,
        durationSec: 0.34,
        team: 'blue',
        spellId: 'kikicha_q',
        sourceEntityId: KIKICHA_ID,
        sourceChampionId: 'kikicha',
        targetEntityId: IGNATIUS_ID,
        isEmpowered: true,
      },
    ];
  };

  let projectiles: ScriptedProjectile[] = [];

  const updateHudState = (
    elapsedSec: number,
    kPos: { x: number; z: number },
    iPos: { x: number; z: number },
    kHp: number,
    kMana: number,
    kShield: number,
    iHp: number
  ): void => {
    const base = createDefaultKikichaHudState();
    base.visible = true;
    base.health = { current: Math.round(kHp), max: 1420 };
    base.mana = { current: Math.round(kMana), max: 960 };
    base.shield = kShield > 0 ? { current: Math.round(kShield), max: 280 } : null;
    base.gameTimeSeconds = 1124 + Math.floor(elapsedSec);
    base.location = {
      areaName: 'Top Lane',
      floor: 1,
      elevation: 0,
      isOnRamp: false,
      x: Math.round(kPos.x),
      z: Math.round(kPos.z),
    };

    const spells: ChampionSpellsSnapshot = {
      ...base.spells,
      Q: {
        ...base.spells.Q,
        cooldownRemaining: elapsedSec >= 2.0 ? Math.max(0, 4.2 - (elapsedSec - 2.0)) : 0,
      },
      W: {
        ...base.spells.W,
        cooldownRemaining: elapsedSec >= 2.5 ? Math.max(0, 9.0 - (elapsedSec - 2.5)) : 0,
      },
      E: {
        ...base.spells.E,
        cooldownRemaining: elapsedSec >= 2.35 ? Math.max(0, 11.0 - (elapsedSec - 2.35)) : 0,
      },
      R: {
        ...base.spells.R,
        cooldownRemaining: elapsedSec >= 4.05 ? Math.max(0, 75.0 - (elapsedSec - 4.05)) : 0,
      },
    };
    base.spells = spells;

    if (elapsedSec >= 3.55 && elapsedSec < 4.05) {
      base.castInfo = {
        slot: 'R',
        spellName: 'Nightfall Surge',
        elapsed: elapsedSec - 3.55,
        duration: 0.5,
      };
    }

    base.statusEffects =
      elapsedSec >= 2.35
        ? { activeBadges: [{ id: 'curseclaw', remainingSec: Math.max(0.5, 4 - (elapsedSec - 2.35)) }] }
        : null;

    base.minimapEntities = [
      {
        id: KIKICHA_ID,
        entityType: 'champion',
        team: 'blue',
        championId: 'kikicha',
        x: kPos.x,
        z: kPos.z,
        isDead: false,
        isFogged: false,
        isLocal: true,
      },
      {
        id: IGNATIUS_ID,
        entityType: 'champion',
        team: 'red',
        championId: 'ignatius',
        x: iPos.x,
        z: iPos.z,
        isDead: false,
        isFogged: false,
        isLocal: false,
      },
    ];
    base.cameraFootprint = [
      { x: kPos.x - 14, z: kPos.z - 12 },
      { x: kPos.x + 18, z: kPos.z - 12 },
      { x: kPos.x + 18, z: kPos.z + 16 },
      { x: kPos.x - 14, z: kPos.z + 16 },
    ];
    if (iHp < 280) {
      base.combatStats = { ...base.combatStats, kills: 5 };
    }

    onHudUpdate(base);
  };

  return {
    id: 3,
    durationSec: DURATION_SEC,
    hasHud: true,
    async setup() {
      firedEvents.clear();
      projectiles = buildProjectiles();

      rig.spawnActor({
        id: KIKICHA_ID,
        entityType: 'champion',
        championId: 'kikicha',
        team: 'blue',
        x: startKikicha.x,
        z: startKikicha.z,
        yawRad: Math.atan2(startIgnatius.x - startKikicha.x, startIgnatius.z - startKikicha.z),
        level: 11,
        maxHealth: 1420,
        maxMana: 960,
        displayName: 'Kikicha',
        showHealthBar: true,
      });

      rig.spawnActor({
        id: IGNATIUS_ID,
        entityType: 'champion',
        championId: 'ignatius',
        team: 'red',
        x: startIgnatius.x,
        z: startIgnatius.z,
        yawRad: Math.atan2(startKikicha.x - startIgnatius.x, startKikicha.z - startIgnatius.z),
        level: 11,
        maxHealth: 2150,
        maxMana: 720,
        displayName: 'Ignatius',
        showHealthBar: true,
      });

      camera.setShakes(SHAKES);
      this.step(0, 0.016);
    },
    step(elapsedSec, dtSec) {
      // Choreographed positions along duel
      let kX = startKikicha.x;
      let kZ = startKikicha.z;
      let kMoving = false;

      if (elapsedSec < 0.35) {
        const u = elapsedSec / 0.35;
        kX = startKikicha.x + u * 1.4;
        kZ = startKikicha.z - u * 0.5;
        kMoving = true;
      } else if (elapsedSec >= 1.38 && elapsedSec < 1.85) {
        // Pulled slightly by Ignatius E tether
        const u = (elapsedSec - 1.38) / 0.47;
        kX = -61.6 + u * 2.6;
        kZ = 41.5 - u * 1.0;
        kMoving = false;
      } else if (elapsedSec >= 1.85 && elapsedSec < 4.05) {
        const u = Math.min(1, (elapsedSec - 1.85) / 1.5);
        kX = -59.0 - u * 1.1;
        kZ = 40.5 + u * 0.4;
        kMoving = elapsedSec < 2.6;
      } else if (elapsedSec >= 4.05 && elapsedSec <= 4.35) {
        // Nightfall Surge (R) dash straight through Ignatius
        const u = (elapsedSec - 4.05) / 0.3;
        kX = -60.1 + u * 9.8;
        kZ = 40.9 - u * 3.7;
        kMoving = true;
      } else if (elapsedSec > 4.35) {
        kX = -50.3;
        kZ = 37.2;
      }

      let iX = startIgnatius.x;
      let iZ = startIgnatius.z;
      let iMoving = false;
      if (elapsedSec >= 1.45 && elapsedSec < 2.4) {
        const u = Math.min(1, (elapsedSec - 1.45) / 0.9);
        iX = startIgnatius.x - u * 2.2;
        iZ = startIgnatius.z + u * 0.8;
        iMoving = elapsedSec < 2.05;
      } else if (elapsedSec >= 2.4) {
        iX = -54.7;
        iZ = 38.8;
      }

      const kYaw = Math.atan2(iX - kX, iZ - kZ);
      const iYaw = Math.atan2(kX - iX, kZ - iZ);
      rig.setActorPose(KIKICHA_ID, kX, kZ, kYaw, kMoving, 1.15);
      rig.setActorPose(IGNATIUS_ID, iX, iZ, iYaw, iMoving, 1.05);

      const fireOnce = (key: string, fn: () => void): void => {
        if (firedEvents.has(key)) return;
        firedEvents.add(key);
        fn();
      };

      if (elapsedSec >= 0.3) {
        fireOnce('k_aa', () => rig.triggerAnimation(KIKICHA_ID, 'attack'));
      }
      if (elapsedSec >= 0.77) {
        fireOnce('k_aa_hit', () => rig.spawnFloatingDamage(IGNATIUS_ID, 128, 'magic'));
      }
      if (elapsedSec >= 0.9) {
        fireOnce('i_w', () => {
          rig.triggerAnimation(IGNATIUS_ID, 'cast_w');
          rig.dispatchSpellVfx({
            type: 'zone_start',
            id: 4101,
            casterId: IGNATIUS_ID,
            spellId: 'ignatius_w',
            position: { x: iX, yVisual: 0, z: iZ },
            radius: 3.1,
            duration: 2.0,
            followCaster: true,
          });
        });
      }
      if (elapsedSec >= 1.0) {
        fireOnce('i_e', () => rig.triggerAnimation(IGNATIUS_ID, 'cast_e'));
      }
      if (elapsedSec >= 1.38 && elapsedSec < 1.86) {
        rig.dispatchSpellVfx({
          type: 'tether_update',
          id: 4100,
          casterId: IGNATIUS_ID,
          spellId: 'ignatius_e',
          targetEntityId: KIKICHA_ID,
          targetPos: { x: kX, yVisual: 0, z: kZ },
          phase: 'pull',
        });
      }
      if (elapsedSec >= 1.86) {
        fireOnce('tether_end', () => {
          rig.dispatchSpellVfx({
            type: 'tether_update',
            id: 4100,
            casterId: IGNATIUS_ID,
            spellId: 'ignatius_e',
            targetEntityId: KIKICHA_ID,
            targetPos: { x: kX, yVisual: 0, z: kZ },
            phase: 'end',
          });
          rig.spawnFloatingDamage(KIKICHA_ID, 165, 'magic');
        });
      }
      if (elapsedSec >= 1.65) {
        fireOnce('i_q', () => {
          rig.triggerAnimation(IGNATIUS_ID, 'cast_q');
          rig.dispatchSpellVfx({
            type: 'cone_blast',
            id: 4102,
            casterId: IGNATIUS_ID,
            spellId: 'ignatius_q',
            origin: { x: iX, yVisual: 0, z: iZ },
            direction: { x: kX - iX, z: kZ - iZ },
            range: 6.2,
            angleDeg: 65,
            duration: 1.15,
            followCaster: true,
          });
          rig.spawnSlash(IGNATIUS_ID, KIKICHA_ID, 3.2);
          rig.spawnFloatingDamage(KIKICHA_ID, 248, 'magic', true);
        });
      }
      if (elapsedSec >= 2.0) {
        fireOnce('k_q', () => rig.triggerAnimation(KIKICHA_ID, 'cast_q'));
      }
      if (elapsedSec >= 2.35) {
        fireOnce('k_e_hit', () => {
          rig.triggerAnimation(KIKICHA_ID, 'cast_e');
          rig.dispatchSpellVfx({ type: 'curseclaw_activated', entityId: KIKICHA_ID, duration: 4.0 }, KIKICHA_ID);
          rig.spawnFloatingDamage(IGNATIUS_ID, 294, 'magic', true);
        });
      }
      if (elapsedSec >= 2.5) {
        fireOnce('k_w_start', () => {
          rig.triggerAnimation(KIKICHA_ID, 'cast_w');
          rig.dispatchSpellVfx({
            type: 'ground_aoe_start',
            id: 4103,
            spellId: 'kikicha_w',
            position: { x: iX, yVisual: 0, z: iZ },
            radius: 3.2,
            delaySeconds: 0.625,
          });
        });
      }
      if (elapsedSec >= 3.125) {
        fireOnce('k_w_detonate', () => {
          rig.dispatchSpellVfx({
            type: 'ground_aoe_detonate',
            spellId: 'kikicha_w',
            position: { x: iX, yVisual: 0, z: iZ },
            radius: 3.2,
          });
          rig.spawnFloatingDamage(IGNATIUS_ID, 362, 'magic', true);
        });
      }
      if (elapsedSec >= 3.55) {
        fireOnce('k_r_windup', () => rig.triggerAnimation(KIKICHA_ID, 'cast_r', { durationSec: 0.8 }));
      }
      if (elapsedSec >= 4.35) {
        fireOnce('k_r_impact', () => {
          rig.dispatchSpellVfx({
            type: 'dash_impact',
            spellId: 'kikicha_r',
            position: { x: iX, yVisual: 0, z: iZ },
            radius: 4.1,
          });
          rig.spawnFloatingDamage(IGNATIUS_ID, 540, 'magic', true);
        });
      }

      rig.setDashTrail(KIKICHA_ID, elapsedSec >= 4.02 && elapsedSec <= 4.38);
      rig.setCurseclawAura(KIKICHA_ID, elapsedSec >= 2.35 && elapsedSec < 4.9);

      const kHp =
        elapsedSec < 1.38
          ? 1420
          : elapsedSec < 2.2
            ? 1420 - ((elapsedSec - 1.38) / 0.82) * 390
            : 1030 - ((elapsedSec - 2.2) / 3.3) * 110;
      const iHp =
        elapsedSec < 0.77
          ? 2150
          : elapsedSec < 2.4
            ? 2150 - ((elapsedSec - 0.77) / 1.63) * 380
            : elapsedSec < 3.125
              ? 1770
              : elapsedSec < 4.35
                ? 1770 - ((elapsedSec - 3.125) / 1.225) * 420
                : Math.max(240, 1350 - ((elapsedSec - 4.35) / 1.15) * 860);

      const kMana = 960 - Math.min(340, elapsedSec * 60);
      const kShield = elapsedSec >= 2.35 && elapsedSec < 4.8 ? 220 : 0;
      rig.setActorHealth(KIKICHA_ID, kHp, kMana);
      rig.setActorHealth(IGNATIUS_ID, iHp);

      rig.stepProjectiles(projectiles, elapsedSec);

      // True MOBA POV camera centered softly on player Kikicha & battle midpoint
      const focusX = kX * 0.62 + iX * 0.38;
      const focusZ = kZ * 0.62 + iZ * 0.38;
      const groundY = computeGroundY(focusX, focusZ);
      const camZoom = Math.sin((elapsedSec / DURATION_SEC) * Math.PI) * 1.4;
      camera.setPose(
        [focusX - 1.2, groundY + 15.2 - camZoom, focusZ - 14.0 + camZoom * 0.6],
        [focusX, groundY + 1.1, focusZ + 0.8],
        0.78,
        elapsedSec
      );

      rig.flushRenderers(dtSec);
      updateHudState(elapsedSec, { x: kX, z: kZ }, { x: iX, z: iZ }, kHp, kMana, kShield, iHp);
    },
    getAudioCues(): readonly PromoAudioCue[] {
      return [
        { asset: 'audio/champions/kikicha/sfx/sfx_kikicha_aa_cast.mp3', atSec: 0.35, volume: 0.7 },
        { asset: 'audio/champions/kikicha/sfx/sfx_kikicha_aa_hit.mp3', atSec: 0.77, volume: 0.75 },
        { asset: 'audio/champions/ignatius/sfx/sfx_ignatius_w_cast.mp3', atSec: 0.9, volume: 0.8 },
        { asset: 'audio/champions/ignatius/sfx/sfx_ignatius_e_reach.mp3', atSec: 1.02, volume: 0.85 },
        { asset: 'audio/champions/ignatius/sfx/sfx_ignatius_e_latch.mp3', atSec: 1.38, volume: 0.9 },
        { asset: 'audio/champions/ignatius/sfx/sfx_ignatius_q_burst.mp3', atSec: 1.65, volume: 0.9 },
        { asset: 'audio/champions/kikicha/sfx/sfx_kikicha_q_cast.mp3', atSec: 2.02, volume: 0.85 },
        { asset: 'audio/champions/kikicha/sfx/sfx_kikicha_q_hit.mp3', atSec: 2.38, volume: 0.9 },
        { asset: 'audio/champions/kikicha/sfx/sfx_kikicha_w_telegraph.mp3', atSec: 2.5, volume: 0.8 },
        { asset: 'audio/champions/kikicha/sfx/sfx_kikicha_w_detonate.mp3', atSec: 3.12, volume: 0.95 },
        { asset: 'audio/champions/kikicha/sfx/sfx_kikicha_r_dash.mp3', atSec: 4.05, volume: 0.95 },
        { asset: 'audio/champions/kikicha/sfx/sfx_kikicha_r_impact.mp3', atSec: 4.35, volume: 1.0 },
      ];
    },
    dispose() {
      rig.clear();
    },
  };
}
