import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';

type Point = readonly [number, number, number];
type AddPiece = (geometry: THREE.BufferGeometry, color: string) => void;

const MOSS = ['#657143', '#77864a', '#8b9355'];
const STONE = ['#74756b', '#928b77', '#a69a82', '#696d64'];
const GRASS = ['#6c813d', '#87944b', '#a3a057'];
const BARK = '#866347';
const FALLEN_LEAF = ['#b98845', '#a65b37', '#c19c53', '#895238'];

const dressMaterial = new THREE.MeshStandardMaterial({
  name: 'Harvest ground relief', vertexColors: true, roughness: 0.94,
});

function lump(add: AddPiece, center: Point, radii: Point, color: string, angle = 0): void {
  const shape = new THREE.IcosahedronGeometry(1, 0);
  shape.scale(...radii).rotateY(angle).translate(...center);
  add(shape, color);
}

function leaf(add: AddPiece, start: Point, end: Point, width: number, color: string): void {
  const a = new THREE.Vector3(...start);
  const b = new THREE.Vector3(...end);
  const center = a.clone().lerp(b, 0.45);
  const side = new THREE.Vector3(b.z - a.z, 0, a.x - b.x).normalize().multiplyScalar(width);
  const ridge = center.clone().add(new THREE.Vector3(0, width * 0.38, 0));
  add(new ConvexGeometry([a, b, center.clone().add(side), center.clone().sub(side), ridge]), color);
}

function bladeFan(add: AddPiece, x: number, z: number, height: number, angle: number, count = 5): void {
  for (let i = 0; i < count; i++) {
    const heading = angle + i * 2.4;
    const reach = height * (0.32 + 0.13 * (i % 3));
    const offsetX = Math.cos(heading) * reach;
    const offsetZ = Math.sin(heading) * reach;
    leaf(add, [x + offsetX * 0.12, -0.02, z + offsetZ * 0.12],
      [x + offsetX, height * (0.60 + 0.17 * (i % 3)), z + offsetZ],
      height * 0.12, GRASS[i % GRASS.length]);
  }
}

function fern(add: AddPiece, x: number, z: number, scale: number, angle: number): void {
  for (let fan = 0; fan < 4; fan++) {
    const heading = angle + fan * 1.48;
    const dx = Math.cos(heading) * scale;
    const dz = Math.sin(heading) * scale;
    leaf(add, [x, -0.01, z], [x + dx, 0.29 * scale, z + dz], 0.023 * scale, '#728a49');
    for (let row = 1; row <= 3; row++) {
      const t = row / 4;
      const u = x + dx * t;
      const v = z + dz * t;
      const y = Math.sin(t * 2.6) * 0.33 * scale;
      const reach = (1 - t * 0.7) * 0.26;
      for (const side of [-1, 1]) {
        leaf(add, [u, y, v], [u + dx * 0.17 - dz * reach * side, y * 0.91, v + dz * 0.17 + dx * reach * side],
          0.074 * scale * (1 - t * 0.4), GRASS[(row + fan) % GRASS.length]);
      }
    }
  }
}

function rootSweep(add: AddPiece, points: readonly Point[], radius: number, color = BARK): void {
  const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)));
  const sections = 7;
  const sides = 5;
  const geometry = new THREE.TubeGeometry(curve, sections, radius, sides, false);
  const vertices = geometry.getAttribute('position');
  const vertex = new THREE.Vector3();
  for (let i = 0; i <= sections; i++) {
    const t = i / sections;
    const center = curve.getPointAt(t);
    const breadth = Math.max(0.055, Math.sin(Math.PI * t) ** 0.7 * (1.2 - t * 0.5));
    for (let j = 0; j <= sides; j++) {
      const index = i * (sides + 1) + j;
      vertex.fromBufferAttribute(vertices, index).lerp(center, 1 - breadth);
      vertices.setXYZ(index, vertex.x, vertex.y, vertex.z);
    }
  }
  geometry.computeVertexNormals();
  add(geometry, color);
}

function mushroom(add: AddPiece, x: number, z: number, size: number): void {
  const stalk = new THREE.CylinderGeometry(size * 0.21, size * 0.32, size * 1.13, 5);
  stalk.translate(x, size * 0.49, z);
  add(stalk, '#c2a883');
  lump(add, [x, size * 1.14, z], [size, size * 0.43, size * 0.86], '#ad6548', 0.4);
}

