import { BufferGeometry, Color, Float32BufferAttribute, Group, MathUtils, Mesh, MeshStandardMaterial, Quaternion, Vector2, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const outline = [
  [-1.76, -0.31], [-1.37, -0.89], [-0.51, -1.13], [0.64, -1.04], [1.71, -0.42],
  [1.58, 0.35], [0.83, 0.83], [-0.42, 1.04], [-1.37, 0.83], [-1.78, 0.26],
].map(([x, z]) => new Vector2(x, z));

const fractureSites = [
  [-1.46, -0.55], [-0.98, -0.61], [-0.44, -0.78], [0.18, -0.66], [0.83, -0.55], [1.43, -0.31],
  [-1.46, 0.23], [-1.07, 0.64], [-0.53, 0.31], [0.02, 0.67], [0.59, 0.48], [1.08, 0.53],
].map(([x, z]) => new Vector2(x, z));

const chips = [
  [-1.98, 0.29, 0.13, 0.07], [-1.77, -0.71, 0.21, 0.13], [-1.25, 1.06, 0.22, 0.16],
  [-0.97, 1.24, 0.09, 0.07], [0.94, 1.01, 0.19, 0.11], [1.32, 0.86, 0.15, 0.09], [1.92, 0.24, 0.10, 0.06],
];

const crystals = [
  { x: 0.24, z: 0.09, radius: 0.25, height: 1.24, leanX: 0.38, leanZ: -0.14 },
  { x: -0.29, z: -0.13, radius: 0.17, height: 0.71, leanX: 0.09, leanZ: 0.09 },
  { x: 0.52, z: 0.25, radius: 0.13, height: 0.45, leanX: 0.06, leanZ: 0.14 },
  { x: 0.87, z: 0.17, radius: 0.14, height: 0.67, leanX: 0.19, leanZ: -0.06 },
  { x: -0.63, z: -0.22, radius: 0.11, height: 0.29, leanX: -0.08, leanZ: 0.03 },
];

const basaltPalette = ['#35373c', '#45454b', '#4b4d51', '#31333b', '#53504f'].map((color) => new Color(color));
const mineralPalette = ['#10371d', '#34751d', '#6bb525', '#b0ed41'].map((color) => new Color(color));
const crystalPalette = ['#206928', '#338d2b', '#4d982c', '#76c52e', '#93d944', '#4bac30'].map((color) => new Color(color));

function variation(seed: number): number {
  const value = Math.sin(seed * 127.1 + 74.7) * 43758.5453;
  return value - Math.floor(value);
}

function clipPolygon(points: readonly Vector2[], signedDistance: (point: Vector2) => number): Vector2[] {
  const clipped: Vector2[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const da = signedDistance(a);
    const db = signedDistance(b);
    if (da <= 0) clipped.push(a.clone());
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) clipped.push(a.clone().lerp(b, da / (da - db)));
  }
  return clipped;
}

function deckHeight(point: Vector2): number {
  const heel = MathUtils.clamp((1.71 - point.x) / 3.49, 0, 1);
  let rimDistance = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const vertex = outline[i];
    const next = outline[(i + 1) % outline.length];
    const dx = next.x - vertex.x;
    const dz = next.y - vertex.y;
    rimDistance = Math.min(rimDistance, (dx * (point.y - vertex.y) - dz * (point.x - vertex.x)) / Math.hypot(dx, dz));
  }
  const rimDrop = (0.32 + heel * 0.25) * (1 - MathUtils.smoothstep(rimDistance, 0, 0.53));
  return 0.42 + 1.38 * Math.pow(heel, 1.15) - 0.115 * point.y
    + 0.085 * Math.sin(point.x * 2.8 + point.y * 3) - rimDrop;
}

