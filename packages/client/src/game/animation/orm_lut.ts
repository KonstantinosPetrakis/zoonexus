import {
  Color3,
  Constants,
  Material,
  Mesh,
  PBRMaterial,
  RawTexture,
  Scene,
  StandardMaterial,
  Texture,
  VertexBuffer,
} from '@babylonjs/core';

const LUT_SIZE = 16;

const sceneOrmLutCache = new WeakMap<Scene, RawTexture>();

/**
 * Returns a shared 16x16 RGBA ORM lookup texture for untextured PBR meshes:
 * - U axis (0..15): metallic (Blue channel)
 * - V axis (0..15): roughness (Green channel)
 * - Red channel: 255 (AO = 1.0)
 * Allows collapsing all non-emissive matte/leather/metal/gloss materials into 1 draw call.
 */
export function getSharedOrmLutTexture(scene: Scene): RawTexture {
  const existing = sceneOrmLutCache.get(scene);
  if (existing && existing.getInternalTexture()) {
    return existing;
  }

  const data = new Uint8Array(LUT_SIZE * LUT_SIZE * 4);
  for (let rIdx = 0; rIdx < LUT_SIZE; rIdx++) {
    const roughByte = Math.round((rIdx * 255) / (LUT_SIZE - 1));
    for (let mIdx = 0; mIdx < LUT_SIZE; mIdx++) {
      const metalByte = Math.round((mIdx * 255) / (LUT_SIZE - 1));
      const offset = (rIdx * LUT_SIZE + mIdx) * 4;
      data[offset] = 255;
      data[offset + 1] = roughByte;
      data[offset + 2] = metalByte;
      data[offset + 3] = 255;
    }
  }

  const tex = RawTexture.CreateRGBATexture(
    data,
    LUT_SIZE,
    LUT_SIZE,
    scene,
    false,
    false,
    Texture.NEAREST_SAMPLINGMODE,
    Constants.TEXTURETYPE_UNSIGNED_INT
  );
  tex.name = 'shared_unit_orm_lut_16x16';
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 1;
  sceneOrmLutCache.set(scene, tex);
  scene.onDisposeObservable.addOnce(() => {
    sceneOrmLutCache.delete(scene);
  });
  return tex;
}

export function isUntexturedOpaquePbr(mat: Material | null, mesh: Mesh): mat is PBRMaterial {
  if (!(mat instanceof PBRMaterial)) return false;
  if (
    mat.albedoTexture ||
    mat.bumpTexture ||
    mat.metallicTexture ||
    mat.emissiveTexture ||
    mat.ambientTexture ||
    mat.opacityTexture ||
    mat.reflectivityTexture ||
    mat.microSurfaceTexture ||
    mat.detailMap.isEnabled ||
    mat.clearCoat.isEnabled ||
    mat.subSurface.isRefractionEnabled ||
    mat.subSurface.isTranslucencyEnabled
  ) {
    return false;
  }
  return !mat.needAlphaBlendingForMesh(mesh) && mat.alpha >= 0.99;
}

export function hasMaterialEmissive(mat: PBRMaterial): boolean {
  const em = mat.emissiveColor;
  return (em.r > 0.001 || em.g > 0.001 || em.b > 0.001) && mat.emissiveIntensity > 0.001;
}