function woodland(add: AddPiece): void {
  rootSweep(add, [[-2.0, -0.018, 0.18], [-1.22, 0.14, -0.10], [-0.38, 0.16, -0.22], [0.52, 0.11, 0.04], [1.32, 0.08, -0.08], [1.95, -0.015, 0.30]], 0.17);
  rootSweep(add, [[-0.8, 0.12, -0.14], [-0.10, 0.17, -0.48], [0.62, 0.025, -0.76]], 0.105);
  rootSweep(add, [[0.38, 0.105, 0.01], [0.69, 0.105, 0.39], [1.29, -0.02, 0.71]], 0.105);
  lump(add, [-1.15, 0.055, -0.34], [0.65, 0.205, 0.40], MOSS[0], -0.6);
  lump(add, [-0.33, 0.06, 0.42], [0.55, 0.17, 0.34], MOSS[1], 0.3);
  lump(add, [1.20, 0.056, -0.31], [0.48, 0.16, 0.34], MOSS[2], 0.8);
  fern(add, -1.05, 0.32, 0.53, 0.35);
  fern(add, 0.68, -0.38, 0.56, 1.1);
  mushroom(add, 0.86, 0.36, 0.14);
  mushroom(add, 1.04, 0.48, 0.10);
  lump(add, [-1.57, 0.005, 0.34], [0.25, 0.13, 0.18], STONE[0]);
  lump(add, [1.63, 0.005, 0.08], [0.23, 0.12, 0.17], STONE[2], 0.5);
  for (let i = 0; i < 6; i++) {
    const x = -1.5 + i * 0.58;
    const z = i % 2 === 0 ? 0.48 : -0.55;
    leaf(add, [x, -0.008, z], [x + 0.14, 0.029, z + 0.06], 0.055, i % 2 === 0 ? '#b88442' : '#9d6340');
  }
}

function leafLitter(add: AddPiece): void {
  // Two drifts with loose leaves between them leave some of the ground visible.
  const positions = [
    [-1.17, 0.04], [-1.04, -0.23], [-0.90, 0.24], [-0.78, -0.06],
    [-0.72, 0.09], [-0.53, -0.30], [-0.36, 0.09], [-0.18, 0.34],
    [0.12, -0.22], [0.36, 0.03], [0.57, -0.11], [0.66, 0.18],
    [0.80, 0.00], [0.90, -0.19], [1.01, 0.21], [1.15, 0.08],
  ];
  for (const [i, [x, z]] of positions.entries()) {
    const angle = 0.4 + i * 2.40;
    const length = 0.19 + (i % 5) * 0.047;
    const curl = 0.008 + (i % 3) * 0.008;
    leaf(add, [x, 0.006 + (i % 4) * 0.004, z],
      [x + Math.cos(angle) * length, curl, z + Math.sin(angle) * length],
      length * (0.25 + (i % 3) * 0.06), FALLEN_LEAF[i % FALLEN_LEAF.length]);
  }
}

function strawDrift(add: AddPiece): void {
  const straw = ['#b89757', '#a37942', '#c5ab6e'];
  // Two short, irregular drifts of broken stems with a few wider seed husks.
  for (let i = 0; i < 13; i++) {
    const x = (i - 6) * 0.144 + (i < 6 ? -0.19 : 0.14);
    const z = Math.sin(i * 2.37) * 0.27 + (i < 6 ? -0.10 : 0.10);
    const angle = -0.72 + Math.sin(i * 1.75) * 0.70;
    const length = 0.18 + (i % 5) * 0.067;
    const husk = i % 4 === 2;
    leaf(add, [x, 0.012, z],
      [x + Math.cos(angle) * length, 0.015 + (i % 3) * 0.01, z + Math.sin(angle) * length],
      husk ? 0.046 : 0.017 + (i % 3) * 0.006, straw[i % straw.length]);
  }
}

