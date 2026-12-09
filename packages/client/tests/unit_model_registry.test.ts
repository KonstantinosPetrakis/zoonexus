import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { Color3, Matrix, Mesh, NullEngine, PBRMaterial, Scene, SceneLoader, Vector3, VertexBuffer } from '@babylonjs/core';
import { describe, expect, it } from 'vitest';
import { indexAnimationGroups, UnitModelLoader } from '../src/game/animation/unit_model_loader';
import {
  createStandardUnitClips,
  getSpellCastAnimTrigger,
  listPreloadableUnitModelSpecs,
  resolveUnitModelKey,
  resolveUnitModelSpec,
  UNIT_MODEL_REGISTRY,
} from '../src/game/animation/unit_model_registry';

describe('UnitModelRegistry', () => {
  it('resolves Kikicha model spec and all 14 animation clips', () => {
    const spec = resolveUnitModelSpec('champion', { championId: 'kikicha' });
    expect(spec).not.toBeNull();
    expect(spec?.glbPath).toBe('/models/champions/kikicha.glb');
    expect(spec?.targetHeightMeters).toBeCloseTo(3.15, 4);

    const expectedClips = [
      'idle',
      'move',
      'attack',
      'death',
      'spawn',
      'cast_q',
      'cast_w',
      'cast_e',
      'cast_r',
      'recall',
      'emote_joke',
      'emote_taunt',
      'emote_dance',
      'emote_laugh',
    ] as const;

    for (const clip of expectedClips) {
      expect(spec?.clips[clip]?.clipName).toBe(clip);
    }
    expect(spec?.clips.idle?.loop).toBe(true);
    expect(spec?.clips.move?.loop).toBe(true);
    expect(spec?.clips.death?.holdLastFrame).toBe(true);
    expect(spec?.clips.emote_dance?.loop).toBe(true);
    expect(spec?.clips.emote_joke?.loop).toBe(false);
    expect(spec?.clips.cast_e?.preservesRecall).toBe(true);
    expect(spec?.clips.cast_r?.durationMode).toBe('fit');
    expect(spec?.clips.attack?.durationMode).toBe('compress_only');
    expect(getSpellCastAnimTrigger('R')).toBe('cast_r');
  });

  it('excludes practice dummies and unspecified champions, and resolves all Harvest Valley minion/monster specs and GLBs', () => {
    expect(resolveUnitModelSpec('champion', { championId: 'dummy', isPracticeDummy: true })).toBeNull();
    expect(resolveUnitModelKey('champion', {})).toBeNull();
    expect(resolveUnitModelKey('minion', { minionType: 'melee' })).toBe('minion:melee');
    expect(resolveUnitModelKey('minion', { minionType: 'melee', isEmpowered: true })).toBe(
      'minion:melee:primal_harvest'
    );
    expect(resolveUnitModelKey('minion', { minionType: 'ranged', isEmpowered: true })).toBe(
      'minion:ranged:primal_harvest'
    );
    expect(resolveUnitModelKey('minion', { minionType: 'siege', isEmpowered: true })).toBe(
      'minion:siege:primal_harvest'
    );
    expect(resolveUnitModelKey('monster', { monsterType: 'vilemaw' })).toBe('monster:vilemaw');

    const preloadable = listPreloadableUnitModelSpecs();
    expect(preloadable).toHaveLength(16);
    expect(resolveUnitModelSpec('champion', { championId: 'ignatius' })?.muzzleNodeNames).toContain(
      'projectile_origin'
    );
    expect(resolveUnitModelSpec('champion', { championId: 'lily' })?.clips.move_hop?.loop).toBe(true);
    expect(resolveUnitModelSpec('minion', { minionType: 'melee' })?.clips.attack?.clipName).toBe('attack');
    expect(resolveUnitModelSpec('minion', { minionType: 'siege' })?.secondaryAttackClips).toEqual([
      'cannon_recoil',
    ]);
    expect(resolveUnitModelSpec('monster', { monsterType: 'vilemaw' })?.clips.attack_shockwave?.clipName).toBe(
      'attack_shockwave'
    );

    const publicDir = resolve(__dirname, '../public');
    for (const spec of preloadable) {
      const diskPath = resolve(publicDir, `.${spec.glbPath}`);
      expect(existsSync(diskPath), `Missing unit GLB ${diskPath}`).toBe(true);
      expect(statSync(diskPath).size).toBeGreaterThan(1000);
    }
  });

  it('reuses Blue original materials and clones/caches Red team_trim & team_accent materials while preserving emissive intensity', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const loader = new UnitModelLoader(scene);
    try {
      const trimA = new PBRMaterial('team_trim', scene);
      trimA.albedoColor = Color3.FromHexString('#1e3a8a').toLinearSpace();

      const trimB = new PBRMaterial('team_trim', scene);
      trimB.albedoColor = Color3.FromHexString('#1d4ed8').toLinearSpace();

      const accent = new PBRMaterial('team_accent', scene);
      accent.albedoColor = Color3.FromHexString('#38bdf8').toLinearSpace();
      accent.emissiveColor = new Color3(0, 1.5, 2.0); // HDR emissive peak = 2.0

      const body = new PBRMaterial('cloth_base', scene);

      expect(loader.getOrCreateTeamMaterial(trimA, 'blue')).toBe(trimA);
      expect(loader.getOrCreateTeamMaterial(accent, 'blue')).toBe(accent);
      expect(loader.getOrCreateTeamMaterial(body, 'red')).toBe(body);

      const redTrimA = loader.getOrCreateTeamMaterial(trimA, 'red') as PBRMaterial;
      const redTrimB = loader.getOrCreateTeamMaterial(trimB, 'red') as PBRMaterial;
      const redAccent = loader.getOrCreateTeamMaterial(accent, 'red') as PBRMaterial;

      expect(redTrimA).not.toBe(trimA);
      expect(redTrimB).not.toBe(trimB);
      expect(redTrimA).not.toBe(redTrimB);
      expect(loader.getOrCreateTeamMaterial(trimA, 'red')).toBe(redTrimA);

      const expectedPlum = Color3.FromHexString('#5c2c52').toLinearSpace();
      expect(redTrimA.albedoColor.r).toBeCloseTo(expectedPlum.r, 4);
      expect(redTrimA.albedoColor.g).toBeCloseTo(expectedPlum.g, 4);
      expect(redTrimA.albedoColor.b).toBeCloseTo(expectedPlum.b, 4);

      const peakAfter = Math.max(redAccent.emissiveColor.r, redAccent.emissiveColor.g, redAccent.emissiveColor.b);
      expect(peakAfter).toBeCloseTo(2.0, 3);
      expect(redAccent.emissiveColor.r).toBeGreaterThan(redAccent.emissiveColor.g);
    } finally {
      loader.dispose();
      scene.dispose();
      engine.dispose();
    }
  });

  it('bakes lane minions into VAT thin-instanced batches while preserving muzzle nodes, animations, and zero per-minion skeletons', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const loader = new UnitModelLoader(scene);
    const origLoad = SceneLoader.LoadAssetContainerAsync;
    const publicDir = resolve(__dirname, '../public');
    SceneLoader.LoadAssetContainerAsync = (async (rootUrl: string, sceneFilename: string, s: Scene) => {
      const diskPath = resolve(publicDir, `.${rootUrl}${sceneFilename}`);
      const buf = readFileSync(diskPath);
      return origLoad('', buf, s, undefined, '.glb');
    }) as typeof SceneLoader.LoadAssetContainerAsync;

    try {
      const specs = [
        UNIT_MODEL_REGISTRY['minion:melee']!,
        UNIT_MODEL_REGISTRY['minion:ranged']!,
        UNIT_MODEL_REGISTRY['minion:siege']!,
      ];
      await loader.preload(specs);

      const melee = loader.instantiate(UNIT_MODEL_REGISTRY['minion:melee']!, 'test_melee_red', 0.5, 'red');
      const ranged = loader.instantiate(UNIT_MODEL_REGISTRY['minion:ranged']!, 'test_ranged_blue', 0.5, 'blue');
      const siege = loader.instantiate(UNIT_MODEL_REGISTRY['minion:siege']!, 'test_siege_red', 0.6, 'red');

      expect(melee).not.toBeNull();
      expect(ranged).not.toBeNull();
      expect(siege).not.toBeNull();
      expect(melee!.isVatInstanced).toBe(true);
      expect(ranged!.isVatInstanced).toBe(true);
      expect(siege!.isVatInstanced).toBe(true);
      expect(melee!.clipsByName.has('idle')).toBe(true);
      expect(melee!.clipsByName.has('move')).toBe(true);
      expect(melee!.clipsByName.has('attack')).toBe(true);
      expect(melee!.clipsByName.has('death')).toBe(true);
      expect(siege!.muzzleNode).toBeDefined();
      expect(ranged!.muzzleNode).toBeDefined();

      loader.stepAndFlushVat(0.016);
      const shadowMeshes = loader.getActiveVatShadowMeshes();
      expect(shadowMeshes.length).toBe(3);
      for (const m of shadowMeshes) {
        expect((m as Mesh).thinInstanceCount).toBe(1);
        expect((m as Mesh).isUnIndexed).toBe(false);
        expect((m as Mesh).getTotalIndices()).toBeGreaterThan(0);
      }
      // Only the 1 shared dummy skeleton exists for all VAT minion batches
      expect(scene.skeletons.length).toBe(1);

      // Hovering a VAT minion activates a visible skinned proxy for HighlightLayer and removes it from the thin-instance batch
      melee!.rootMesh.position.set(12, 0.75, -18);
      const hoverMeshes = loader.setHoveredVatMesh(melee!.rootMesh);
      expect(hoverMeshes).not.toBeNull();
      expect(hoverMeshes!.length).toBeGreaterThan(0);
      const hoverMesh = hoverMeshes![0]!;
      expect(hoverMesh.isEnabled()).toBe(true);
      expect(hoverMesh.skeleton).not.toBeNull();
      expect(hoverMesh.hasThinInstances).toBe(false);
      expect(hoverMesh.getVertexBuffer('world0')).toBeFalsy();
      expect(hoverMesh.getVertexBuffer(VertexBuffer.MatricesIndicesKind)).not.toBeNull();
      expect(hoverMesh.isWorldMatrixFrozen).toBe(false);
      // Verify decomposed world matrix places proxy at the minion's world coordinates with finite bone matrices
      const hoverWorldPos = hoverMesh.getWorldMatrix().getTranslation();
      expect(hoverWorldPos.x).toBeCloseTo(12, 2);
      expect(hoverWorldPos.z).toBeCloseTo(-18, 2);
      const boneMats = hoverMesh.skeleton!.getTransformMatrices(hoverMesh);
      expect(boneMats).not.toBeNull();
      expect(Number.isFinite(boneMats![0])).toBe(true);
      loader.stepAndFlushVat(0.016);
      expect(loader.getActiveVatShadowMeshes().includes(hoverMesh)).toBe(true);

      // Clearing hover disables the proxy and returns the minion to its thin-instance batch
      expect(loader.setHoveredVatMesh(null)).toBeNull();
      expect(hoverMeshes![0]!.isEnabled()).toBe(false);
      loader.stepAndFlushVat(0.016);
      expect(loader.getActiveVatShadowMeshes().includes(hoverMeshes![0]!)).toBe(false);

      melee?.dispose();
      ranged?.dispose();
      siege?.dispose();
    } finally {
      SceneLoader.LoadAssetContainerAsync = origLoad;
      loader.dispose();
      scene.dispose();
      engine.dispose();
    }
  });

  it('preserves exact triangle counts, winding orientation, and skinned animation bounds after compaction on jungle monsters', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const publicDir = resolve(__dirname, '../public');
    const origLoad = SceneLoader.LoadAssetContainerAsync;
    SceneLoader.LoadAssetContainerAsync = (async (rootUrl: string, sceneFilename: string, s: Scene) => {
      const diskPath = resolve(publicDir, `.${rootUrl}${sceneFilename}`);
      const buf = readFileSync(diskPath);
      return origLoad('', buf, s, undefined, '.glb');
    }) as typeof SceneLoader.LoadAssetContainerAsync;

    const measureAnimatedBounds = (meshes: Mesh[]) => {
      const min = new Vector3(Infinity, Infinity, Infinity);
      const max = new Vector3(-Infinity, -Infinity, -Infinity);
      let tris = 0;
      const preparedSkels = new Set<number>();
      const tmp = new Vector3();
      const skinned = new Vector3();
      const mat = new Matrix();
      const out = new Vector3();

      for (const m of meshes) {
        if (m.getTotalVertices() === 0) continue;
        m.computeWorldMatrix(true);
        tris += m.isUnIndexed ? Math.floor(m.getTotalVertices() / 3) : Math.floor(m.getTotalIndices() / 3);
        const pos = m.getVerticesData(VertexBuffer.PositionKind);
        if (!pos) continue;
        const wm = m.getWorldMatrix();
        const vCount = m.getTotalVertices();

        if (m.skeleton) {
          if (!preparedSkels.has(m.skeleton.uniqueId)) {
            m.skeleton.prepare();
            preparedSkels.add(m.skeleton.uniqueId);
          }
          const matrices = m.skeleton.getTransformMatrices(m);
          const bi = m.getVerticesData(VertexBuffer.MatricesIndicesKind);
          const bw = m.getVerticesData(VertexBuffer.MatricesWeightsKind);
          if (matrices && bi && bw) {
            for (let i = 0; i < vCount; i++) {
              tmp.set(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
              skinned.set(0, 0, 0);
              for (let k = 0; k < 4; k++) {
                const w = bw[i * 4 + k]!;
                if (w <= 0) continue;
                Matrix.FromArrayToRef(matrices, bi[i * 4 + k]! * 16, mat);
                Vector3.TransformCoordinatesToRef(tmp, mat, out);
                skinned.addInPlace(out.scale(w));
              }
              Vector3.TransformCoordinatesToRef(skinned, wm, out);
              min.minimizeInPlace(out);
              max.maximizeInPlace(out);
            }
            continue;
          }
        }
        for (let i = 0; i < vCount; i++) {
          tmp.set(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
          Vector3.TransformCoordinatesToRef(tmp, wm, out);
          min.minimizeInPlace(out);
          max.maximizeInPlace(out);
        }
      }
      return { min, max, tris };
    };

    try {
      for (const key of ['monster:big_golem', 'monster:vilemaw'] as const) {
        const spec = UNIT_MODEL_REGISTRY[key]!;
        const slash = spec.glbPath.lastIndexOf('/');
        const rawContainer = await SceneLoader.LoadAssetContainerAsync(
          spec.glbPath.slice(0, slash + 1),
          spec.glbPath.slice(slash + 1),
          scene
        );
        const rawInst = rawContainer.instantiateModelsToScene((n) => `raw_${n}`, false, { doNotInstantiate: true });
        const rawMeshes: Mesh[] = [];
        for (const r of rawInst.rootNodes) {
          if (r instanceof Mesh && r.getTotalVertices() > 0) rawMeshes.push(r);
          for (const c of r.getDescendants(false)) {
            if (c instanceof Mesh && c.getTotalVertices() > 0) rawMeshes.push(c);
          }
        }
        const rawAnim = rawInst.animationGroups.find((g) => g.name.toLowerCase().endsWith('_attack')) ?? rawInst.animationGroups[0];
        if (rawAnim) {
          rawAnim.start(false, 1, rawAnim.from, rawAnim.to);
          rawAnim.goToFrame((rawAnim.from + rawAnim.to) * 0.5);
          rawAnim.pause();
        }
        for (const r of rawInst.rootNodes) r.computeWorldMatrix(true);
        const rawStats = measureAnimatedBounds(rawMeshes);
        for (const g of rawInst.animationGroups) g.dispose();
        for (const sk of rawInst.skeletons) sk.dispose();
        for (const r of rawInst.rootNodes) r.dispose();
        rawContainer.dispose();

        const loader = new UnitModelLoader(scene);
        await loader.preload([spec]);
        const comp = loader.instantiate(spec, 'cmp', 0, 'blue')!;
        const pivot = comp.rootMesh.getChildren()[0] as Mesh;
        pivot.scaling.set(1, 1, 1);
        pivot.position.set(0, 0, 0);
        const compAnim = comp.clipsByName.get('attack') ?? comp.animationGroups[0];
        if (compAnim) {
          compAnim.start(false, 1, compAnim.from, compAnim.to);
          compAnim.goToFrame((compAnim.from + compAnim.to) * 0.5);
          compAnim.pause();
        }
        comp.rootMesh.computeWorldMatrix(true);
        const compStats = measureAnimatedBounds(comp.meshes);

        expect(compStats.tris, `${key} triangle count`).toBe(rawStats.tris);
        expect(Vector3.Distance(rawStats.min, compStats.min), `${key} animated min bound`).toBeLessThan(0.005);
        expect(Vector3.Distance(rawStats.max, compStats.max), `${key} animated max bound`).toBeLessThan(0.005);
        for (const m of comp.meshes) {
          expect(m.isUnIndexed, `${key} ${m.name} should be indexed`).toBe(false);
          expect(m.getTotalIndices(), `${key} ${m.name} indices`).toBeGreaterThan(0);
          expect(m.overrideMaterialSideOrientation, `${key} ${m.name} sideOrientation`).toBe(0);
        }

        comp.dispose();
        comp.rootMesh.dispose();
        loader.dispose();
      }
    } finally {
      SceneLoader.LoadAssetContainerAsync = origLoad;
      scene.dispose();
      engine.dispose();
    }
  });

  it('indexes multi-underscore animation clip names by exact instance prefix', () => {
    const groups = [
      { name: 'champion_1_idle' },
      { name: 'champion_1_cast_q' },
      { name: 'champion_1_cast_w' },
      { name: 'champion_1_cast_e' },
      { name: 'champion_1_cast_r' },
      { name: 'champion_1_emote_joke' },
      { name: 'champion_1_emote_dance' },
      { name: 'champion_1_attack_shockwave' },
    ];
    const indexed = indexAnimationGroups(groups, 'champion_1');
    expect(indexed.get('idle')?.name).toBe('champion_1_idle');
    expect(indexed.get('cast_q')?.name).toBe('champion_1_cast_q');
    expect(indexed.get('cast_w')?.name).toBe('champion_1_cast_w');
    expect(indexed.get('cast_e')?.name).toBe('champion_1_cast_e');
    expect(indexed.get('cast_r')?.name).toBe('champion_1_cast_r');
    expect(indexed.get('emote_joke')?.name).toBe('champion_1_emote_joke');
    expect(indexed.get('emote_dance')?.name).toBe('champion_1_emote_dance');
    expect(indexed.get('attack_shockwave')?.name).toBe('champion_1_attack_shockwave');
  });

  it('preloads and instantiates Ignatius and Lily GLBs with socket nodes and clips intact', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const loader = new UnitModelLoader(scene);
    const publicDir = resolve(__dirname, '../public');
    const origLoad = SceneLoader.LoadAssetContainerAsync;
    SceneLoader.LoadAssetContainerAsync = (async (rootUrl: string, sceneFilename: string, s: Scene) => {
      const diskPath = resolve(publicDir, `.${rootUrl}${sceneFilename}`);
      const buf = readFileSync(diskPath);
      return origLoad('', buf, s, undefined, '.glb');
    }) as typeof SceneLoader.LoadAssetContainerAsync;

    try {
      const ignSpec = UNIT_MODEL_REGISTRY['champion:ignatius']!;
      const lilySpec = UNIT_MODEL_REGISTRY['champion:lily']!;
      await loader.preload([ignSpec, lilySpec]);
      expect(scene.animatables.length).toBe(0);

      const lilyBeforeRender = loader.instantiate(lilySpec, 'lily_before', 1.5);
      expect(lilyBeforeRender).not.toBeNull();
      const pivotBefore = lilyBeforeRender!.rootMesh.getChildren()[0] as Mesh;

      scene.createDefaultCameraOrLight(true, true, true);
      scene.render();
      scene.render();
      expect(scene.animatables.length).toBe(0);

      const ign = loader.instantiate(ignSpec, 'ign_1', 1.6);
      const lily = loader.instantiate(lilySpec, 'lily_1', 1.5);
      expect(ign).not.toBeNull();
      expect(lily).not.toBeNull();
      expect(ign!.meshes.length).toBeGreaterThan(0);
      expect(lily!.meshes.length).toBeGreaterThan(0);
      expect(ign!.muzzleNode).toBeDefined();
      expect(ign!.socketNodes?.grasp_origin).toBeDefined();
      expect(lily!.muzzleNode).toBeDefined();
      expect(lily!.clipsByName.has('move_hop')).toBe(true);

      const pivotAfter = lily!.rootMesh.getChildren()[0] as Mesh;
      expect(pivotAfter.scaling.y).toBeCloseTo(pivotBefore.scaling.y, 4);
      expect(pivotAfter.scaling.y).toBeGreaterThan(1.0);
      expect(pivotAfter.position.y).toBeCloseTo(pivotBefore.position.y, 4);

      lilyBeforeRender?.dispose();
      lilyBeforeRender?.rootMesh.dispose();

      ign?.dispose();
      ign?.rootMesh.dispose();
      lily?.dispose();
      lily?.rootMesh.dispose();
    } finally {
      SceneLoader.LoadAssetContainerAsync = origLoad;
      loader.dispose();
      scene.dispose();
      engine.dispose();
    }
  });
});