// Each polygon is counterclockwise in the ground plane. The ring stack forms a closed, faceted solid.
function bevelledSolid(rings: Vector3[][], palette: Color[], seed: number, mineral = false): BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const normals: number[] = [];
  const normal = new Vector3();
  const edge = new Vector3();
  function face(a: Vector3, b: Vector3, c: Vector3, shade: number, facet: number) {
    normal.subVectors(b, a).cross(edge.subVectors(c, a));
    if (normal.lengthSq() < 1e-12) return;
    normal.normalize();
    const tone = palette[Math.floor(variation(seed + facet) * palette.length)];
    for (const point of [a, b, c]) {
      positions.push(point.x, point.y, point.z);
      normals.push(normal.x, normal.y, normal.z);
      const mottling = mineral ? 1 : 0.78 + 0.22 * variation(point.x * 9 + point.z * 12 + seed);
      colors.push(tone.r * shade * mottling, tone.g * shade * mottling, tone.b * shade * mottling);
    }
  }

  const slices = rings[0].length;
  for (let row = 1; row < rings.length; row++) {
    const lower = rings[row - 1];
    const upper = rings[row];
    for (let i = 0; i < slices; i++) {
      const next = (i + 1) % slices;
      const tone = row === rings.length - 1 ? 1.14 : 0.62 + 0.35 * variation(seed + row * 37 + i * 7);
      face(lower[i], upper[i], upper[next], tone, row * 41 + i);
      face(lower[i], upper[next], lower[next], tone * 0.92, row * 41 + i);
    }
  }
  const bottom = rings[0];
  const top = rings[rings.length - 1];
  const center = top.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(slices);
  center.y += mineral ? 0.022 : 0.055;
  for (let i = 0; i < slices; i++) face(center, top[(i + 1) % slices], top[i], 1, i + 303);
  for (let i = 1; i < slices - 1; i++) face(bottom[0], bottom[i], bottom[i + 1], 0.55, i + 401);

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  return geometry;
}

function rockCell(points: Vector2[], seed: number, mineral = false, chipHeight = 0): BufferGeometry {
  const center = points.reduce((sum, point) => sum.add(point), new Vector2()).divideScalar(points.length);
  const height = (point: Vector2) => chipHeight || Math.max(0.10, deckHeight(point) - (mineral ? 0.17 : 0));
  const rows = mineral ? [[0.97, 0], [0.995, 1]] : [[0.88, 0], [1, 0.36], [0.995, 0.86], [0.84, 1]];
  const rings = rows.map(([width, rise], row) => points.map((point, index) => {
    const facet = center.clone().lerp(point, width);
    const breakHeight = (variation(seed + index * 6 + row * 11) - 0.5) * (mineral ? 0.04 : 0.14);
    const heightAtFacet = height(facet);
    const floor = mineral ? Math.max(0, heightAtFacet - 0.15) : 0;
    const top = heightAtFacet + breakHeight * Math.min(1, heightAtFacet * 3);
    return new Vector3(facet.x, MathUtils.lerp(floor, top, rise), facet.y);
  }));
  return bevelledSolid(rings, mineral ? mineralPalette : basaltPalette, seed, mineral);
}

function crystalGeometry(shape: typeof crystals[number], seed: number): BufferGeometry {
  const rows = [[0.64, 0], [1.0, 0.13], [0.87, 0.72], [0.24, 0.98]];
  const rings = rows.map(([width, rise], row) => Array.from({ length: 6 }, (_, index) => {
    const angle = (index / 6 + seed * 0.088) * Math.PI * 2;
    const radius = shape.radius * width * (0.95 + 0.19 * variation(index + seed));
    const tipBias = row === 3 ? 0.07 : 0;
    return new Vector3(radius * Math.cos(angle) + tipBias,
      shape.height * (rise + (row > 0 ? 0.08 * Math.sin(angle + seed) : 0)), radius * Math.sin(angle));
  }));
  return bevelledSolid(rings, crystalPalette, seed, true);
}