export function bakeAlbedoAndOrmLutIntoMesh(
  mesh: Mesh,
  albedo: Color3,
  metallic: number,
  roughness: number
): void {
  const count = mesh.getTotalVertices();
  if (count <= 0) return;

  // Bake linear albedo into stride-4 COLOR_0
  const existing = mesh.getVerticesData(VertexBuffer.ColorKind);
  const srcStride = mesh.getVertexBuffer(VertexBuffer.ColorKind)?.getSize() ?? 0;
  const rgba = new Float32Array(count * 4);
  if (!existing || srcStride < 3) {
    for (let i = 0; i < count; i++) {
      const o = i * 4;
      rgba[o] = albedo.r;
      rgba[o + 1] = albedo.g;
      rgba[o + 2] = albedo.b;
      rgba[o + 3] = 1;
    }
  } else if (srcStride === 3) {
    for (let i = 0; i < count; i++) {
      const s = i * 3;
      const o = i * 4;
      rgba[o] = existing[s]! * albedo.r;
      rgba[o + 1] = existing[s + 1]! * albedo.g;
      rgba[o + 2] = existing[s + 2]! * albedo.b;
      rgba[o + 3] = 1;
    }
  } else {
    for (let i = 0; i < count; i++) {
      const o = i * 4;
      rgba[o] = existing[o]! * albedo.r;
      rgba[o + 1] = existing[o + 1]! * albedo.g;
      rgba[o + 2] = existing[o + 2]! * albedo.b;
      rgba[o + 3] = existing[o + 3]!;
    }
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, rgba, false, 4);

  // Encode (metallic, roughness) as UV texel center into the 16x16 ORM LUT
  const clampedM = Math.max(0, Math.min(1, metallic));
  const clampedR = Math.max(0, Math.min(1, roughness));
  const u = (Math.round(clampedM * (LUT_SIZE - 1)) + 0.5) / LUT_SIZE;
  const v = (Math.round(clampedR * (LUT_SIZE - 1)) + 0.5) / LUT_SIZE;
  const uvs = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    uvs[i * 2] = u;
    uvs[i * 2 + 1] = v;
  }
  mesh.setVerticesData(VertexBuffer.UVKind, uvs, false, 2);

  if (mesh.isVerticesDataPresent(VertexBuffer.UV2Kind)) {
    mesh.removeVerticesData(VertexBuffer.UV2Kind);
  }
  if (mesh.isVerticesDataPresent(VertexBuffer.TangentKind)) {
    mesh.removeVerticesData(VertexBuffer.TangentKind);
  }
}

export function createOrmLutPbrMaterial(
  name: string,
  scene: Scene,
  backFaceCulling: boolean,
  maxLights = 4
): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  mat.albedoColor = Color3.White();
  mat.metallic = 1.0;
  mat.roughness = 1.0;
  mat.metallicTexture = getSharedOrmLutTexture(scene);
  mat.useRoughnessFromMetallicTextureAlpha = false;
  mat.useRoughnessFromMetallicTextureGreen = true;
  mat.useMetallnessFromMetallicTextureBlue = true;
  mat.useAmbientOcclusionFromMetallicTextureRed = false;
  mat.backFaceCulling = backFaceCulling;
  mat.twoSidedLighting = !backFaceCulling;
  mat.maxSimultaneousLights = maxLights;
  return mat;
}

export function configureUnitLighting(mat: Material, maxLights = 4): void {
  if (mat instanceof PBRMaterial || mat instanceof StandardMaterial) {
    mat.maxSimultaneousLights = maxLights;
  }
  if (mat instanceof PBRMaterial && mat.backFaceCulling) {
    mat.twoSidedLighting = false;
  }
}

export function ensureMeshIndexed(mesh: Mesh): void {
  const count = mesh.getTotalVertices();
  if (count <= 0) return;
  const existing = mesh.getIndices();
  if (!mesh.isUnIndexed && existing && existing.length > 0) return;
  const indices = count <= 65535 ? new Uint16Array(count) : new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    indices[i] = i;
  }
  mesh.isUnIndexed = false;
  mesh.setIndices(indices);
}

/**
 * Welds duplicate vertices into indexed geometry while preserving Position, Normal,
 * optional UV (stride 2), optional Color (stride 3/4), and optional skinning attributes.
 */
