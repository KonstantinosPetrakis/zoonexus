import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface WoodenFootbridgeOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

const LENGTH = 6.5;
const WIDTH = 4.2;
const POST_X = [-2.73, -1.36, 0, 1.36, 2.73];
const OAK = ['#9e5c26', '#a76b32', '#a65f29', '#985b30', '#ad763e'];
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


/** A low continuous arch, evaluated in meters along the deck. */
function deckTop(x: number): number {
  return 0.038 + 0.35 * (1 - (x / (LENGTH / 2)) ** 2);
}
function plankProfile(left: number, right: number, seed: number): THREE.BufferGeometry {
  const gap = 0.019;
  const x0 = left + gap;
  const x1 = right - gap;
  const profile = new THREE.Shape();
  profile.moveTo(x0, Math.max(0.02, deckTop(x0) - 0.14));
  profile.lineTo(x1, Math.max(0.02, deckTop(x1) - 0.14));
  profile.lineTo(x1, deckTop(x1));
  profile.lineTo(x0, deckTop(x0));
  profile.closePath();
  const geometry = new THREE.ExtrudeGeometry(profile, {
    depth: WIDTH - 0.028, bevelEnabled: true, bevelSize: 0.014,
    bevelThickness: 0.014, bevelSegments: 1, curveSegments: 1,
  });
  geometry.clearGroups();
  geometry.translate(0, 0, -(WIDTH - 0.028) / 2);
  const pos = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (pos.getX(i) - x0) * 1.5 + noise(23 + seed * 9), pos.getZ(i) / WIDTH + 0.5);
  }
  return paint(geometry, palette(OAK, seed * 13), seed + 1);
}

function stringer(z: number, seed: number): THREE.BufferGeometry {
  const profile = new THREE.Shape();
  const count = 36;
  const span = 3.195;
  for (let i = 0; i <= count; i++) {
    const x = -span + i * span * 2 / count;
    const y = deckTop(x) - 0.025;
    if (i === 0) profile.moveTo(x, y);
    else profile.lineTo(x, y);
  }
  for (let i = count; i >= 0; i--) {
    const x = -span + i * span * 2 / count;
    const segment = (i % 12) / 12;
    const y = 0.014 + 0.10 * Math.sin(Math.PI * segment) + 0.044 * (1 - (x / span) ** 2);
    profile.lineTo(x, Math.min(deckTop(x) * .67, y));
  }
  profile.closePath();
  const thickness = 0.22;
  const geometry = new THREE.ExtrudeGeometry(profile, {
    depth: thickness, bevelEnabled: true, bevelSize: 0.012,
    bevelThickness: 0.012, bevelSegments: 1, curveSegments: 1,
  });
  geometry.clearGroups();
  geometry.translate(0, 0, z - thickness / 2);
  const uv = geometry.getAttribute('uv');
  const pos = geometry.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getY(i) * 1.2 + seed / 13, pos.getX(i) / LENGTH + 0.5);
  return paint(geometry, '#70441f', seed);
}

function hempTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const size = 128;
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not make hemp texture');
  const data = context.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const phase = Math.PI * 2 * ((x / size) * 8 + (y / size) * 3);
    const base = 200 + 18 * Math.sin(phase) + 7 * Math.sin(phase * 3) + 22 * noise(size * y + x);
    const i = (size * y + x) * 4;
    data.data[i] = base;
    data.data[i + 1] = base;
    data.data[i + 2] = base;
    data.data[i + 3] = 255;
  }
  context.putImageData(data, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'Braided hemp fiber';
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function tube(points: THREE.Vector3[], radius: number, segments: number): THREE.BufferGeometry {
  const path = new THREE.CatmullRomCurve3(points);
  const source = new THREE.TubeGeometry(path, segments, radius, 8, false);
  const mesh = source.toNonIndexed();
  source.dispose();
  return paint(mesh, '#ad7f44', 32);
}

export function createWoodenFootbridgeModel(options: WoodenFootbridgeOptions = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Bridge_wooden_footbridge';
  const assemblies = new THREE.Group();
  assemblies.name = 'Bridge assemblies';
  root.add(assemblies);
  const oakGrain = grainTexture();
  oakGrain.wrapS = oakGrain.wrapT = THREE.RepeatWrapping;
  const oak = new THREE.MeshStandardMaterial({name:'Weathered oak',map:oakGrain,vertexColors:true,roughness:.86});
  const rope = new THREE.MeshStandardMaterial({name:'Hemp railing',map:hempTexture(),vertexColors:true,roughness:.91});
  const moss = new THREE.MeshStandardMaterial({name:'End-beam moss',vertexColors:true,roughness:.96});
  const nodes: Record<string, THREE.Group> = {};
  const meshes: Record<string, THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>> = {};
  const sockets: Record<string, THREE.Object3D> = {};
  function part(name: string): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    group.userData.componentId = name;
    nodes[name] = group;
    assemblies.add(group);
    return group;
  }
  function add(group: THREE.Group, name: string, geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial): void {
    material.wireframe = options.wireframe ?? false;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.userData.componentId = group.name;
    mesh.userData.explodeWithParent = true;
    mesh.castShadow = options.castShadow ?? true;
    mesh.receiveShadow = options.receiveShadow ?? true;
    group.add(mesh);
    meshes[group.name + ':' + name] = mesh;
  }

  const deck = part('deck');
  for (let plank = 0; plank < 16; plank++) {
    const x = -LENGTH / 2 + plank * LENGTH / 16;
    add(deck, 'Deck board ' + (plank + 1), plankProfile(x, x + LENGTH / 16, plank + 1), oak);
  }
  for (const [id, z] of [['front-stringer', 1.95], ['center-stringer', 0], ['rear-stringer', -1.95]] as const) {
    const beam = part(id);
    add(beam, 'Arched oak web', stringer(z, z === 0 ? 7 : 5), oak);
    for (const x of [-1.10, 1.10]) {
      add(beam, 'Knee ' + x, block(.23, deckTop(x) * .87, .27, .034, '#80512d', 11)
        .translate(x, deckTop(x) * .43, z), oak);
    }
  }
  for (const sign of [-1, 1]) {
    const side = sign > 0 ? 'front' : 'rear';
    const z = sign * 1.945;
    const posts = part(side + '-posts');
    const railing = part(side + '-rope');
    for (let i = 0; i < POST_X.length; i++) {
      const x = POST_X[i];
      const top = deckTop(x);
      const height = 1.18;
      add(posts, 'Oak post ' + i, block(.244, height, .244, .035, palette(OAK, i + 1), 45 + i)
        .translate(x, top + height / 2 - .045, z), oak);
      add(posts, 'Chamfer cap ' + i, block(.269, .12, .267, .033, '#ac7545', 95 + i)
        .translate(x, top + 1.152, z), oak);
      const socket = new THREE.Object3D();
      socket.name = side + '-lash-' + i;
      socket.position.set(x, top + .91, z);
      posts.add(socket);
      sockets[socket.name] = socket;
      if (i < POST_X.length - 1) {
        const next = POST_X[i + 1];
        const points = Array.from({length: 7}, (_, j) => {
          const t = j / 6;
          const at = THREE.MathUtils.lerp(x, next, t);
          const ropeY = THREE.MathUtils.lerp(deckTop(x), deckTop(next), t) + .92 - .16 * Math.sin(t * Math.PI);
          return new THREE.Vector3(at, ropeY, z + sign * .048);
        });
        add(railing, 'Catenary ' + i, tube(points, .037, 18), rope);
      }
      if (i === 0 || i === POST_X.length - 1) {
        const wraps = Array.from({length: 26}, (_, j) => {
          const t = j / 25;
          const theta = Math.PI * 5 * t;
          const square = (a: number) => Math.sign(a) * Math.abs(a) ** .66;
          return new THREE.Vector3(x + .137 * square(Math.cos(theta)), top + .83 + t * .165,
            z + .136 * square(Math.sin(theta)));
        });
        add(railing, 'Endpoint lashing ' + i, tube(wraps, .027, 32), rope);
      }
    }
  }
  for (const sign of [-1, 1]) {
    const end = part(sign < 0 ? 'entry-west' : 'entry-east');
    add(end, 'Buried end sill', block(.40, .099, 4.13, .025, '#735034', 22)
      .translate(sign * 3.001, .055, 0), oak);
    for (let patch = 0; patch < 5; patch++) {
      const shape = new THREE.IcosahedronGeometry(1, 0).scale(.05 + .035 * noise(patch), .041, .042)
        .translate(sign * (2.75 + patch * .071), .065 + .02 * noise(19 + patch), (patch % 2 ? -1 : 1) * 1.95);
      add(end, 'Moss ' + patch, paint(shape, patch % 2 ? '#596437' : '#687044', patch + 13), moss);
    }
  }

  for (const node of Object.values(nodes)) {
    const bounds = new THREE.Box3().setFromObject(node, true);
    const pivot = bounds.getCenter(new THREE.Vector3());
    pivot.y = bounds.min.y;
    node.position.copy(pivot);
    node.children.forEach((child) => child.position.sub(pivot));
  }
  const raw = new THREE.Box3().setFromObject(assemblies, true);
  const target = new THREE.Vector3(LENGTH, 1.6, WIDTH);
  const scale = target.divide(raw.getSize(new THREE.Vector3()));
  const center = raw.getCenter(new THREE.Vector3());
  assemblies.scale.copy(scale);
  assemblies.position.set(-center.x * scale.x, -raw.min.y * scale.y, -center.z * scale.z);
  root.updateMatrixWorld(true);

  if (options.mergeForExport) {
    const batches = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();
    Object.values(meshes).forEach((mesh) => {
      const pieces = batches.get(mesh.material) ?? [];
      pieces.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      batches.set(mesh.material, pieces);
    });
    assemblies.removeFromParent();
    for (const [material, pieces] of batches) {
      const combined = mergeGeometries(pieces);
      pieces.forEach((piece) => piece.dispose());
      if (!combined) throw new Error('Cannot merge bridge material ' + material.name);
      const batch = new THREE.Mesh(combined, material);
      batch.name = root.name + '_' + material.name.replaceAll(' ', '_');
      root.add(batch);
    }
    Object.values(meshes).forEach((mesh) => mesh.geometry.dispose());
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{ value: {
      nodes, meshes, sockets,
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,new THREE.Box3().setFromObject(node,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,[node]])),
    } });
  }
  return root;
}

