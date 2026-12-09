import { Material, Mesh, NullEngine, Scene, ShaderMaterial, Vector3 } from '@babylonjs/core';
import { describe, expect, it, vi } from 'vitest';
import { FloatingTextRenderer } from '../src/game/floating_text_renderer';

describe('FloatingTextRenderer pooling', () => {
  it('pre-bakes a single glyph atlas and renders all floating popups in one thin-instanced batch with zero runtime uploads or churn', () => {
    const engine = new NullEngine();
    const fillText = vi.fn();
    const strokeText = vi.fn();
    const clearRect = vi.fn();
    const mockCtx = {
      clearRect,
      fillText,
      strokeText,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 0,
      lineJoin: 'round',
      font: '',
      textAlign: 'center',
      textBaseline: 'middle',
    };
    const origCreateCanvas = engine.createCanvas.bind(engine);
    vi.spyOn(engine, 'createCanvas').mockImplementation((width: number, height: number) => {
      const canvas: Pick<ReturnType<typeof origCreateCanvas>, 'width' | 'height'> & {
        getContext: () => typeof mockCtx;
      } = {
        width,
        height,
        getContext: () => mockCtx,
      };
      return canvas as ReturnType<typeof origCreateCanvas>;
    });
    const updateDynamicTexture = vi
      .spyOn(engine, 'updateDynamicTexture')
      .mockImplementation((texture) => {
        if (texture) texture.isReady = true;
      });

    const scene = new Scene(engine);
    const renderer = new FloatingTextRenderer(scene);

    try {
      const batchMesh = scene.meshes.find((m) => m.name === 'floating_text_batch') as Mesh | undefined;
      const batchMat = scene.materials.find((m) => m.name === 'floating_text_batch_mat') as
        | ShaderMaterial
        | undefined;

      expect(batchMesh).toBeDefined();
      expect(batchMat).toBeDefined();
      expect(batchMat?.isFrozen).toBe(false);
      expect(batchMat?.transparencyMode).toBe(Material.MATERIAL_ALPHABLEND);
      // Pre-baked glyph atlas uploads exactly once during construction
      expect(updateDynamicTexture).toHaveBeenCalledTimes(1);
      expect(fillText).toHaveBeenCalled();
      expect(strokeText).toHaveBeenCalled();

      renderer.freezeMaterials();
      expect(batchMat?.isFrozen).toBe(true);

      const baselineMeshes = scene.meshes.length;
      const baselineMaterials = scene.materials.length;
      const baselineTextures = scene.textures.length;

      const spawnWave = () => {
        for (let i = 0; i < 16; i++) {
          renderer.spawnDamage(new Vector3(i, 0, i), 120 + i, 'physical', i % 3 === 0);
        }
        renderer.spawn(new Vector3(0, 0, 0), 21, 58);
        renderer.spawnMana(new Vector3(1, 0, 1), 35);
      };

      // Wave 1 spawns 18 popups with ZERO additional texture uploads or mesh/material allocations
      spawnWave();
      expect(updateDynamicTexture).toHaveBeenCalledTimes(1);
      expect(scene.meshes.length).toBe(baselineMeshes);
      expect(scene.materials.length).toBe(baselineMaterials);
      expect(scene.textures.length).toBe(baselineTextures);

      renderer.update(0.75);
      expect(batchMesh?.isEnabled()).toBe(true);
      expect(batchMesh?.thinInstanceCount).toBeGreaterThan(50);

      // Advance past longest popup duration (1.6s) so all popups expire cleanly
      for (let i = 0; i < 20; i++) {
        renderer.update(0.1);
      }
      expect(batchMesh?.isEnabled()).toBe(false);
      expect(batchMesh?.thinInstanceCount).toBe(0);

      // Wave 2 recycles cleanly with zero new meshes, materials, textures, or uploads
      spawnWave();
      renderer.update(0.016);
      expect(batchMesh?.isEnabled()).toBe(true);
      expect(updateDynamicTexture).toHaveBeenCalledTimes(1);
      expect(scene.meshes.length).toBe(baselineMeshes);
      expect(scene.materials.length).toBe(baselineMaterials);
      expect(scene.textures.length).toBe(baselineTextures);

      // Disposing the scene (e.g. React StrictMode abort) must not throw if a late popup arrives
      scene.dispose();
      expect(() => renderer.spawnDamage(new Vector3(0, 0, 0), 42, 'physical')).not.toThrow();
      expect(() => renderer.spawn(new Vector3(0, 0, 0), 21, 58)).not.toThrow();
    } finally {
      renderer.dispose();
      if (!scene.isDisposed) scene.dispose();
      engine.dispose();
    }
  });
});
