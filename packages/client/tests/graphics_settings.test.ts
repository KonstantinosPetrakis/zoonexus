import { describe, expect, it, vi } from 'vitest';
import {
  DirectionalLight,
  Light,
  Mesh,
  MeshBuilder,
  NullEngine,
  PBRMaterial,
  PointLight,
  Scene,
  TargetCamera,
  Vector3,
} from '@babylonjs/core';
import type { MapDefinition } from '@zoonexus/shared';
import { configureArenaLighting } from '../src/game/arena_lighting';
import {
  getGraphicsSettings,
  parseGraphicsSettingsFromEnv,
  requiresEngineRecreate,
  resetGraphicsSettingsForTest,
  setGraphicsSettings,
  subscribeGraphicsSettings,
} from '../src/game/graphics_settings';
import { BushRustleController } from '../src/game/shaders/bush_rustle_shader';
import { CreekWaterController } from '../src/game/shaders/creek_water_shader';

describe('GraphicsSettings', () => {
  it('defaults to maximum quality when env vars are unset or invalid', () => {
    expect(parseGraphicsSettingsFromEnv({})).toEqual({
      antiAliasing: 'high',
      shadows: 'high',
      surface: 'high',
      effects: 'on',
    });

    expect(
      parseGraphicsSettingsFromEnv({
        VITE_GRAPHICS_AA: 'unknown',
        VITE_GRAPHICS_SHADOWS: 'ultra',
        VITE_GRAPHICS_SURFACE: 'bad',
        VITE_GRAPHICS_EFFECTS: 'maybe',
      })
    ).toEqual({
      antiAliasing: 'high',
      shadows: 'high',
      surface: 'high',
      effects: 'on',
    });
  });

  it('parses valid VITE_GRAPHICS_* options case-insensitively', () => {
    expect(
      parseGraphicsSettingsFromEnv({
        VITE_GRAPHICS_AA: 'FXAA',
        VITE_GRAPHICS_SHADOWS: 'Medium',
        VITE_GRAPHICS_SURFACE: ' low ',
        VITE_GRAPHICS_EFFECTS: 'OFF',
      })
    ).toEqual({
      antiAliasing: 'fxaa',
      shadows: 'medium',
      surface: 'low',
      effects: 'off',
    });
  });

  it('requires engine recreate only when toggling native MSAA (high) vs non-MSAA (off/fxaa)', () => {
    const off = { antiAliasing: 'off', shadows: 'high', surface: 'high', effects: 'on' } as const;
    const fxaa = { antiAliasing: 'fxaa', shadows: 'off', surface: 'low', effects: 'off' } as const;
    const msaa = { antiAliasing: 'high', shadows: 'high', surface: 'high', effects: 'on' } as const;

    expect(requiresEngineRecreate(off, fxaa)).toBe(false);
    expect(requiresEngineRecreate(fxaa, off)).toBe(false);
    expect(requiresEngineRecreate(off, msaa)).toBe(true);
    expect(requiresEngineRecreate(fxaa, msaa)).toBe(true);
    expect(requiresEngineRecreate(msaa, fxaa)).toBe(true);
    expect(requiresEngineRecreate(msaa, { ...msaa, shadows: 'off' })).toBe(false);
  });

  it('notifies subscribers only when settings actually change', () => {
    resetGraphicsSettingsForTest({});
    const listener = vi.fn();
    const unsub = subscribeGraphicsSettings(listener);

    setGraphicsSettings({ shadows: 'high' });
    expect(listener).not.toHaveBeenCalled();

    setGraphicsSettings({ shadows: 'medium', effects: 'off' });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getGraphicsSettings()).toEqual({
      antiAliasing: 'high',
      shadows: 'medium',
      surface: 'high',
      effects: 'off',
    });

    unsub();
    resetGraphicsSettingsForTest({});
  });
});

