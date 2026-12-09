import { existsSync, openSync, readSync, closeSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface GltfJson {
  nodes?: Array<{ name?: string; mesh?: number; children?: number[]; skin?: number }>;
  meshes?: Array<{
    name?: string;
    primitives?: Array<{ material?: number; attributes?: Record<string, number> }>;
  }>;
  materials?: Array<{
    name?: string;
    emissiveFactor?: number[];
    emissiveTexture?: { index: number };
    extensions?: Record<string, unknown>;
    pbrMetallicRoughness?: {
      baseColorFactor?: number[];
      baseColorTexture?: { index: number };
      metallicRoughnessTexture?: { index: number };
      roughnessFactor?: number;
      metallicFactor?: number;
    };
  }>;
}

function readGlbJson(filePath: string): GltfJson {
  const fd = openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(20);
    readSync(fd, header, 0, 20, 0);
    const jsonLen = header.readUInt32LE(12);
    const jsonBuf = Buffer.alloc(jsonLen);
    readSync(fd, jsonBuf, 0, jsonLen, 20);
    return JSON.parse(jsonBuf.toString('utf8')) as GltfJson;
  } finally {
    closeSync(fd);
  }
}

describe('Prop GLB material integrity (light_firefly_jar_post)', () => {
  it('separates non-emissive iron/slate matte from colored jar glazing in light_firefly_jar_post.glb', () => {
    const propPath = resolve(__dirname, '../../../tools/map_generation/harvest_valley/light_firefly_jar_post.glb');
    if (!existsSync(propPath)) return;

    const gltf = readGlbJson(propPath);
    const matte = gltf.materials?.find((m) => m.name?.includes('Hammered bronze'));
    expect(matte).toBeDefined();
    expect(matte?.emissiveTexture).toBeUndefined();
    const matteEmit = matte?.emissiveFactor ?? [0, 0, 0];
    expect(Math.max(...matteEmit)).toBe(0);

    const glass = gltf.materials?.find((m) => m.name?.includes('Tinted jar glazing'));
    expect(glass).toBeDefined();
    expect(glass?.emissiveFactor).toBeDefined();
    const glassEmit = glass?.emissiveFactor ?? [0, 0, 0];
    expect(glassEmit[0]).toBeGreaterThan(glassEmit[2]);
  });

  it('keeps altar and camp lamp nodes in harvest_valley.glb free of white emissive materials', () => {
    const arenaPath = resolve(__dirname, '../public/models/harvest_valley.glb');
    if (!existsSync(arenaPath)) return;

    const gltf = readGlbJson(arenaPath);
    const nodes = gltf.nodes ?? [];
    const meshes = gltf.meshes ?? [];
    const materials = gltf.materials ?? [];

    const summary: Array<{
      node: string;
      mesh: string;
      mat: string;
      emit?: number[];
    }> = [];
    const visit = (nodeIdx: number, inLampTree: boolean) => {
      const node = nodes[nodeIdx];
      if (!node) return;
      const name = node.name ?? '';
      const matched =
        inLampTree ||
        name.toLowerCase().includes('altar_west') ||
        name.toLowerCase().includes('altar_east') ||
        name.toLowerCase().includes('firefly');
      if (matched && node.mesh !== undefined) {
        const mesh = meshes[node.mesh];
        for (const prim of mesh?.primitives ?? []) {
          const mat = prim.material !== undefined ? materials[prim.material] : undefined;
          summary.push({
            node: name,
            mesh: mesh?.name ?? '',
            mat: mat?.name ?? '',
            emit: mat?.emissiveFactor,
          });
        }
      }
      for (const child of node.children ?? []) visit(child, matched);
    };
    for (let i = 0; i < nodes.length; i++) visit(i, false);

    expect(summary.length).toBeGreaterThan(0);
    for (const item of summary) {
      expect(item.mat, `Node ${item.node} (${item.mesh}) is missing a material`).not.toBe('');
      expect(item.mesh.toLowerCase()).not.toContain('icosphere');
      const e = item.emit ?? [0, 0, 0];
      const isPureWhiteEmissive = e[0]! > 0.8 && e[1]! > 0.8 && e[2]! > 0.8;
      expect(isPureWhiteEmissive, `Node ${item.node} (${item.mat}) has white emissiveFactor=${JSON.stringify(e)}`).toBe(false);
    }
  });
});
