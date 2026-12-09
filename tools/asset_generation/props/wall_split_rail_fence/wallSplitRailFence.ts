import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type WallSplitRailFenceOptions = {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
};

type Station = {
  along: number;
  width: number;
  depth: number;
  offset?: number;
};

const POST_CENTERS = [-1.76, 0, 1.76];
const RAIL_HEIGHTS = [0.73, 1.46];
const SIZE = new THREE.Vector3(4, 2.2, 0.8);
const SECTION: Array<[number, number]> = [
  [-0.63, -1], [0.63, -1], [1, -0.61], [1, 0.61],
  [0.63, 1], [-0.63, 1], [-1, 0.61], [-1, -0.61],
];

function randomStream(seed: number): () => number {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function timberTexture(weathered: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const resolution = 256;
  canvas.width = canvas.height = resolution;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create the fence grain texture');

  const image = context.createImageData(resolution, resolution);
  const random = randomStream(48132);
  const tone = weathered ? [123, 83, 51] : [154, 86, 37];
  for (let y = 0; y < resolution; y += 1) {
    const v = y / resolution;
    for (let x = 0; x < resolution; x += 1) {
      const u = x / resolution;
      let across = u + 0.010 * Math.sin(v * 9 + u * 24) + 0.006 * Math.cos(v * 18 + u * 57);
      const du = u - 0.57;
      const dv = v - 0.56;
      const knot = Math.sqrt((du * 12) ** 2 + (dv * 4.8) ** 2);
      across += 0.023 * Math.exp(-knot * knot) * Math.sin(dv * 19);
      const grain = 13 * Math.sin(across * 112) + 8 * Math.cos(across * 209 + v * 2);
      const streak = Math.max(0, Math.sin(across * 70 + 1)) ** 18;
      const darkKnot = 34 * Math.exp(-knot * knot * 3.5)
        + 12 * Math.sin(knot * 37) * Math.exp(-knot * knot * 3);
      const value = grain - 19 * streak - darkKnot + random() * 6;
      const index = (y * resolution + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        image.data[index + channel] = tone[channel] + value * (1 - 0.12 * channel);
      }
      image.data[index + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'Procedural longitudinal orchard timber grain';
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Capped, irregular octagonal extrusion with seam-safe UVs and hard hewn faces. */
function hewnGeometry(
  stations: Station[],
  seed: number,
  tint: THREE.Color,
  variation = 0.09,
): THREE.BufferGeometry {
  const random = randomStream(seed);
  const corners = SECTION.map(() => 1 + (random() - 0.5) * variation);
  const rings = stations.map((station) => SECTION.map(([x, y], i) => {
    const factor = corners[i] * (1 + (random() - 0.5) * variation);
    return new THREE.Vector3(
      x * station.width * 0.5 * factor + (station.offset ?? 0),
      y * station.depth * 0.5 * factor,
      station.along,
    );
  }));
  const position: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const start = stations[0].along;
  const length = stations[stations.length - 1].along - start;
  const grainOffset = 0.02 + random() * 0.28;

  function vertex(point: THREE.Vector3, u: number, v: number, shade: number): void {
    position.push(point.x, point.y, point.z);
    uv.push(u, v);
    color.push(tint.r * shade, tint.g * shade, tint.b * shade);
  }

  for (let side = 0; side < SECTION.length; side += 1) {
    const next = (side + 1) % SECTION.length;
    const u0 = grainOffset + side * 0.076;
    const u1 = u0 + 0.076;
    const shade = 0.85 + random() * 0.14;
    for (let ring = 0; ring < rings.length - 1; ring += 1) {
      const v0 = (stations[ring].along - start) / length;
      const v1 = (stations[ring + 1].along - start) / length;
      vertex(rings[ring][side], u0, v0, shade);
      vertex(rings[ring][next], u1, v0, shade);
      vertex(rings[ring + 1][next], u1, v1, shade);
      vertex(rings[ring][side], u0, v0, shade);
      vertex(rings[ring + 1][next], u1, v1, shade);
      vertex(rings[ring + 1][side], u0, v1, shade);
    }
  }

  for (const end of [0, rings.length - 1]) {
    const ring = rings[end];
    const order = end === 0 ? [0, 2, 1] : [0, 1, 2];
    for (let i = 1; i < ring.length - 1; i += 1) {
      const triangle = [0, i, i + 1];
      for (const j of order) {
        const index = triangle[j];
        const [x, y] = SECTION[index];
        vertex(ring[index], 0.48 + x * 0.26, 0.49 + y * 0.30, 0.94);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function leafGeometry(origin: THREE.Vector3, angle: number, length: number): THREE.BufferGeometry {
  const shape = [[0, 0, 0], [-0.26, 0.34, 0.02], [-0.37, 0.58, 0],
    [0, 1, -0.08], [0.36, 0.59, 0], [0.25, 0.34, 0], [0, 0.48, 0.15]];
  const vertices: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const palette = [new THREE.Color('#616f37'), new THREE.Color('#768344'), new THREE.Color('#536032')];
  for (let edge = 0; edge < 6; edge += 1) {
    const tint = palette[edge % palette.length];
    for (const point of [edge, (edge + 1) % 6, 6]) {
      const [x, y, z] = shape[point];
      vertices.push(
        origin.x + length * (x * Math.cos(angle) - y * Math.sin(angle)),
        origin.y + length * (x * Math.sin(angle) + y * Math.cos(angle)),
        origin.z + length * z,
      );
      colors.push(tint.r, tint.g, tint.b);
      uvs.push(x + 0.5, y);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function createWallSplitRailFenceModel(options: WallSplitRailFenceOptions = {}): THREE.Group {
  const weathered = options.variant === 'weathered';
  const root = new THREE.Group();
  root.name = options.mergeForExport ? 'Wall_split_rail_fence' : 'Orchard split-rail fence';
  const parts = new THREE.Group();
  parts.name = 'Fence assemblies';
  root.add(parts);
  const wood = new THREE.MeshStandardMaterial({
    name: 'Hewn timber', map: timberTexture(weathered), roughness: weathered ? 0.89 : 0.82, vertexColors: true,
  });
  const stone = new THREE.MeshStandardMaterial({ name: 'Gray ashlar', roughness: 0.91, vertexColors: true });
  const green = new THREE.MeshStandardMaterial({
    name: 'Moss and ivy', roughness: 0.92, vertexColors: true, side: THREE.DoubleSide,
  });
  const neutral = new THREE.Color(0xffffff);
  const stoneColors = ['#6a6459', '#82766a', '#66655d', '#878176', '#636159'].map((color) => new THREE.Color(color));
  const mossColors = ['#596431', '#434d2c', '#65713a'].map((color) => new THREE.Color(color));
  const nodes: Record<string, THREE.Group> = {};
  const meshes: Record<string, THREE.Mesh> = {};
  const sockets: Record<string, THREE.Object3D> = {};
  const colliders: Record<string, THREE.Box3> = {};

  function assembly(id: string, x = 0, y = 0, parent = parts): THREE.Group {
    const group = new THREE.Group();
    group.name = id;
    group.userData.componentId = id;
    group.position.set(x, y, 0);
    parent.add(group);
    nodes[id] = group;
    return group;
  }

  function mesh(group: THREE.Group, id: string, geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial): void {
    material.wireframe = options.wireframe ?? false;
    const object = new THREE.Mesh(geometry, material);
    object.name = id;
    object.userData.componentId = group.name;
    object.userData.explodeWithParent = true;
    object.castShadow = options.castShadow ?? true;
    object.receiveShadow = options.receiveShadow ?? true;
    group.add(object);
    meshes[group.name + ':' + id] = object;
  }

  for (let index = 0; index < POST_CENTERS.length; index += 1) {
    const number = index + 1;
    const x = POST_CENTERS[index];
    const post = assembly('post-' + number, x, 0.32);
    const lean = weathered && index === 1 ? 0.085 : 0;
    const base = hewnGeometry([
      { along: 0, width: 0.37, depth: 0.43 },
      { along: 0.19, width: 0.39, depth: 0.45 },
      { along: 0.60, width: 0.36, depth: 0.45, offset: -0.018 },
      { along: 1.12, width: 0.40, depth: 0.43, offset: 0.015 + lean * 0.6 },
      { along: 1.60, width: 0.39, depth: 0.47, offset: lean },
      { along: 1.73, width: 0.40, depth: 0.43, offset: lean },
    ], 500 + index, neutral).rotateX(-Math.PI / 2);
    mesh(post, 'Timber post ' + number, base.scale(0.87, 1, 1), wood);

    const cap = assembly('cap-' + number, lean, 1.65, post);
    const crown = hewnGeometry([
      { along: 0, width: 0.42, depth: 0.48 },
      { along: 0.08, width: 0.51, depth: 0.53 },
      { along: 0.18, width: 0.43, depth: 0.43, offset: -0.017 },
      { along: 0.23, width: 0.34, depth: 0.38, offset: -0.031 },
    ], 340 + index, neutral, 0.12).rotateX(-Math.PI / 2);
    mesh(cap, 'Drawknife crown ' + number, crown.scale(0.91, 1, 1), wood);
    for (const [label, height] of [['footing', 0.34], ['rail-lower', RAIL_HEIGHTS[0]], ['rail-upper', RAIL_HEIGHTS[1]], ['crown-seat', 2.0]] as const) {
      const socket = new THREE.Object3D();
      socket.name = post.name + ':' + label;
      socket.position.y = height - post.position.y;
      post.add(socket);
      sockets[socket.name] = socket;
    }

    const footing = assembly('footing-' + number, x);
    const random = randomStream(212 + index * 19);
    for (let course = 0; course < 2; course += 1) {
      const blockCount = 6;
      for (let block = 0; block < blockCount; block += 1) {
        const angle = ((block + (course === 0 ? 0.05 : 0.51)) / blockCount) * Math.PI * 2;
        const radius = course === 0 ? 0.22 : 0.20;
        const width = 0.20 + random() * 0.07;
        const depth = 0.26 + random() * 0.05;
        const height = 0.20 + random() * 0.033;
        const geometry = hewnGeometry([
          { along: 0, width: width * 0.70, depth: depth * 0.76 },
          { along: height * 0.23, width, depth },
          { along: height * 0.72, width: width * 0.92, depth: depth * 0.96, offset: 0.014 },
          { along: height, width: width * 0.67, depth: depth * 0.71 },
        ], 880 + index * 43 + course * 10 + block, stoneColors[(block + index + course) % stoneColors.length], 0.21)
          .rotateX(-Math.PI / 2).rotateY(-angle)
          .translate(Math.cos(angle) * radius * 0.84, course * 0.188, Math.sin(angle) * radius)
          .scale(0.80, 1, 1);
        mesh(footing, 'Ashlar ' + (course + 1) + '.' + (block + 1), geometry, stone);
      }
    }

    for (let offset = 0; offset < 5; offset += 1) {
      const angle = offset * Math.PI * 2 / 5 + random() * 0.6;
      const tuft = hewnGeometry([
        { along: 0, width: 0.105, depth: 0.064 },
        { along: 0.02, width: 0.112, depth: 0.070 },
        { along: 0.043, width: 0.055, depth: 0.045 },
      ], 200 + offset, mossColors[offset % mossColors.length], 0.3)
        .rotateX(-Math.PI / 2).rotateY(angle)
        .translate(Math.cos(angle) * 0.20, 0.36, Math.sin(angle) * 0.22)
        .scale(0.80, 1, 1);
      mesh(footing, 'Moss patch ' + (offset + 1), tuft, green);
    }
  }

  for (let bay = 0; bay < 2; bay += 1) {
    for (let tier = 0; tier < RAIL_HEIGHTS.length; tier += 1) {
      const rail = assembly('rail-' + (bay + 1) + '-' + (tier === 0 ? 'lower' : 'upper'), POST_CENTERS[bay], RAIL_HEIGHTS[tier]);
      const width = tier === 0 ? 0.325 : 0.355;
      const depth = 0.29;
      const skew = weathered ? (bay === 0 ? 0.028 : -0.03) : 0;
      const geometry = hewnGeometry([
        { along: -0.035, width: width * 0.69, depth: depth * 0.68 },
        { along: 0.14, width, depth },
        { along: 0.40, width: width * 1.06, depth: depth * 0.94, offset: 0.013 },
        { along: 0.72, width: width * 0.91, depth },
        { along: 1.05, width, depth: depth * 1.03, offset: -0.015 },
        { along: 1.40, width: width * 0.94, depth: depth * 0.91, offset: skew },
        { along: 1.81, width: width * 0.70, depth: depth * 0.70, offset: skew },
      ], 73 + bay * 23 + tier * 51, neutral, 0.14).rotateZ(Math.PI / 2).rotateY(Math.PI / 2);
      mesh(rail, tier === 0 ? 'Lower hewn rail' : 'Upper hewn rail', geometry, wood);
    }
  }

  if (weathered) {
    const post = nodes['post-2'];
    const random = randomStream(3022);
    function ivyPoint(t: number): THREE.Vector3 {
      return new THREE.Vector3(
        -0.055 + 0.135 * Math.sin(t * 9) + t * 0.07,
        0.05 + 1.48 * t,
        0.224 + 0.003 * Math.cos(t * 10),
      );
    }
    const path = new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => ivyPoint(i / 8)));
    const indexedVine = new THREE.TubeGeometry(path, 24, 0.012, 5, false);
    const vine = indexedVine.toNonIndexed();
    indexedVine.dispose();
    const vineTint = new THREE.Color('#566232');
    const vineColors = Array.from({ length: vine.getAttribute('position').count }, () => [vineTint.r, vineTint.g, vineTint.b]).flat();
    vine.setAttribute('color', new THREE.Float32BufferAttribute(vineColors, 3));
    mesh(post, 'Ivy stem', vine, green);

    for (let index = 0; index < 21; index += 1) {
      const t = index / 20;
      const center = ivyPoint(t);
      const length = 0.10 + random() * 0.07;
      const angle = (index % 2 === 0 ? -1 : 1) * (0.64 + random() * 1.12);
      mesh(post, 'Ivy leaf ' + (index + 1), leafGeometry(center, angle, length), green);
    }
  }

  const originalBounds = new THREE.Box3().setFromObject(parts, true);
  const scale = SIZE.clone().divide(originalBounds.getSize(new THREE.Vector3()));
  const center = originalBounds.getCenter(new THREE.Vector3());
  parts.scale.copy(scale);
  parts.position.set(-center.x * scale.x, -originalBounds.min.y * scale.y, -center.z * scale.z);
  root.updateMatrixWorld(true);

  if (options.mergeForExport) {
    const batches = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();
    parts.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshStandardMaterial)) return;
      const geometry = object.geometry.clone().applyMatrix4(object.matrixWorld);
      const batch = batches.get(object.material) ?? [];
      batch.push(geometry);
      batches.set(object.material, batch);
    });
    parts.removeFromParent();
    for (const [material, sources] of batches) {
      const geometry = mergeGeometries(sources);
      for (const source of sources) source.dispose();
      if (!geometry) throw new Error('Could not merge fence material: ' + material.name);
      mesh(root, 'Wall_split_rail_fence_' + material.name.replaceAll(' ', '_'), geometry, material);
    }
    parts.traverse((object) => {
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
  } else {
    for (const [id, node] of Object.entries(nodes)) colliders[id] = new THREE.Box3().setFromObject(node, true);
    Object.defineProperty(root.userData, 'sculptRuntime', {
      value: { nodes, meshes, sockets, colliders, destructionGroups: Object.fromEntries(
        Object.entries(nodes).map(([id, node]) => [id, [node]]),
      ) },
    });
  }

  return root;
}