function orchardFruit(add: AddPiece): void {
  const fruit = [
    [-0.88, 0.27, 0.125, '#a95842'], [-0.52, 0.03, 0.105, '#c48848'],
    [-0.25, 0.21, 0.115, '#863f31'], [0.42, -0.27, 0.105, '#b87451'],
    [0.68, -0.15, 0.120, '#a26c37'], [0.98, 0.14, 0.100, '#944439'],
  ] as const;
  for (const [i, [x, z, radius, color]] of fruit.entries()) {
    lump(add, [x, radius * 0.47, z], [radius, radius * 0.76, radius * 0.93], color, i * 0.82);
    leaf(add, [x, radius * 0.95, z], [x + 0.022, radius * 1.54, z + 0.012], 0.010, BARK);
  }
  leaf(add, [-0.68, 0.014, 0.30], [-0.47, 0.026, 0.37], 0.046, FALLEN_LEAF[0]);
  leaf(add, [0.65, 0.010, 0.03], [0.83, 0.024, -0.03], 0.043, FALLEN_LEAF[3]);
}

function stoneDrain(add: AddPiece): void {
  // The dark trough sits below the partially embedded stone lips.
  const bed = new THREE.BoxGeometry(1.82, 0.026, 0.29);
  bed.translate(0, -0.002, 0);
  add(bed, '#3f433d');

  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const length = (i === 0) === (side > 0) ? 0.82 : 0.93;
      const lip = new THREE.BoxGeometry(length, 0.105, 0.195);
      lip.rotateY(side * (0.016 + i * 0.018))
        .translate((i - 0.5) * 0.90 + side * 0.06, 0.012, side * 0.205);
      add(lip, STONE[(i + (side > 0 ? 1 : 0)) % STONE.length]);
    }
  }
  for (const x of [-0.72, 0.06, 0.69]) {
    const bridge = new THREE.BoxGeometry(0.13, 0.08, 0.39);
    bridge.rotateY(x * 0.075).translate(x, 0.004, 0);
    add(bridge, STONE[0]);
  }
  leaf(add, [0.69, 0.028, -0.27], [0.89, 0.019, -0.36], 0.047, MOSS[0]);
  leaf(add, [-0.76, 0.032, 0.22], [-0.61, 0.020, 0.31], 0.047, MOSS[1]);
}

function verge(add: AddPiece): void {
  lump(add, [-0.38, -0.049, 0.01], [0.78, 0.15, 0.37], '#8f6849', -0.22);
  for (let i = 0; i < 7; i++) {
    const x = -1.15 + i * 0.34;
    const z = Math.sin(i * 2.9) * 0.31;
    lump(add, [x, -0.009, z], [0.095 + 0.03 * (i % 3), 0.053, 0.078], STONE[i % STONE.length], i * 0.8);
  }
  bladeFan(add, -0.59, 0.20, 0.23, 0.52);
  bladeFan(add, 0.15, -0.11, 0.18, 1.05);
  bladeFan(add, 0.68, 0.16, 0.23, 1.52);
  for (let i = 0; i < 3; i++) {
    const angle = i * Math.PI * 2 / 3;
    lump(add, [0.69 + Math.cos(angle) * 0.058, 0.076, -0.31 + Math.sin(angle) * 0.058],
      [0.073, 0.020, 0.045], '#829455', angle);
  }
}

function paving(add: AddPiece): void {
  for (let i = 0; i < 4; i++) {
    const length = 0.40 + (i % 2) * 0.15;
    const top = 0.072 + 0.018 * (i % 3);
    const shape = new ConvexGeometry([
      new THREE.Vector3(-length, -0.04, -0.16), new THREE.Vector3(length, -0.04, -0.16),
      new THREE.Vector3(-length, -0.04, 0.18), new THREE.Vector3(length, -0.04, 0.18),
      new THREE.Vector3(-length * 0.83, top, -0.13), new THREE.Vector3(length * 0.8, top * 0.8, -0.11),
      new THREE.Vector3(-length * 0.75, top * 0.92, 0.15), new THREE.Vector3(length * 0.91, top, 0.11),
    ]);
    shape.rotateY((i - 1.5) * 0.13).translate((i - 1.5) * 0.64, 0, Math.sin(i * 2.4) * 0.23);
    add(shape, STONE[i]);
  }
  bladeFan(add, 0.20, 0.27, 0.19, 0.9, 4);
  lump(add, [-0.61, 0.012, -0.29], [0.14, 0.06, 0.1], STONE[2]);
}

