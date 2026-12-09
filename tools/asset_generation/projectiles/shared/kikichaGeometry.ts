import {
  BufferGeometry,
  Color,
  DataTexture,
  Float32BufferAttribute,
  Group,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from 'three';

interface Section {
  z: number;
  innerX: number;
  outerX: number;
  centerY: number;
  halfHeight: number;
}

interface Shell {
  parts: string[];
  facetColors: string[];
  sections: Section[];
}

interface Crystal {
  z: number;
  halfWidth: number;
  halfLength: number;
  rimY: number;
  rimSlope?: number;
  crownY: number;
  baseY: number;
}

interface ProjectileSpec {
  targetId: string;
  componentTree: Array<{ id: string; parent?: string }>;
  geometry: { shells: Shell[]; core: Crystal };
  performanceBudget: { textureResolution: number };
  materials: Array<{ id: string; roughness: number; metalness: number; emissive?: string; emissiveIntensity?: number }>;
}

// Counterclockwise around the flight axis. The high crest and low keel are offset
// to create broad ground-camera-facing facets on each crescent.
const crossSection = [
  [0, 0], [0.17, -0.65], [0.58, -1], [1, 0], [0.79, 0.65], [0.35, 1],
];

function makeAtlas(size: number): DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / (size - 1);
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);
      const pixel = (y * size + x) * 4;
      if (v < 0.7) {
        const grain = 231 + 8 * Math.sin(u * 58 + v * 7)
          + 5 * Math.sin(u * 143 + Math.sin(v * 15)) + 6 * Math.cos(v * 9 - u * 23);
        data.set([grain, grain, grain, 255], pixel);
      } else {
        const facet = Math.min(3, Math.floor(u * 4));
        const shade = Math.min(1, Math.max(0, (v - 0.73) / 0.25));
        data.set([104 + 111 * shade + facet * 4, 19 + 99 * shade + facet * 5, 179 + 62 * shade, 255], pixel);
      }
    }
  }
  const atlas = new DataTexture(data, size, size);
  atlas.name = 'Twilight obsidian and crystal atlas';
  atlas.colorSpace = SRGBColorSpace;
  atlas.generateMipmaps = true;
  atlas.minFilter = LinearMipmapLinearFilter;
  atlas.needsUpdate = true;
  return atlas;
}

function loftShell(shell: Shell, mirrored: boolean): BufferGeometry {
  const { sections, facetColors } = shell;
  const direction = mirrored ? -1 : 1;
  const rings = sections.map(({ z, innerX, outerX, centerY, halfHeight }) =>
    crossSection.map(([x, y]) => new Vector3(
      direction * (innerX + (outerX - innerX) * x),
      centerY + y * halfHeight,
      z,
    )),
  );
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const sides = crossSection.length;
  const lastRing = rings.length - 1;
  const zStart = sections[0].z;
  const zLength = sections[lastRing].z - zStart;

  for (let side = 0; side < sides; side++) {
    const nextSide = (side + 1) % sides;
    const u0 = 0.03 + 0.94 * side / sides;
    const u1 = 0.03 + 0.94 * (side + 1) / sides;
    const tint = new Color(facetColors[side]);

    function vertex(point: Vector3, u: number) {
      positions.push(point.x, point.y, point.z);
      uvs.push(u, 0.04 + 0.61 * (point.z - zStart) / zLength);
      colors.push(tint.r, tint.g, tint.b);
    }

    function triangle(a: Vector3, b: Vector3, c: Vector3, ua: number, ub: number, uc: number) {
      vertex(a, ua);
      if (mirrored) {
        vertex(c, uc);
        vertex(b, ub);
      } else {
        vertex(b, ub);
        vertex(c, uc);
      }
    }

    for (let ring = 0; ring < lastRing; ring++) {
      const a = rings[ring][side];
      const b = rings[ring][nextSide];
      const c = rings[ring + 1][nextSide];
      const d = rings[ring + 1][side];
      // The first and last rings collapse to points, so each cap needs one triangle per face.
      if (ring !== 0) triangle(a, b, c, u0, u1, ring + 1 === lastRing ? (u0 + u1) / 2 : u1);
      if (ring + 1 !== lastRing) triangle(a, c, d, ring === 0 ? (u0 + u1) / 2 : u0, u1, u0);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function makeCrystal({ z, halfWidth, halfLength, rimY, rimSlope = 0, crownY, baseY }: Crystal): BufferGeometry {
  const rim = [
    new Vector3(0, rimY + rimSlope * halfLength, z + halfLength),
    new Vector3(halfWidth, rimY, z),
    new Vector3(0, rimY - rimSlope * halfLength, z - halfLength),
    new Vector3(-halfWidth, rimY, z),
  ];
  const crown = new Vector3(0, crownY, z);
  const base = new Vector3(0, baseY, z);
  const positions: number[] = [];
  const uvs: number[] = [];

  function vertex(point: Vector3, uv: Vector2) {
    positions.push(point.x, point.y, point.z);
    uvs.push(uv.x, uv.y);
  }

  for (let side = 0; side < rim.length; side++) {
    const next = (side + 1) % rim.length;
    const u = (side + 0.5) / rim.length;
    const left = new Vector2(u - 0.07, 0.83);
    const right = new Vector2(u + 0.07, 0.83);
    vertex(rim[side], left);
    vertex(rim[next], right);
    vertex(crown, new Vector2(u, 0.98));
    vertex(rim[next], right);
    vertex(rim[side], left);
    vertex(base, new Vector2(u, 0.74));
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

export function makeKikichaProjectile(spec: ProjectileSpec): Group {
  const root = new Group();
  root.name = spec.targetId;
  const atlas = makeAtlas(spec.performanceBudget.textureResolution);
  const [obsidian, crystal] = spec.materials;
  const shellMaterial = new MeshStandardMaterial({
    name: obsidian.id, roughness: obsidian.roughness, metalness: obsidian.metalness,
    map: atlas, vertexColors: true,
  });
  const parts = new Map<string, Object3D>([['flight_root', root]]);
  for (const shell of spec.geometry.shells) {
    for (const [index, name] of shell.parts.entries()) {
      const part = new Mesh(loftShell(shell, index === 1), shellMaterial);
      part.name = name;
      parts.set(name, part);
    }
  }

  const core = new Mesh(makeCrystal(spec.geometry.core), new MeshStandardMaterial({
    name: crystal.id, roughness: crystal.roughness, metalness: crystal.metalness,
    map: atlas, emissiveMap: atlas, emissive: crystal.emissive, emissiveIntensity: crystal.emissiveIntensity,
  }));
  core.name = 'core';
  parts.set(core.name, core);

  for (const { id, parent } of spec.componentTree) {
    if (!parent) continue;
    const group = parts.get(parent);
    const part = parts.get(id);
    if (!group || !part) throw new Error(`Missing projectile part for ${parent}/${id}`);
    group.add(part);
  }
  return root;
}
