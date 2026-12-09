import {
  AbstractMesh,
  InstancedMesh,
  Material,
  Mesh,
  MeshBuilder,
  MultiMaterial,
  PBRBaseMaterial,
  Scene,
  ShaderMaterial,
  ShadowGenerator,
  VertexBuffer,
} from '@babylonjs/core';

const SHADER_PREWARM_BATCH_SIZE = 6;
const SHADER_COMPILE_TIMEOUT_MS = 3000;

async function compileSafe(
  material: Material,
  mesh: AbstractMesh,
  useInstances: boolean
): Promise<void> {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  try {
    const compilePromise = material.forceCompilationAsync(mesh, { useInstances });
    const timeoutPromise = new Promise<void>((resolve) => {
      timerId = setTimeout(resolve, SHADER_COMPILE_TIMEOUT_MS);
    });
    await Promise.race([compilePromise, timeoutPromise]);
  } catch {
    // Scene disposal or unsupported fallback during teardown should not block loading.
  } finally {
    if (timerId !== undefined) clearTimeout(timerId);
  }
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export interface PrewarmExtraMeshes {
  unitMeshes?: readonly AbstractMesh[];
  unitMaterialPairs?: ReadonlyArray<{ material: Material; mesh: AbstractMesh; stealth?: boolean }>;
  championStealthMeshes?: readonly AbstractMesh[];
  shadowAndOutlineMeshes?: readonly AbstractMesh[];
}

/**
 * Pre-compiles shader permutations for all arena meshes, unbound runtime materials
 * (units, stasis, VFX), and the translucent bush alpha-blend state during loading
 * so gameplay never hitches on lazy WebGL shader compilation.
 */
export async function prewarmSceneShaders(
  scene: Scene,
  bushMeshes: ReadonlyMap<string, Mesh[]>,
  onProgress?: (compiled: number, total: number) => void,
  extra?: PrewarmExtraMeshes
): Promise<void> {
  if (scene.isDisposed) return;

  const opaqueTargets: Array<{ material: Material; mesh: AbstractMesh; useInstances: boolean }> = [];
  const stealthTargets: Array<{ material: Material; mesh: AbstractMesh }> = [];
  const compiledMeshVariants = new Set<string>();
  const compiledStealthVariants = new Set<string>();
  const compiledMaterialIds = new Set<number>();

  const collectOpaquePair = (mat: Material, mesh: AbstractMesh) => {
    compiledMaterialIds.add(mat.uniqueId);
    if (mat.isFrozen) return;
    const useInstances =
      mesh instanceof InstancedMesh ||
      mesh.hasThinInstances ||
      mesh.bakedVertexAnimationManager != null;
    const hasColor = mesh.isVerticesDataPresent(VertexBuffer.ColorKind) ? 1 : 0;
    const boneInfluencers = mesh.skeleton ? mesh.numBoneInfluencers : 0;
    const key = `${mat.uniqueId}:${useInstances ? 1 : 0}:${hasColor}:${boneInfluencers}`;
    if (compiledMeshVariants.has(key)) return;

    compiledMeshVariants.add(key);
    opaqueTargets.push({ material: mat, mesh, useInstances });
  };

  const collectStealthPair = (mat: Material, mesh: AbstractMesh) => {
    if (mat.isFrozen) return;
    if (!(mat instanceof PBRBaseMaterial) || mat.transparencyMode != null || mat.alpha < 0.99) {
      return;
    }
    const hasColor = mesh.isVerticesDataPresent(VertexBuffer.ColorKind) ? 1 : 0;
    const boneInfluencers = mesh.skeleton ? mesh.numBoneInfluencers : 0;
    const key = `${mat.uniqueId}:${hasColor}:${boneInfluencers}`;
    if (compiledStealthVariants.has(key)) return;
    compiledStealthVariants.add(key);
    stealthTargets.push({ material: mat, mesh });
  };

  const collectOpaqueMesh = (mesh: AbstractMesh) => {
    const rootMat = mesh.material;
    if (!rootMat || mesh.isDisposed() || mesh.getTotalVertices() <= 0) return;

    const mats = rootMat instanceof MultiMaterial ? rootMat.subMaterials : [rootMat];
    for (const mat of mats) {
      if (!mat) continue;
      collectOpaquePair(mat, mesh);
    }
  };

  for (const mesh of scene.meshes) {
    collectOpaqueMesh(mesh);
  }
  if (extra?.unitMeshes) {
    // Prewarm preloaded champion & jungle monster AssetContainer meshes with their real
    // skinned/vertex-color attributes instead of falling back to an unskinned sphere probe.
    for (const mesh of extra.unitMeshes) {
      collectOpaqueMesh(mesh);
    }
  }
  if (extra?.unitMaterialPairs) {
    // Prewarm team-tinted cloned unit materials against their real skinned meshes (opaque + stealth).
    for (const pair of extra.unitMaterialPairs) {
      if (pair.mesh.isDisposed() || pair.mesh.getTotalVertices() <= 0) continue;
      collectOpaquePair(pair.material, pair.mesh);
      if (pair.stealth) {
        collectStealthPair(pair.material, pair.mesh);
      }
    }
  }

  if (extra?.championStealthMeshes) {
    for (const mesh of extra.championStealthMeshes) {
      const rootMat = mesh.material;
      if (!rootMat || mesh.getTotalVertices() <= 0) continue;
      const mats = rootMat instanceof MultiMaterial ? rootMat.subMaterials : [rootMat];
      for (const mat of mats) {
        if (!mat) continue;
        collectStealthPair(mat, mesh);
      }
    }
  }

  // Compile materials created ahead of first entity spawn (capsules, spheres, stasis).
  const unboundMaterials = scene.materials.filter(
    (mat) =>
      !compiledMaterialIds.has(mat.uniqueId) &&
      !mat.isFrozen &&
      !(mat instanceof MultiMaterial) &&
      !(mat instanceof ShaderMaterial)
  );
  let probeMesh: Mesh | null = null;
  let stealthProbeMesh: Mesh | null = null;
  if (unboundMaterials.length > 0 && !scene.isDisposed) {
    probeMesh = MeshBuilder.CreateSphere(
      '__shader_prewarm_probe',
      { diameter: 0.1, segments: 4 },
      scene
    );
    probeMesh.isVisible = false;
    probeMesh.isPickable = false;
    for (const mat of unboundMaterials) {
      opaqueTargets.push({ material: mat, mesh: probeMesh, useInstances: false });
      if (mat instanceof PBRBaseMaterial && mat.transparencyMode == null && mat.alpha >= 0.99) {
        if (!stealthProbeMesh) {
          stealthProbeMesh = MeshBuilder.CreateSphere(
            '__shader_prewarm_stealth_probe',
            { diameter: 0.1, segments: 4 },
            scene
          );
          stealthProbeMesh.isVisible = false;
          stealthProbeMesh.isPickable = false;
          stealthProbeMesh.visibility = 0.52;
        }
        opaqueTargets.push({ material: mat, mesh: stealthProbeMesh, useInstances: false });
      }
    }
  }

  // Collect bush alpha-blend (and opaque exit) targets up front so total shader count is exact.
  const prewarmedBushBlendMaterials = new Set<number>();
  const bushTargets: Array<{ material: Material; mesh: Mesh }> = [];
  const bushOpaqueTargets: Array<{ material: Material; mesh: Mesh }> = [];
  for (const meshes of bushMeshes.values()) {
    for (const mesh of meshes) {
      const mat = mesh.material;
      if (!mat || prewarmedBushBlendMaterials.has(mat.uniqueId)) continue;
      prewarmedBushBlendMaterials.add(mat.uniqueId);
      bushTargets.push({ material: mat, mesh });
      if (mat.transparencyMode !== Material.MATERIAL_OPAQUE) {
        bushOpaqueTargets.push({ material: mat, mesh });
      }
    }
  }

  const totalShaders =
    opaqueTargets.length + stealthTargets.length + bushTargets.length + bushOpaqueTargets.length;
  let compiledShaders = 0;
  onProgress?.(0, totalShaders);

  const bushAlphaRestores: Array<{
    material: Material;
    alpha: number;
    transparencyMode: number | null;
  }> = [];
  const stealthVisibilityRestores: Array<{ mesh: AbstractMesh; visibility: number }> = [];

  try {
    // Finish opaque/default shader compilation before switching bush materials to ALPHABLEND.
    // Batching with a brief yield lets React repaint the loading bar between GPU compiles.
    for (let i = 0; i < opaqueTargets.length; i += SHADER_PREWARM_BATCH_SIZE) {
      if (scene.isDisposed) return;
      const batch = opaqueTargets.slice(i, i + SHADER_PREWARM_BATCH_SIZE);
      await Promise.all(
        batch.map(async (target) => {
          await compileSafe(target.material, target.mesh, target.useInstances);
          compiledShaders += 1;
        })
      );
      onProgress?.(compiledShaders, totalShaders);
      if (i + SHADER_PREWARM_BATCH_SIZE < opaqueTargets.length) {
        await yieldToEventLoop();
      }
    }

    if (scene.isDisposed) return;

    // Pre-compile skinned stealth (visibility < 1) shader permutations so first bush entry never stalls.
    if (stealthTargets.length > 0) {
      const seenMeshes = new Set<AbstractMesh>();
      for (const target of stealthTargets) {
        if (!seenMeshes.has(target.mesh)) {
          seenMeshes.add(target.mesh);
          stealthVisibilityRestores.push({ mesh: target.mesh, visibility: target.mesh.visibility });
          target.mesh.visibility = 0.52;
        }
      }
      for (let i = 0; i < stealthTargets.length; i += SHADER_PREWARM_BATCH_SIZE) {
        if (scene.isDisposed) return;
        const batch = stealthTargets.slice(i, i + SHADER_PREWARM_BATCH_SIZE);
        await Promise.all(
          batch.map(async (target) => {
            await compileSafe(target.material, target.mesh, false);
            compiledShaders += 1;
          })
        );
        onProgress?.(compiledShaders, totalShaders);
        if (i + SHADER_PREWARM_BATCH_SIZE < stealthTargets.length) {
          await yieldToEventLoop();
        }
      }
      for (const entry of stealthVisibilityRestores) {
        entry.mesh.visibility = entry.visibility;
      }
      stealthVisibilityRestores.length = 0;
    }

    if (scene.isDisposed) return;

    for (const target of bushTargets) {
      bushAlphaRestores.push({
        material: target.material,
        alpha: target.material.alpha,
        transparencyMode: target.material.transparencyMode,
      });
      target.material.alpha = 0.42;
      target.material.transparencyMode = Material.MATERIAL_ALPHABLEND;
    }

    for (let i = 0; i < bushTargets.length; i += SHADER_PREWARM_BATCH_SIZE) {
      if (scene.isDisposed) return;
      const batch = bushTargets.slice(i, i + SHADER_PREWARM_BATCH_SIZE);
      await Promise.all(
        batch.map(async (target) => {
          await compileSafe(target.material, target.mesh, false);
          compiledShaders += 1;
        })
      );
      onProgress?.(compiledShaders, totalShaders);
      if (i + SHADER_PREWARM_BATCH_SIZE < bushTargets.length) {
        await yieldToEventLoop();
      }
    }

    if (scene.isDisposed) return;

    if (bushOpaqueTargets.length > 0) {
      for (const target of bushOpaqueTargets) {
        target.material.alpha = 1.0;
        target.material.transparencyMode = Material.MATERIAL_OPAQUE;
      }
      for (let i = 0; i < bushOpaqueTargets.length; i += SHADER_PREWARM_BATCH_SIZE) {
        if (scene.isDisposed) return;
        const batch = bushOpaqueTargets.slice(i, i + SHADER_PREWARM_BATCH_SIZE);
        await Promise.all(
          batch.map(async (target) => {
            await compileSafe(target.material, target.mesh, false);
            compiledShaders += 1;
          })
        );
        onProgress?.(compiledShaders, totalShaders);
        if (i + SHADER_PREWARM_BATCH_SIZE < bushOpaqueTargets.length) {
          await yieldToEventLoop();
        }
      }
    }

    // Pre-compile ShadowGenerator depth shaders and OutlineRenderer shaders so first camera pans,
    // lantern slot swaps, actor shadow updates, and hover outlines never trigger synchronous compiles.
    if (!scene.isDisposed && scene.getEngine().name !== 'NullEngine') {
      await prewarmShadowAndOutlineShaders(scene, extra?.shadowAndOutlineMeshes);
    }
  } finally {
    for (const entry of stealthVisibilityRestores) {
      entry.mesh.visibility = entry.visibility;
    }
    for (const entry of bushAlphaRestores) {
      entry.material.alpha = entry.alpha;
      entry.material.transparencyMode = entry.transparencyMode;
    }
    probeMesh?.dispose();
    stealthProbeMesh?.dispose();
  }
}

async function prewarmShadowAndOutlineShaders(
  scene: Scene,
  extraMeshes?: readonly AbstractMesh[]
): Promise<void> {
  const shadowGenerators: ShadowGenerator[] = [];
  for (const light of scene.lights) {
    const sg = light.getShadowGenerator();
    if (sg instanceof ShadowGenerator) {
      shadowGenerators.push(sg);
    }
  }

  const outlineRenderer = scene.getOutlineRenderer();
  const seenOutline = new Set<string>();
  const pendingShadowChecks: Array<() => boolean> = [];

  let prewarmedSpotSlot = false;
  for (const sg of shadowGenerators) {
    const light = sg.getLight();
    const isActorShadow = light.name === 'Harvest Valley moving shadows';
    const isLanternSlot = light.name.startsWith('Harvest Valley lantern slot');
    if (isLanternSlot) {
      if (prewarmedSpotSlot) continue;
      prewarmedSpotSlot = true;
    }
    const seen = new Set<string>();
    const map = sg.getShadowMap();
    const list = map?.renderList;
    const customList = map?.getCustomRenderList?.(0, map.renderList, map.renderList?.length ?? 0);
    const candidates: AbstractMesh[] = [];
    if (list && list.length > 0) {
      for (let i = 0; i < list.length; i++) candidates.push(list[i]!);
    }
    if (customList && customList.length > 0) {
      for (let i = 0; i < customList.length; i++) candidates.push(customList[i]!);
    }
    if (light.name === 'HV_Moon') {
      // Prewarm every arena shadow-caster permutation (both frozen props and non-frozen objectives).
      for (let i = 0; i < scene.meshes.length; i++) {
        const m = scene.meshes[i]!;
        if (m.isVisible && !m.skeleton && m.getTotalVertices() > 0 && m.layerMask !== 0) {
          candidates.push(m);
        }
      }
    }
    if (isActorShadow && extraMeshes) {
      for (let i = 0; i < extraMeshes.length; i++) candidates.push(extraMeshes[i]!);
    }

    for (let i = 0; i < candidates.length; i++) {
      const mesh = candidates[i]!;
      if (mesh.isDisposed() || mesh.getTotalVertices() <= 0 || !mesh.subMeshes || mesh.subMeshes.length === 0) {
        continue;
      }
      const useInstances =
        mesh instanceof InstancedMesh ||
        mesh.hasThinInstances ||
        mesh.bakedVertexAnimationManager != null ||
        mesh.name.startsWith('vat_shadow_proxy_');
      const boneInfluencers = mesh.skeleton ? mesh.numBoneInfluencers : 0;
      const hasVat = mesh.bakedVertexAnimationManager ? 1 : 0;
      const hasAlpha = mesh.material?.needAlphaTesting() ? 1 : 0;
      const hasUv = mesh.isVerticesDataPresent('uv') ? 1 : 0;
      const key = `${useInstances ? 1 : 0}:${boneInfluencers}:${hasVat}:${hasAlpha}:${hasUv}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const subMesh = mesh.subMeshes[0]!;
      pendingShadowChecks.push(() => {
        if (scene.isDisposed || mesh.isDisposed()) return true;
        return sg.isReady(subMesh, useInstances, false);
      });
    }
  }

  const outlineCandidates: AbstractMesh[] = [...scene.meshes];
  if (extraMeshes) {
    for (let i = 0; i < extraMeshes.length; i++) outlineCandidates.push(extraMeshes[i]!);
  }
  for (let i = 0; i < outlineCandidates.length; i++) {
    const mesh = outlineCandidates[i]!;
    if (mesh.isDisposed() || mesh.getTotalVertices() <= 0 || !mesh.subMeshes || mesh.subMeshes.length === 0) {
      continue;
    }
    if (mesh.bakedVertexAnimationManager != null || mesh.name.startsWith('vat_shadow_proxy_')) {
      continue;
    }
    const key = `${mesh.skeleton ? mesh.numBoneInfluencers : 0}:${mesh.hasThinInstances ? 1 : 0}`;
    if (seenOutline.has(key)) continue;
    seenOutline.add(key);
    const subMesh = mesh.subMeshes[0]!;
    pendingShadowChecks.push(() => {
      if (scene.isDisposed || mesh.isDisposed()) return true;
      return outlineRenderer.isReady(subMesh, false);
    });
  }

  if (pendingShadowChecks.length === 0) return;

  const deadline = Date.now() + SHADER_COMPILE_TIMEOUT_MS;
  while (Date.now() < deadline && !scene.isDisposed) {
    let allReady = true;
    for (let i = 0; i < pendingShadowChecks.length; i++) {
      if (!pendingShadowChecks[i]!()) {
        allReady = false;
      }
    }
    if (allReady) break;
    await yieldToEventLoop();
  }
}
