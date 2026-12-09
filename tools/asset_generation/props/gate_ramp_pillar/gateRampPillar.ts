import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface GateRampPillarOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

const SIZE = new THREE.Vector3(2.4, 5.4, 2.4);
const FACE_COUNT = 4;
const STONES = ['#66675e', '#77766b', '#858173', '#6a6e65', '#746e64'];
const OAK = ['#85522d', '#925b31', '#794624', '#9b6740'];
const SHINGLES = ['#695043', '#796454', '#8b6a50', '#604e42', '#7d6d51', '#68704c'];

function noise(seed: number): number {
  let mixed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 4294967296;
}

function palette(colors: readonly string[], index: number): string {
  return colors[index % colors.length];
}

function grainTexture(): THREE.CanvasTexture {
  const panel = document.createElement('canvas');
  const size = 256;
  panel.width = panel.height = size;
  const context = panel.getContext('2d');
  if (!context) throw new Error('Could not build cedar grain');
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const wave = u + 0.012 * Math.sin(v * 10 + u * 25) + 0.004 * Math.sin(v * 26 + u * 90);
      const scar = Math.max(0, Math.sin(wave * 85)) ** 18;
      const knotDistance = Math.hypot((u - 0.39) * 16, (v - 0.56) * 8);
      const grain = 218 + 15 * Math.sin(wave * 134) + 8 * Math.sin(wave * 305)
        - 23 * scar - Math.exp(-knotDistance * knotDistance) * (24 - 11 * Math.sin(knotDistance * 34))
        + noise(x + y * size) * 9;
      const offset = (y * size + x) * 4;
      image.data[offset] = grain;
      image.data[offset + 1] = grain;
      image.data[offset + 2] = grain;
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(panel);
  texture.name = 'Procedural end-to-end cedar grain';
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function ashlarTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const size = 256;
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not build ashlar surface');
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const seed = x + y * size;
      const ridge = Math.sin(x * 0.13 + Math.sin(y * 0.25) * 1.2) * Math.sin(y * 0.11);
      const grain = 204 + 25 * ridge + 30 * noise(seed * 3);
      const field = Math.cos(x * 0.065 + y * 0.10) + Math.sin(y * 0.09) * 0.7 + noise(seed);
      const moss = Math.max(0, Math.min((field - 1.34) * 2.1, 1));
      const offset = seed * 4;
      image.data[offset] = grain - moss * 55;
      image.data[offset + 1] = grain - moss * 34;
      image.data[offset + 2] = grain - moss * 114;
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'Moss and rock grain';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function paint(geometry: THREE.BufferGeometry, hue: string, seed: number): THREE.BufferGeometry {
  const tint = new THREE.Color(hue);
  const coordinates = geometry.getAttribute('position');
  const colors: number[] = [];
  for (let i = 0; i < coordinates.count; i++) {
    const shade = 0.86 + 0.20 * noise(seed + Math.floor(i / 3) * 17);
    colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

function block(width: number, height: number, depth: number, desiredBevel: number, hue: string, seed: number): THREE.BufferGeometry {
  const bevel = Math.min(desiredBevel, width * 0.20, height * 0.20, depth * 0.20);
  const halfWidth = width / 2 - bevel;
  const halfHeight = height / 2 - bevel;
  const profile = new THREE.Shape();
  profile.moveTo(-halfWidth, -halfHeight);
  profile.lineTo(halfWidth, -halfHeight);
  profile.lineTo(halfWidth, halfHeight);
  profile.lineTo(-halfWidth, halfHeight);
  profile.closePath();
  const thickness = depth - bevel * 2;
  const geometry = new THREE.ExtrudeGeometry(profile, {
    depth: thickness, bevelEnabled: true, bevelThickness: bevel,
    bevelSize: bevel, bevelSegments: 1, steps: 1, curveSegments: 1,
  });
  geometry.translate(0, 0, -thickness / 2);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.75 + noise(seed * 19), uv.getY(i) * 0.75 + noise(seed * 11));
  geometry.clearGroups();
  return paint(geometry, hue, seed);
}

function roofTile(left: number, right: number, bottom: number, top: number, seed: number): THREE.BufferGeometry {
  const point = (edge: number, height: number, lift: number): THREE.Vector3 => {
    const width = 1.20 * (1 - height) + 0.025;
    return new THREE.Vector3(edge * width, 4.42 + height * 0.91 + lift, 1.18 * (1 - height));
  };
  const corners = [point(left, bottom, 0.06), point(right, bottom, 0.06),
    point(right, top, 0.065), point(left, top, 0.065)];
  corners.push(...corners.map((corner) => corner.clone().add(new THREE.Vector3(0, -0.071, 0))));
  const faces = [[0, 1, 2, 3], [7, 6, 5, 4], [4, 5, 1, 0], [5, 6, 2, 1], [6, 7, 3, 2], [7, 4, 0, 3]];
  const positions: number[] = [];
  const uvs: number[] = [];
  for (const face of faces) {
    for (const index of [0, 1, 2, 0, 2, 3]) {
      corners[face[index]].toArray(positions, positions.length);
      uvs.push((index === 1 || index === 2 ? 0.62 : 0.08) + 0.17 * noise(seed),
        index < 2 ? 0.03 : 0.83);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return paint(geometry, palette(SHINGLES, seed), seed);
}

function shield(rim: boolean): THREE.BufferGeometry {
  const points: Array<[number, number]> = [
    [-0.41, 0.26], [-0.25, 0.30], [0, 0.43], [0.25, 0.30], [0.41, 0.26],
    [0.36, -0.08], [0.23, -0.29], [0, -0.49], [-0.23, -0.29], [-0.36, -0.08],
  ];
  if (rim) {
    const profile = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x * 1.25, y * 1.18)));
    return paint(new THREE.ExtrudeGeometry(profile, {
      depth: 0.09, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.03, bevelThickness: 0.03, curveSegments: 1,
    }), '#624229', 20);
  }
  const position: number[] = [];
  const uv: number[] = [];
  const vertex = ([x, y]: [number, number], z: number): void => {
    position.push(x, y, z);
    uv.push(x + 0.5, y + 0.5);
  };
  for (let i = 0; i < points.length; i++) {
    const next = (i + 1) % points.length;
    vertex(points[i], 0);
    vertex([0, 0.025], 0.14);
    vertex(points[next], 0);
    vertex(points[i], 0);
    vertex(points[next], 0);
    vertex([0, 0.025], -0.08);
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  shape.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  shape.computeVertexNormals();
  return paint(shape, '#ffffff', 57);
}

export function createGateRampPillarModel(options: GateRampPillarOptions = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Gate_ramp_pillar';
  const frame = new THREE.Group();
  frame.name = 'Gatehouse assemblies';
  root.add(frame);
  const red = options.variant === 'red';
  const grain = grainTexture();
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  const stone = new THREE.MeshStandardMaterial({ name: 'Mossy ashlar', map: ashlarTexture(), vertexColors: true, roughness: 0.91 });
  const timber = new THREE.MeshStandardMaterial({ name: 'Hewn timber', map: grain, vertexColors: true, roughness: 0.83 });
  const tile = new THREE.MeshStandardMaterial({ name: 'Wood shingles', map: grain, vertexColors: true, roughness: 0.88 });
  const crest = new THREE.MeshStandardMaterial({
    name: red ? 'Rose crest' : 'Cyan crest', vertexColors: true, metalness: 0.04, roughness: 0.43,
    color: red ? '#c90462' : '#006f80', emissive: red ? '#ad0041' : '#009dad', emissiveIntensity: 0.43,
  });
  const nodes: Record<string, THREE.Group> = {};
  const meshes: Record<string, THREE.Mesh> = {};
  const sockets: Record<string, THREE.Object3D> = {};

  function part(id: string): THREE.Group {
    const group = new THREE.Group();
    group.name = id;
    group.userData.componentId = id;
    nodes[id] = group;
    frame.add(group);
    return group;
  }

  function add(group: THREE.Group, id: string, geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial): void {
    material.wireframe = options.wireframe ?? false;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = id;
    mesh.userData.componentId = group.name;
    mesh.userData.explodeWithParent = true;
    mesh.castShadow = options.castShadow ?? true;
    mesh.receiveShadow = options.receiveShadow ?? true;
    group.add(mesh);
    meshes[group.name + ':' + id] = mesh;
  }

  const masonryBase = part('base');
  add(masonryBase, 'Plinth mortar core', block(1.80, 1.77, 1.80, 0.018, '#4b4b3d', 42).translate(0, 0.892, 0), stone);
  for (let course = 0; course < 4; course++) {
    const width = [2.27, 2.13, 1.99, 2.20][course];
    const center = width / 3;
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const seed = course * 17 + row * 3 + col + 1;
        const hue = (row + col + course) % 9 === 0 ? '#687247' : palette(STONES, seed);
        add(masonryBase, 'Base stone ' + seed, block(center - 0.014, 0.452, center - 0.014, 0.065, hue, seed)
          .rotateY((noise(seed) - 0.5) * 0.023)
          .translate((col - 1) * center, 0.226 + course * 0.445, (row - 1) * center), stone);
      }
    }
  }

  const core = part('inset-masonry');
  add(core, 'Masonry binder', block(1.49, 2.51, 1.49, 0.035, '#4e5245', 2).translate(0, 3.02, 0), stone);
  for (let face = 0; face < FACE_COUNT; face++) {
    for (let row = 0; row < 6; row++) {
      const offset = row % 2 === 0 ? 0.06 : -0.06;
      for (let col = 0; col < 2; col++) {
        const seed = face * 17 + row * 2 + col;
        const width = 0.69 + (col === 0 ? offset : -offset);
        const x = (col === 0 ? -0.345 : 0.345) + offset / 2;
        add(core, 'Inset stone ' + face + '.' + row + '.' + col,
          block(width, 0.38, 0.14, 0.035, row === 0 ? '#737d55' : palette(STONES, seed), 46 + seed)
            .translate(x, 2.08 + row * 0.376, 0.756).rotateY(face * Math.PI / 2), stone);
      }
    }
  }

  const arms = part('braces');
  for (let face = 0; face < FACE_COUNT; face++) {
    const rotation = face * Math.PI / 2;
    const x = face < 2 ? -0.80 : 0.80;
    const z = face % 2 === 0 ? 0.80 : -0.80;
    const upright = part('post-' + (face + 1));
    add(upright, 'Corner pillar', block(0.30, 2.55, 0.31, 0.045, palette(OAK, face), 59 + face)
      .translate(x, 3.04, z), timber);
    for (const y of [1.91, 4.07]) {
      add(upright, 'Post shoe ' + y, block(0.38, 0.32, 0.38, 0.047, palette(OAK, face + 1), 80 + face)
        .translate(x, y, z), timber);
    }
    for (const y of [1.94, 3.99, 4.19]) {
      add(arms, 'Crossbeam ' + face + '.' + y, block(1.74, 0.21, 0.27, 0.035, palette(OAK, face + 2), 33 + face)
        .translate(0, y, 0.80).rotateY(rotation), timber);
    }
    for (const side of [-1, 1]) {
      add(arms, 'Knee brace ' + face + '.' + side, block(0.18, 0.73, 0.20, 0.03, palette(OAK, face), 38 + face)
        .rotateZ(side * 0.64).translate(side * 0.58, 3.70, 0.82).rotateY(rotation), timber);
    }
  }

  const eaves = part('eaves');
  add(eaves, 'Hipped roof bearing', block(2.21, 0.19, 2.21, 0.042, '#574030', 20).translate(0, 4.34, 0), tile);
  const roof = part('roof');
  const substrate = new THREE.ConeGeometry(1, 0.9, 4, 1)
    .rotateY(Math.PI / 4).scale(1.61, 1, 1.61).translate(0, 4.86, 0);
  add(roof, 'Hipped roof underlay', paint(substrate.toNonIndexed(), '#48352b', 4), tile);
  substrate.dispose();
  for (let face = 0; face < FACE_COUNT; face++) {
    const rotation = face * Math.PI / 2;
    for (let row = 0; row < 3; row++) {
      const count = 5 - row;
      const bottom = row / 3;
      const top = Math.min(1, (row + 1.16) / 3);
      for (let col = 0; col < count; col++) {
        const seed = face * 28 + row * 9 + col + 4;
        const left = -1 + col * 2 / count;
        add(roof, 'Cedar shingle ' + face + '.' + row + '.' + col,
          roofTile(left + 0.009, left + 2 / count - 0.009, bottom, top, seed)
            .translate(0, 0.014 * (2 - row), 0).rotateY(rotation), tile);
      }
    }
    const hip = block(0.12, 0.10, Math.hypot(1.62, 0.91), 0.022, '#625047', 70 + face);
    add(roof, 'Hip trim ' + face, hip.rotateX(0.51).rotateY(Math.PI / 4)
      .translate(0.58, 4.93, 0.58).rotateY(rotation), tile);
  }
  add(roof, 'Ridge cap', block(0.42, 0.19, 0.27, 0.054, '#84664b', 25).translate(0, 5.31, 0), tile);

  const shieldRim = part('crest-rim');
  add(shieldRim, 'Carved shield surround', shield(true).translate(0, 2.99, 0.85), timber);
  const crystal = part('crest');
  add(crystal, 'Faceted team shield', shield(false).translate(0, 2.99, 0.97), crest);
  const anchor = new THREE.Object3D();
  anchor.name = 'crest-seat';
  anchor.position.set(0, 2.99, 0.91);
  shieldRim.add(anchor);
  sockets[anchor.name] = anchor;

  for (const node of Object.values(nodes)) {
    const bounds = new THREE.Box3().setFromObject(node, true);
    const pivot = bounds.getCenter(new THREE.Vector3());
    pivot.y = bounds.min.y;
    node.position.copy(pivot);
    node.children.forEach((child) => child.position.sub(pivot));
  }
  const provisionalBounds = new THREE.Box3().setFromObject(frame, true);
  const scale = SIZE.clone().divide(provisionalBounds.getSize(new THREE.Vector3()));
  const center = provisionalBounds.getCenter(new THREE.Vector3());
  frame.scale.copy(scale);
  frame.position.set(-center.x * scale.x, -provisionalBounds.min.y * scale.y, -center.z * scale.z);
  root.updateMatrixWorld(true);
  if (options.mergeForExport) {
    const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
    Object.values(meshes).forEach((mesh) => {
      if (Array.isArray(mesh.material)) throw new Error('A pillar part must have one material');
      const pieces = batches.get(mesh.material) ?? [];
      pieces.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      batches.set(mesh.material, pieces);
    });
    frame.removeFromParent();
    for (const [material, pieces] of batches) {
      const combined = mergeGeometries(pieces);
      pieces.forEach((piece) => piece.dispose());
      if (!combined) throw new Error('Could not merge pillar material ' + material.name);
      const batch = new THREE.Mesh(combined, material);
      batch.name = root.name + '_' + material.name.replaceAll(' ', '_');
      root.add(batch);
    }
    Object.values(meshes).forEach((mesh) => mesh.geometry.dispose());
  } else {
    Object.defineProperty(root.userData, 'sculptRuntime', { value: {
      nodes, meshes, sockets,
      colliders: Object.fromEntries(Object.entries(nodes).map(([id, node]) => [id, new THREE.Box3().setFromObject(node, true)])),
      destructionGroups: Object.fromEntries(Object.entries(nodes).map(([id, node]) => [id, [node]])),
    } });
  }
  return root;
}