export function createCosmicMeteorModel({ mergeForExport = false } = {}): Group {
  const root = new Group();
  root.name = 'root';
  const crust = new Group();
  crust.name = 'crust';
  const bed = new Group();
  bed.name = 'mineral-bed';
  const satellites = new Group();
  satellites.name = 'satellite-crystals';
  const debris = new Group();
  debris.name = 'impact-chips';
  root.add(crust, bed, debris);
  bed.add(satellites);

  const basalt = new MeshStandardMaterial({ name: 'Meteor basalt', vertexColors: true, roughness: 0.91 });
  const mineral = new MeshStandardMaterial({
    name: 'Meteor fissures', vertexColors: true, roughness: 0.58, emissive: '#56bb13', emissiveIntensity: 0.46,
  });
  const emerald = new MeshStandardMaterial({
    name: 'Meteor crystal', vertexColors: true, roughness: 0.31, emissive: '#3c8414', emissiveIntensity: 0.31,
  });

  const foundation = [0, 1].map((row) => outline.map((point) => {
    const facet = point.clone().multiplyScalar(row ? 0.985 : 0.96);
    return new Vector3(facet.x, row ? Math.max(0.08, deckHeight(facet) - 0.10) : 0, facet.y);
  }));
  const underside = new Mesh(bevelledSolid(foundation, basaltPalette, 251), basalt);
  underside.name = 'fusion-crust-base';
  crust.add(underside);

  fractureSites.forEach((site, index) => {
    const cell = fractureSites.reduce((polygon, other) => {
      if (other === site) return polygon;
      return clipPolygon(polygon, (point) => point.distanceToSquared(site) - point.distanceToSquared(other));
    }, outline);
    const coreCell = cell.map((point) => point.clone().multiplyScalar(0.925));
    bed.add(new Mesh(rockCell(coreCell, index * 113, true), mineral));

    // Clip the two banks against the same plane so the seam stays open across plate boundaries.
    const side = index < 6 ? -1 : 1;
    const bank = clipPolygon(cell, (point) => 0.15 + point.x * 0.049 - side * (point.y - 0.25 * point.x + 0.02));
    const plateCenter = bank.reduce((sum, point) => sum.add(point), new Vector2()).divideScalar(bank.length);
    const inset = bank.map((point) => point.clone().lerp(plateCenter, 0.05 + variation(index) * 0.032));
    crust.add(new Mesh(rockCell(inset, index * 171), basalt));
  });

  crystals.forEach((shape, index) => {
    const crystal = new Mesh(crystalGeometry(shape, 41 + 17 * index), emerald);
    crystal.name = index === 0 ? 'principal-crystal' : `prism-${index}`;
    crystal.position.set(shape.x, deckHeight(new Vector2(shape.x, shape.z)) - 0.26, shape.z);
    const axis = new Vector3(shape.leanX, shape.height, shape.leanZ).normalize();
    crystal.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis));
    (index === 0 ? bed : satellites).add(crystal);
  });

  chips.forEach(([x, z, size, height], index) => {
    const ring = Array.from({ length: 6 }, (_, corner) => {
      const angle = (corner / 6 + variation(index) * 0.18) * Math.PI * 2;
      const radius = size * (0.7 + 0.5 * variation(index * 17 + corner));
      return new Vector2(x + Math.cos(angle) * radius, z + Math.sin(angle) * radius * 0.72);
    });
    debris.add(new Mesh(rockCell(ring, index * 818, false, height), basalt));
  });

  if (!mergeForExport) return root;
  root.updateMatrixWorld(true);
  const exported = new Group();
  exported.name = 'Cosmic meteor';
  const byMaterial = new Map([
    [basalt, [] as BufferGeometry[]], [mineral, [] as BufferGeometry[]], [emerald, [] as BufferGeometry[]],
  ]);
  root.traverse((part) => {
    if (!(part instanceof Mesh) || !(part.material instanceof MeshStandardMaterial)) return;
    byMaterial.get(part.material)?.push(part.geometry.applyMatrix4(part.matrixWorld));
  });
  for (const [material, parts] of byMaterial) {
    const geometry = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    if (geometry) exported.add(new Mesh(geometry, material));
  }
  return exported;
}
