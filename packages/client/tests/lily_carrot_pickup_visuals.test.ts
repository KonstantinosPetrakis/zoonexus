import { Mesh, NullEngine, Scene } from '@babylonjs/core';
import { EntitySnapshot } from '@zoonexus/shared';
import { describe, expect, it } from 'vitest';
import { EntityMeshFactory } from '../src/game/entity_mesh_factory';
import { VfxAssetCache } from '../src/game/vfx/vfx_asset_cache';

function makeCarrotSnapshot(id: number, ownerEntityId: number): EntitySnapshot {
  return {
    id,
    position: { x: 4, z: -6, yVisual: 0 },
    team: 'blue',
    entityType: 'pickup',
    deployableKind: 'harvest_carrot',
    ownerEntityId,
    isArmed: true,
    untargetable: true,
    radius: 2.4,
  };
}

describe('Lily passive carrot pickup visuals', () => {
  it('highlights owned carrots with stronger ground rings, vertical glow, and floating arrow only for the owner', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const vfxCache = new VfxAssetCache(scene);
    vfxCache.meshPool.prewarm();
    const factory = new EntityMeshFactory(scene, undefined, vfxCache);

    try {
      const ownedRes = factory.createMesh(makeCarrotSnapshot(101, 7), new Map(), 7);
      const otherRes = factory.createMesh(makeCarrotSnapshot(102, 7), new Map(), 99);

      expect(ownedRes.mesh.rotation.x).toBe(0);
      expect(ownedRes.pickupVisuals?.ownerArrowRoot).toBeDefined();

      const ownedOuter = scene.getMeshByName('pickup_aura_outer_101') as Mesh;
      const ownedCol = scene.getMeshByName('pickup_owner_col_101') as Mesh;
      const ownedHead = scene.getMeshByName('pickup_arrow_head_101') as Mesh;
      const ownedShaft = scene.getMeshByName('pickup_arrow_shaft_101') as Mesh;

      expect(ownedOuter.scaling.x).toBeGreaterThan(2.5);
      expect(ownedOuter.visibility).toBeGreaterThan(0.9);
      expect(ownedCol.isEnabled()).toBe(true);
      expect(ownedHead.isEnabled()).toBe(true);
      expect(ownedShaft.isEnabled()).toBe(true);

      const otherOuter = scene.getMeshByName('pickup_aura_outer_102') as Mesh;
      const otherCol = scene.getMeshByName('pickup_owner_col_102') as Mesh;
      const otherHead = scene.getMeshByName('pickup_arrow_head_102') as Mesh;
      const otherShaft = scene.getMeshByName('pickup_arrow_shaft_102') as Mesh;

      expect(otherOuter.scaling.x).toBeLessThan(2.0);
      expect(otherOuter.visibility).toBeLessThan(0.5);
      expect(otherCol.isEnabled()).toBe(false);
      expect(otherHead.isEnabled()).toBe(false);
      expect(otherShaft.isEnabled()).toBe(false);

      // Late localEntityId resolution toggles ownership visuals cleanly
      otherRes.pickupVisuals?.setOwnerHighlight(true);
      expect(otherCol.isEnabled()).toBe(true);
      expect(otherHead.isEnabled()).toBe(true);
      expect(otherShaft.isEnabled()).toBe(true);
      expect(otherOuter.scaling.x).toBeGreaterThan(2.5);

      ownedRes.disposeVisual?.();
      ownedRes.mesh.dispose();
      otherRes.disposeVisual?.();
      otherRes.mesh.dispose();

      expect(scene.getMeshByName('pickup_arrow_head_101')).toBeNull();
      expect(scene.getMeshByName('pickup_owner_col_102')).toBeNull();
    } finally {
      factory.dispose();
      vfxCache.dispose();
      scene.dispose();
      engine.dispose();
    }
  });
});