describe('Optional shader effect toggles', () => {
  it('toggles BushRustleController and CreekWaterController cleanly', () => {
    const bush = new BushRustleController();
    const water = new CreekWaterController();
    expect(bush.isEnabled()).toBe(true);
    expect(water.isEnabled()).toBe(true);

    bush.setEnabled(false);
    water.setEnabled(false);
    expect(bush.isEnabled()).toBe(false);
    expect(water.isEnabled()).toBe(false);

    // Calling update while disabled must be a safe no-op
    water.update(0.016);
    bush.update(0.016, null, new Map());

    bush.setEnabled(true);
    water.setEnabled(true);
    expect(bush.isEnabled()).toBe(true);
    expect(water.isEnabled()).toBe(true);
    bush.dispose();
    water.dispose();
  });
});

describe('configureArenaLighting runtime graphics updates', () => {
  it('updates shadows, preserves total moonlight, and restores PBR surface settings across tiers', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const moon = new DirectionalLight('HV_Moon', new Vector3(-0.3, -1, -0.2), scene);
    moon.intensity = 2.0;

    const ground = MeshBuilder.CreateGround('Ground_Test', { width: 20, height: 20 }, scene);
    const mat = new PBRMaterial('Mat_TestGround', scene);
    mat.metallic = 0.25;
    mat.brdf.useEnergyConservation = true;
    mat.brdf.useSmithVisibilityHeightCorrelated = true;
    ground.material = mat;

    const controls = configureArenaLighting(scene, [moon], [ground], new Set(), {
      antiAliasing: 'high',
      shadows: 'high',
      surface: 'high',
      effects: 'on',
    });

    expect(controls).toBeDefined();
    const actorMoon = scene.getLightByName('Harvest Valley moving shadows');
    expect(actorMoon).toBeInstanceOf(DirectionalLight);
    if (!(actorMoon instanceof DirectionalLight)) {
      throw new Error('Expected actorMoon to be a DirectionalLight');
    }
    expect(actorMoon.isEnabled()).toBe(true);
    expect(moon.intensity).toBeCloseTo(2.0 * 0.57);
    expect(scene.shadowsEnabled).toBe(true);

    controls!.applyGraphics({
      antiAliasing: 'high',
      shadows: 'medium',
      surface: 'low',
      effects: 'off',
    });
    expect(scene.shadowsEnabled).toBe(true);
    expect(moon.shadowEnabled).toBe(true);
    expect(actorMoon.isEnabled()).toBe(false);
    expect(moon.intensity).toBeCloseTo(2.0);
    expect(mat.brdf.useEnergyConservation).toBe(false);
    expect(mat.brdf.useSmithVisibilityHeightCorrelated).toBe(false);

    controls!.applyGraphics({
      antiAliasing: 'fxaa',
      shadows: 'off',
      surface: 'medium',
      effects: 'on',
    });
    expect(scene.shadowsEnabled).toBe(false);
    expect(moon.shadowEnabled).toBe(false);
    expect(actorMoon.isEnabled()).toBe(false);
    expect(moon.intensity).toBeCloseTo(2.0);

    controls!.applyGraphics({
      antiAliasing: 'high',
      shadows: 'high',
      surface: 'high',
      effects: 'on',
    });
    expect(scene.shadowsEnabled).toBe(true);
    expect(moon.shadowEnabled).toBe(true);
    expect(actorMoon.isEnabled()).toBe(true);
    expect(moon.intensity).toBeCloseTo(2.0 * 0.57);
    expect(mat.brdf.useEnergyConservation).toBe(true);
    expect(mat.brdf.useSmithVisibilityHeightCorrelated).toBe(true);

    scene.dispose();
    engine.dispose();
  });

  it('creates pooled team-colored point lights for objectives, excludes distant meshes, and toggles on destroy/respawn', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new TargetCamera('cam', new Vector3(0, 20, -20), scene);
    camera.setTarget(new Vector3(0, 0, 0));
    scene.activeCamera = camera;

    const moon = new DirectionalLight('HV_Moon', new Vector3(-0.3, -1, -0.2), scene);
    moon.intensity = 2.0;

    const nearGround = MeshBuilder.CreateBox('Ground_Near', { size: 4 }, scene);
    nearGround.position.set(0, 0, 0);
    const farGround = MeshBuilder.CreateBox('Ground_Far', { size: 4 }, scene);
    farGround.position.set(180, 0, 180);
    const blueInhibMesh = MeshBuilder.CreateBox('Obj_BlueInhib', { size: 2 }, scene);
    blueInhibMesh.position.set(0, 1, 0);
    const redTurretMesh = MeshBuilder.CreateBox('Obj_RedTurret', { size: 2 }, scene);
    redTurretMesh.position.set(8, 1, 0);

    const mat = new PBRMaterial('Mat_TestObjective', scene);
    for (const m of [nearGround, farGround, blueInhibMesh, redTurretMesh]) {
      m.material = mat;
    }

    const map: MapDefinition = {
      id: 'test_objectives',
      name: 'Test Objectives',
      bounds: { min: { x: -200, z: -200 }, max: { x: 200, z: 200 } },
      platforms: [],
      ramps: [],
      staticObstacles: [],
      spawns: [],
      landmarks: [
        {
          id: 'blue_bot_inhibitor',
          name: 'Blue Bot Inhibitor',
          type: 'inhibitor',
          team: 'blue',
          position: { x: 0, z: 0 },
          height: 3,
          radius: 4,
          colorHex: '#1a73e8',
        },
        {
          id: 'red_bot_turret',
          name: 'Red Bot Turret',
          type: 'turret',
          team: 'red',
          position: { x: 8, z: 0 },
          height: 3,
          radius: 3.5,
          colorHex: '#ea4335',
        },
      ],
    };
    const objectiveMeshes = new Map<string, Mesh[]>([
      ['blue_bot_inhibitor', [blueInhibMesh]],
      ['red_bot_turret', [redTurretMesh]],
    ]);

    configureArenaLighting(
      scene,
      [moon],
      [nearGround, farGround, blueInhibMesh, redTurretMesh],
      new Set(),
      { antiAliasing: 'high', shadows: 'high', surface: 'high', effects: 'on' },
      { map, objectiveMeshes }
    );

    const slot1 = scene.getLightByName('Harvest Valley objective slot 1');
    const slot2 = scene.getLightByName('Harvest Valley objective slot 2');
    expect(slot1).toBeInstanceOf(PointLight);
    expect(slot2).toBeInstanceOf(PointLight);
    if (!(slot1 instanceof PointLight) || !(slot2 instanceof PointLight)) {
      throw new Error('Expected pooled objective PointLights');
    }

    expect(slot1.falloffType).toBe(Light.FALLOFF_GLTF);
    expect(slot1.shadowEnabled).toBe(false);
    expect(slot1.diffuse.b).toBeGreaterThan(slot1.diffuse.r);
    expect(slot2.diffuse.r).toBeGreaterThan(slot2.diffuse.b);
    expect(slot1.excludedMeshes).toContain(farGround);
    expect(slot1.excludedMeshes).not.toContain(nearGround);
    expect(mat.maxSimultaneousLights).toBe(8);

    // Destroy red turret and verify slot 2 turns off while slot 1 stays lit
    redTurretMesh.setEnabled(false);
    scene.onBeforeRenderObservable.notifyObservers(scene);
    expect(slot1.intensity).toBeGreaterThan(0);
    expect(slot2.intensity).toBe(0);

    // Respawn / re-enable restores team light
    redTurretMesh.setEnabled(true);
    scene.onBeforeRenderObservable.notifyObservers(scene);
    expect(slot2.intensity).toBeGreaterThan(0);
    expect(slot2.diffuse.r).toBeGreaterThan(slot2.diffuse.b);

    scene.dispose();
    engine.dispose();
  });
});
