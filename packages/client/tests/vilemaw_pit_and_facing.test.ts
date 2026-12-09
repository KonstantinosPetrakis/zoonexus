import { describe, expect, it } from 'vitest';
import { Mesh, MeshBuilder, NullEngine, Scene, StandardMaterial, Vector3 } from '@babylonjs/core';
import { isArenaMeshPickable } from '../src/game/map_renderer';
import { MOVE_RETICLE_Y_OFFSET, MoveReticleSystem } from '../src/game/move_reticle';
import { BLUE_NEXUS_TARGET, RED_NEXUS_TARGET } from '@zoonexus/shared';
import {
  computeMonsterIdleYaw,
  stepEntityInterpolationAndAttachments,
  VILEMAW_IDLE_YAW_RAD,
} from '../src/game/entity_sync_manager';
import { EntityRenderState } from '../src/game/entity_types';
import { HealthBarRenderer } from '../src/game/health_bar_renderer';
import { SpellVfxRenderer } from '../src/game/spell_vfx_renderer';

describe('Vilemaw Pit Picking & Boss Facing', () => {
  it('marks Vilemaw_Pit_Floor and ground surfaces as pickable while keeping pit/wall/decor props unpickable', () => {
    expect(isArenaMeshPickable('Vilemaw_Pit_Floor')).toBe(true);
    expect(isArenaMeshPickable('Vilemaw_Pit_Floor_primitive0')).toBe(true);
    expect(isArenaMeshPickable('Ground_Top_Lane')).toBe(true);
    expect(isArenaMeshPickable('Floor1_Arena_Foundation')).toBe(true);
    expect(isArenaMeshPickable('Bramblehorn crop circle')).toBe(true);

    expect(isArenaMeshPickable('Decor_BramblehornGate')).toBe(false);
    expect(isArenaMeshPickable('Decor_PitMenhir_1')).toBe(false);
    expect(isArenaMeshPickable('Decor_PitPumpkins_-1')).toBe(false);
    expect(isArenaMeshPickable('Wall_Half_West')).toBe(false);
    expect(isArenaMeshPickable('Bush_mid_bush_1')).toBe(false);
    expect(isArenaMeshPickable('turret_blue_outer_top_0')).toBe(false);
  });

  it('spawns MoveReticleSystem above Vilemaw Pit floor and crop circle surface', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const mat = new StandardMaterial('reticle_test_mat', scene);
      const fakeSystem: {
        material: StandardMaterial;
        attackMaterial: StandardMaterial;
        activeReticles: { mesh: Mesh; createdAt: number; duration: number }[];
      } = {
        material: mat,
        attackMaterial: mat,
        activeReticles: [],
      };
      MoveReticleSystem.prototype.spawn.call(fakeSystem, { x: 2.45, y: 0.12, z: 50 }, scene, false);

      const reticleMesh = scene.meshes.find((m) => m.name.startsWith('reticle_'));
      expect(reticleMesh).toBeDefined();
      expect(reticleMesh!.position.y).toBeCloseTo(0.12 + MOVE_RETICLE_Y_OFFSET, 4);
      expect(reticleMesh!.position.y).toBeGreaterThan(0.134);
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it('faces idle Bramblehorn South out of the pit entrance and smoothly returns after aggro resets', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const healthBarRenderer = new HealthBarRenderer(scene);
      const spellVfxRenderer = new SpellVfxRenderer(scene);

      const bossMesh = MeshBuilder.CreateBox('monster_vilemaw', { size: 1 }, scene);
      bossMesh.position.set(2.45, 3.6, 55.21);
      bossMesh.rotation.y = VILEMAW_IDLE_YAW_RAD;

      const playerMesh = MeshBuilder.CreateBox('champion_player', { size: 1 }, scene);
      playerMesh.position.set(10, 1.5, 55.21); // East (+X) of Bramblehorn

      const bossState: EntityRenderState = {
        id: 1,
        mesh: bossMesh,
        targetPos: { x: 2.45, y: 3.6, z: 55.21 },
        team: 'neutral',
        entityType: 'monster',
        monsterType: 'vilemaw',
        targetEntityId: 2,
      };
      const playerState: EntityRenderState = {
        id: 2,
        mesh: playerMesh,
        targetPos: { x: 10, y: 1.5, z: 55.21 },
        team: 'blue',
        entityType: 'champion',
      };

      const entities = new Map<number, EntityRenderState>([
        [1, bossState],
        [2, playerState],
      ]);

      const stepFrame = () => {
        stepEntityInterpolationAndAttachments({
          entities,
          localEntityId: 2,
          gameSpeedMultiplier: 1,
          dt: 0.1,
          healthBarRenderer,
          spellVfxRenderer,
          scratchHeadPos: new Vector3(),
          scratchCenterPos: new Vector3(),
          scratchGroundPos: new Vector3(),
          vfxHeadOffsetY: 2.5,
          vfxCenterOffsetY: 0,
          vfxGroundOffsetY: -1.5,
        });
      };

      // Starts facing South (Math.PI, -Z)
      expect(VILEMAW_IDLE_YAW_RAD).toBeCloseTo(Math.PI, 4);

      // While aggroing East (+X), Bramblehorn rotates toward +Math.PI/2
      for (let i = 0; i < 15; i++) stepFrame();
      expect(bossMesh.rotation.y).toBeCloseTo(Math.PI / 2, 1);

      // When aggro drops, Bramblehorn smoothly turns back toward South (Math.PI)
      bossState.targetEntityId = undefined;
      for (let i = 0; i < 15; i++) stepFrame();
      expect(Math.abs(bossMesh.rotation.y)).toBeCloseTo(Math.PI, 1);

      healthBarRenderer.dispose();
      spellVfxRenderer.dispose();
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it('faces regular jungle monsters toward their side nexus when idle and returns after aggro resets', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const healthBarRenderer = new HealthBarRenderer(scene);
      const spellVfxRenderer = new SpellVfxRenderer(scene);

      const expectedBlueYaw = Math.atan2(
        BLUE_NEXUS_TARGET.x - -64.14,
        BLUE_NEXUS_TARGET.z - 12.78
      );
      const expectedRedYaw = Math.atan2(
        RED_NEXUS_TARGET.x - 63.61,
        RED_NEXUS_TARGET.z - 11.89
      );
      expect(computeMonsterIdleYaw('big_golem', -64.14, 12.78)).toBeCloseTo(expectedBlueYaw, 4);
      expect(computeMonsterIdleYaw('big_golem', 63.61, 11.89)).toBeCloseTo(expectedRedYaw, 4);
      expect(computeMonsterIdleYaw('vilemaw', 2.45, 55.21)).toBeCloseTo(VILEMAW_IDLE_YAW_RAD, 4);

      const golemMesh = MeshBuilder.CreateBox('monster_big_golem', { size: 1 }, scene);
      golemMesh.position.set(-64.14, 1.5, 12.78);
      golemMesh.rotation.y = expectedBlueYaw;

      const playerMesh = MeshBuilder.CreateBox('champion_player', { size: 1 }, scene);
      playerMesh.position.set(-58, 1.5, 12.78); // East (+X) of golem

      const golemState: EntityRenderState = {
        id: 1,
        mesh: golemMesh,
        targetPos: { x: -64.14, y: 1.5, z: 12.78 },
        team: 'neutral',
        entityType: 'monster',
        monsterType: 'big_golem',
        idleYawRad: expectedBlueYaw,
        targetEntityId: 2,
      };
      const playerState: EntityRenderState = {
        id: 2,
        mesh: playerMesh,
        targetPos: { x: -58, y: 1.5, z: 12.78 },
        team: 'blue',
        entityType: 'champion',
      };

      const entities = new Map<number, EntityRenderState>([
        [1, golemState],
        [2, playerState],
      ]);

      const stepFrame = () => {
        stepEntityInterpolationAndAttachments({
          entities,
          localEntityId: 2,
          gameSpeedMultiplier: 1,
          dt: 0.1,
          healthBarRenderer,
          spellVfxRenderer,
          scratchHeadPos: new Vector3(),
          scratchCenterPos: new Vector3(),
          scratchGroundPos: new Vector3(),
          vfxHeadOffsetY: 2.0,
          vfxCenterOffsetY: 0,
          vfxGroundOffsetY: -1.5,
        });
      };

      for (let i = 0; i < 15; i++) stepFrame();
      expect(Math.sin(golemMesh.rotation.y)).toBeCloseTo(Math.sin(Math.PI / 2), 1);
      expect(Math.cos(golemMesh.rotation.y)).toBeCloseTo(Math.cos(Math.PI / 2), 1);

      golemState.targetEntityId = undefined;
      for (let i = 0; i < 15; i++) stepFrame();
      expect(Math.sin(golemMesh.rotation.y)).toBeCloseTo(Math.sin(expectedBlueYaw), 1);
      expect(Math.cos(golemMesh.rotation.y)).toBeCloseTo(Math.cos(expectedBlueYaw), 1);

      healthBarRenderer.dispose();
      spellVfxRenderer.dispose();
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });
});