function creek(add: AddPiece): void {
  lump(add, [-0.3, -0.035, -0.01], [0.8, 0.21, 0.43], MOSS[0], -0.55);
  rootSweep(add, [[-1.42, 0.008, 0.28], [-0.75, 0.14, 0.06], [-0.2, 0.09, 0.18], [0.55, 0.001, 0.14]], 0.105, '#827058');
  for (let i = 0; i < 6; i++) {
    lump(add, [-0.92 + i * 0.37, 0.0, Math.sin(i * 3.2) * 0.34], [0.15 + (i % 2) * 0.08, 0.13, 0.13],
      STONE[i % STONE.length], i * 0.7);
  }
  bladeFan(add, -0.70, -0.29, 0.52, 0.15, 7);
  bladeFan(add, 0.28, -0.23, 0.66, 0.42, 8);
  bladeFan(add, 1.02, 0.12, 0.46, 1.60, 6);
}

function wallFoot(add: AddPiece): void {
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.89;
    const z = Math.sin(i * 1.7) * 0.20;
    lump(add, [x, 0.043, z], [0.58, 0.19 + (i % 2) * 0.10, 0.34], MOSS[i % MOSS.length], i * 0.48);
    lump(add, [x + 0.14, 0.022, z + 0.28], [0.25, 0.16 + (i % 3) * 0.05, 0.26], STONE[i % STONE.length], i * 0.9);
  }
  bladeFan(add, -0.8, 0.36, 0.28, 1.2);
  bladeFan(add, 0.77, -0.05, 0.24, 2.4);
  leaf(add, [-1.25, 0.022, 0.57], [-1.01, 0.034, 0.65], 0.078, FALLEN_LEAF[0]);
  leaf(add, [0.30, 0.028, 0.60], [0.45, 0.033, 0.40], 0.072, FALLEN_LEAF[1]);
  leaf(add, [1.08, 0.021, 0.61], [1.36, 0.043, 0.48], 0.083, FALLEN_LEAF[2]);
}

function cliffRim(add: AddPiece): void {
  lump(add, [-0.74, 0.054, -0.10], [0.74, 0.33, 0.46], MOSS[0], 0.22);
  lump(add, [0.38, 0.084, -0.16], [0.69, 0.42, 0.48], MOSS[1], -0.2);
  lump(add, [1.03, 0.041, 0.01], [0.45, 0.29, 0.39], MOSS[2], 0.68);
  for (let i = 0; i < 5; i++) {
    const x = -1.05 + i * 0.51;
    const length = 0.59 + (i % 3) * 0.25;
    const drift = i % 2 === 0 ? -0.16 : 0.14;
    rootSweep(add, [[x, 0.15, -0.30], [x, 0.07, 0.11], [x + drift, -0.27, 0.42], [x - drift, -length, 0.49]], 0.062, '#616c3c');
    for (let row = 0; row < 3; row++) {
      const y = -0.16 - row * 0.21;
      leaf(add, [x + drift * 0.4, y, 0.42], [x + (row % 2 ? -0.28 : 0.27), y - 0.13, 0.60],
        0.106, GRASS[(i + row) % GRASS.length]);
    }
  }
}

const variants: Record<string, (add: AddPiece) => void> = {
  woodland, verge, paving, creek, wall_foot: wallFoot, cliff_rim: cliffRim, leaf_litter: leafLitter,
  straw_drift: strawDrift, orchard_fruit: orchardFruit, stone_drain: stoneDrain,
};

export function createGroundDressingModel(options: { variant?: string } = {}): THREE.Group {
  const variant = options.variant ?? 'woodland';
  const build = variants[variant];
  if (!build) throw new RangeError(`Unknown ground dressing variant ${variant}`);

  const pieces: THREE.BufferGeometry[] = [];
  build((geometry, color) => {
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    const positions = part.getAttribute('position');
    const pigment = new THREE.Color(color);
    const colors = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
      const shade = 0.86 + 0.21 * THREE.MathUtils.smoothstep(positions.getY(i), -0.04, 0.43)
        + 0.07 * Math.sin(positions.getX(i) * 13 + positions.getZ(i) * 7);
      colors.set([pigment.r * shade, pigment.g * shade, pigment.b * shade], i * 3);
    }
    part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    part.deleteAttribute('uv');
    pieces.push(part);
    if (part !== geometry) geometry.dispose();
  });
  const merged = mergeGeometries(pieces);
  for (const part of pieces) part.dispose();
  if (!merged) throw new Error(`Could not merge ground dressing variant ${variant}`);
  const model = new THREE.Group();
  const mesh = new THREE.Mesh(merged, dressMaterial);
  mesh.name = `Ground relief ${variant}`;
  mesh.receiveShadow = true;
  model.add(mesh);
  return model;
}