export function weldAndIndexMesh(mesh: Mesh): void {
  const count = mesh.getTotalVertices();
  if (count < 120) return;
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  if (!pos) return;
  if (
    mesh.isVerticesDataPresent(VertexBuffer.UV2Kind) ||
    mesh.isVerticesDataPresent(VertexBuffer.TangentKind) ||
    mesh.isVerticesDataPresent(VertexBuffer.MatricesIndicesExtraKind) ||
    mesh.isVerticesDataPresent(VertexBuffer.MatricesWeightsExtraKind)
  ) {
    return;
  }
  const norm = mesh.getVerticesData(VertexBuffer.NormalKind);
  const uv = mesh.getVerticesData(VertexBuffer.UVKind);
  const col = mesh.getVerticesData(VertexBuffer.ColorKind);
  const colStride = mesh.getVertexBuffer(VertexBuffer.ColorKind)?.getSize() ?? 0;
  const bi = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind);
  const bw = mesh.getVerticesData(VertexBuffer.MatricesWeightsKind);

  const srcIndices = mesh.isUnIndexed ? null : mesh.getIndices();
  const idxCount = srcIndices && srcIndices.length > 0 ? srcIndices.length : count;
  const oldToNew = new Int32Array(count).fill(-1);
  const vertMap = new Map<string, number>();
  const uniqueOrder: number[] = [];

  for (let i = 0; i < count; i++) {
    const p3 = i * 3;
    let key = `${Math.round(pos[p3]! * 1e4)},${Math.round(pos[p3 + 1]! * 1e4)},${Math.round(pos[p3 + 2]! * 1e4)}`;
    if (norm) {
      key += `|${Math.round(norm[p3]! * 1e3)},${Math.round(norm[p3 + 1]! * 1e3)},${Math.round(norm[p3 + 2]! * 1e3)}`;
    }
    if (uv) {
      const u2 = i * 2;
      key += `|${Math.round(uv[u2]! * 1e3)},${Math.round(uv[u2 + 1]! * 1e3)}`;
    }
    if (col && colStride >= 3) {
      const cOff = i * colStride;
      key += `|${Math.round(col[cOff]! * 255)},${Math.round(col[cOff + 1]! * 255)},${Math.round(col[cOff + 2]! * 255)}`;
      if (colStride >= 4) {
        key += `,${Math.round(col[cOff + 3]! * 255)}`;
      }
    }
    if (bi && bw) {
      const b4 = i * 4;
      key += `|${bi[b4]},${bi[b4 + 1]},${bi[b4 + 2]},${bi[b4 + 3]}:${Math.round(bw[b4]! * 1e3)},${Math.round(bw[b4 + 1]! * 1e3)},${Math.round(bw[b4 + 2]! * 1e3)},${Math.round(bw[b4 + 3]! * 1e3)}`;
    }
    let idx = vertMap.get(key);
    if (idx === undefined) {
      idx = uniqueOrder.length;
      vertMap.set(key, idx);
      uniqueOrder.push(i);
    }
    oldToNew[i] = idx;
  }

  const uCount = uniqueOrder.length;
  if (uCount >= count * 0.85) return;

  const nextIndices = uCount <= 65535 ? new Uint16Array(idxCount) : new Uint32Array(idxCount);
  if (srcIndices && srcIndices.length > 0) {
    for (let j = 0; j < idxCount; j++) {
      nextIndices[j] = oldToNew[srcIndices[j]!]!;
    }
  } else {
    for (let j = 0; j < idxCount; j++) {
      nextIndices[j] = oldToNew[j]!;
    }
  }

  const remap = (src: Float32Array | readonly number[], stride: number): Float32Array => {
    const dst = new Float32Array(uCount * stride);
    for (let u = 0; u < uCount; u++) {
      const s = uniqueOrder[u]! * stride;
      const d = u * stride;
      for (let k = 0; k < stride; k++) dst[d + k] = src[s + k]!;
    }
    return dst;
  };

  mesh.setVerticesData(VertexBuffer.PositionKind, remap(pos, 3), false, 3);
  if (norm) mesh.setVerticesData(VertexBuffer.NormalKind, remap(norm, 3), false, 3);
  if (uv) mesh.setVerticesData(VertexBuffer.UVKind, remap(uv, 2), false, 2);
  if (col && colStride >= 3) mesh.setVerticesData(VertexBuffer.ColorKind, remap(col, colStride), false, colStride);
  if (bi) mesh.setVerticesData(VertexBuffer.MatricesIndicesKind, remap(bi, 4), false, 4);
  if (bw) mesh.setVerticesData(VertexBuffer.MatricesWeightsKind, remap(bw, 4), false, 4);
  mesh.isUnIndexed = false;
  mesh.setIndices(nextIndices);
}
