import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface StandingStoneOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}
type Pair = [number, number];
type Triple = [number, number, number];
type Triangle = [THREE.Vector3, THREE.Vector3, THREE.Vector3];

const V = (point: Triple) => new THREE.Vector3(...point);
const XY = (point: Pair) => new THREE.Vector2(...point);
const TAU = Math.PI * 2;
const hash = (value: number) => {
  const n = Math.sin(value * 7.1539) * 43874.79;
  return n - Math.floor(n);
};

const slab = [
  [-.63,.00],[-.72,.30],[-.68,.52],[-.75,.95],[-.76,1.46],[-.83,1.71],[-.81,2.02],
  [-.84,2.36],[-.79,2.64],[-.72,2.80],[-.56,2.86],[-.42,3.08],[-.37,3.26],
  [-.22,3.31],[.24,3.31],[.40,3.25],[.51,3.13],[.54,2.75],[.58,2.33],
  [.62,1.96],[.64,1.71],[.67,1.22],[.71,.95],[.68,.61],[.72,.32],[.68,.04],[.51,.0],
].map((point) => XY(point as Pair)).reverse();

function rockMap() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not paint granite texture');
  const pixels = context.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const broad = Math.sin(.107 * x + .12 * y + 2 * Math.sin(.05 * y)) * Math.sin(.132 * y - .038 * x);
      const granular = Math.cos(.46 * x - .84 * y) * Math.sin(.69 * y + .47 * x);
      const mica = Math.max(0, Math.sin(.087 * x - .183 * y + Math.sin(y * .128))) ** 12;
      const random = hash(x * 117 + y * 367);
      const fade = (y / 256) ** 6;
      const blotch = Math.max(0, .54 * broad + .43 * granular - .24);
      const n = 203 + 21 * broad + 14 * mica + 11 * granular + 26 * random - 30 * fade;
      const i = (y * 256 + x) * 4;
      pixels.data[i] = n - 21 * blotch;
      pixels.data[i + 1] = n - (11 * blotch + 8 * fade);
      pixels.data[i + 2] = n - (62 * blotch + 19 * fade);
      pixels.data[i + 3] = 255;
    }
  }
  context.putImageData(pixels, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'Granite grain and olive weathering';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function spiralPoint(t: number) {
  const radius = .022 + .414 * t;
  const angle = -.39 - (1 - t) * TAU * 1.73;
  return new THREE.Vector2(-.145 + radius * Math.cos(angle), 2.398 + radius * .98 * Math.sin(angle));
}

function makeChannel(halfWidth: number, samples = 26) {
  const left: THREE.Vector2[] = [];
  const right: THREE.Vector2[] = [];
  for (let i = 0; i < samples; i++) {
    const t = i / (samples - 1);
    const point = spiralPoint(t);
    const tangent = spiralPoint(Math.min(1, t + .003)).sub(spiralPoint(Math.max(0, t - .003))).normalize();
    const width = halfWidth * (.16 + .84 * Math.sin(Math.PI * t) ** .54);
    const offset = new THREE.Vector2(-tangent.y, tangent.x).multiplyScalar(width);
    left.push(point.clone().add(offset));
    right.push(point.clone().sub(offset));
  }
  const outline = [...left, ...right.reverse()];
  if (!THREE.ShapeUtils.isClockWise(outline)) outline.reverse();
  return outline;
}

function place(points: THREE.Vector2[], depth: number) {
  return points.map(({ x, y }) => V([x, y, depth + .125 * x - .027 * y]));
}

function triangulate(outer: THREE.Vector2[], inner: THREE.Vector2[][], depth: number, front: boolean) {
  const vertex = place([...outer, ...inner.flat()], depth);
  return THREE.ShapeUtils.triangulateShape(outer, inner).map(([a, b, c]): Triangle => {
    const p = vertex[a], q = vertex[b], r = vertex[c];
    const cross = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    return (cross > 0) === front ? [p, q, r] : [p, r, q];
  });
}

function wall(front: THREE.Vector3[], back: THREE.Vector3[]) {
  const triangles: Triangle[] = [];
  for (let i = 0; i < front.length; i++) {
    const j = (i + 1) % front.length;
    triangles.push([front[i], back[i], back[j]], [front[i], back[j], front[j]]);
  }
  return triangles;
}

function surface(tris: Triangle[], hex: string, seed: number, textured: boolean, variation = .25) {
  const color = new THREE.Color(hex);
  const xyz: number[] = [];
  const rgb: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i < tris.length; i++) {
    const sideShade = textured ? 1 - variation * .48 + variation * hash(i * 11 + seed) : .96 + .08 * hash(i + seed);
    for (const pos of tris[i]) {
      xyz.push(...pos.toArray());
      uv.push(.501 + .39 * pos.x + .27 * pos.z, .018 + .281 * pos.y + .07 * pos.z);
      const shade = sideShade * (textured ? .76 + .25 * Math.min(1, pos.y / 1.2) : 1);
      rgb.push(color.r * shade, color.g * shade, color.b * shade);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  g.computeVertexNormals();
  return g;
}

function nudgeBorder(rim: THREE.Vector2[], amount: number, seed: number) {
  return rim.map((pt, i) => {
    const x = pt.x + amount * pt.x * (.48 + .78 * hash(i + seed));
    const y = pt.y + amount * (pt.y - 1.66) * (.36 + .55 * hash(i * 7 + seed));
    return XY([x, Math.max(0, y)]);
  });
}

function ivyLeaf(center: Triple, scale: number, spin: number, seed: number) {
  const origin = V(center);
  const crease = origin.clone().add(V([0, -.028, .045]).multiplyScalar(scale));
  const reverse = origin.clone().add(V([0, -.025, -.013]).multiplyScalar(scale));
  const edges = [
    [.018,.43],[-.19,.30],[-.47,.21],[-.36,-.12],[-.56,-.38],
    [-.21,-.31],[-.09,-.75],[.14,-.57],[.23,-.31],[.59,-.37],
    [.35,-.08],[.46,.26],[.21,.32],
  ].map(([x, y], i) => V([x * scale, y * scale, (i % 2 ? -.025 : .018) * scale])
    .applyAxisAngle(V([0, 0, 1]), spin).add(origin));
  const faces: Triangle[] = [];
  for (let i = 0; i < edges.length; i++) {
    const next = edges[(i + 1) % edges.length];
    faces.push([crease, edges[i], next], [reverse, next, edges[i]]);
  }
  const green = ['#53592a', '#657039', '#5b6331', '#6f7841'][seed % 4];
  return surface(faces, green, seed, true, .32);
}

function ivyStem(points: Triple[]) {
  const curve = new THREE.CatmullRomCurve3(points.map(V));
  const sections = 15;
  const sides = 5;
  const frames = curve.computeFrenetFrames(sections, false);
  const rings = Array.from({ length: sections + 1 }, (_, i) => {
    const t = i / sections;
    const radius = .009 + .022 * t;
    const center = curve.getPointAt(t);
    return Array.from({ length: sides }, (_, j) => center.clone()
      .addScaledVector(frames.normals[i], radius * Math.cos(TAU * j / sides))
      .addScaledVector(frames.binormals[i], radius * Math.sin(TAU * j / sides)));
  });
  const faces: Triangle[] = [];
  for (let j = 0; j < sides; j++) {
    const next = (j + 1) % sides;
    for (let i = 1; i <= sections; i++) {
      faces.push([rings[i - 1][j], rings[i - 1][next], rings[i][next]],
        [rings[i - 1][j], rings[i][next], rings[i][j]]);
    }
    faces.push([curve.getPointAt(0), rings[0][next], rings[0][j]],
      [curve.getPointAt(1), rings[sections][j], rings[sections][next]]);
  }
  return surface(faces, '#574533', 441, true);
}

function chip(center: Triple, scale: Triple, seed: number) {
  const geo = new THREE.IcosahedronGeometry(1, 0).rotateY(seed).scale(...scale).translate(...center);
  const positions = geo.getAttribute('position');
  const triangles: Triangle[] = [];
  for (let i = 0; i < positions.count; i += 3) {
    triangles.push([i, i + 1, i + 2].map((index) => {
      const p = new THREE.Vector3().fromBufferAttribute(positions, index);
      p.y = Math.max(0, p.y);
      return p;
    }) as Triangle);
  }
  geo.dispose();
  return surface(triangles, '#6f6455', seed, true, .42);
}

export function createAncientStandingStoneModel(options: StandingStoneOptions = {}) {
  const lit = options.variant === 'glowing_rune';
  const root = new THREE.Group();
  root.name = 'Prop_ancient_standing_stone';
  const frame = new THREE.Group();
  root.add(frame);
  const granite = new THREE.MeshStandardMaterial({ name: 'Weathered granite and ivy', vertexColors: true,
    map: rockMap(), roughness: .95, wireframe: options.wireframe ?? false });
  const engraving = new THREE.MeshStandardMaterial({ name: 'Carved spiral floor', vertexColors: true,
    emissive: lit ? '#70c739' : '#000000', emissiveIntensity: lit ? .6 : 0,
    roughness: .94, wireframe: options.wireframe ?? false });
  const nodes: Record<string, THREE.Group> = {};
  const meshes: Record<string, THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>> = {};
  function group(id: string) {
    const part = new THREE.Group();
    part.name = id;
    part.userData.componentId = id;
    frame.add(part);
    nodes[id] = part;
    return part;
  }
  function add(part: THREE.Group, name: string, geometry: THREE.BufferGeometry, material = granite) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.userData.componentId = part.name;
    mesh.castShadow = options.castShadow ?? false;
    mesh.receiveShadow = options.receiveShadow ?? false;
    meshes[part.name + '-' + part.children.length] = mesh;
    part.add(mesh);
  }

  const face = group('granite-front');
  const sides = group('beveled-shoulder');
  const rear = group('granite-back');
  const channel = group('engraved-spiral');
  const floor = group('rune-floor');
  const ivy = group('climbing-ivy');
  const crown = group('crown-ivy-leaves');
  const trail = group('trailing-ivy-leaves');
  const splinters = group('ground-stone-chips');

  const rim = nudgeBorder(slab, -.119, 92);
  const angledBack = nudgeBorder(slab, -.21, 21);
  const rearRim = nudgeBorder(slab, -.294, 44);
  const runeRim = makeChannel(.034);
  const runeFloor = makeChannel(.024);
  add(face, 'Front granite panel surrounding the cut', surface(triangulate(rim, [runeRim], .465, true), '#6f6459', 1, true, .19));
  add(sides, 'Irregular chisel bevel along shoulders', surface(wall(place(rim,.465), place(slab,.302)), '#756858', 45, true, .38));
  add(sides, 'Broken side facets', surface(wall(place(slab,.302), place(angledBack,-.362)), '#61594e', 28, true, .32));
  add(rear, 'Chamfered rear heel', surface(wall(place(angledBack,-.362), place(rearRim,-.512)), '#5b534a', 29, true));
  add(rear, 'Closed coarse rear panel', surface(triangulate(rearRim, [], -.512, false), '#675d52', 62, true));
  add(channel, 'Recessed spiral sidewalls', surface(wall(place(runeRim,.465), place(runeFloor,.399)), '#4e4537', 41, true));
  add(floor, 'Blind spiral groove bed', surface(triangulate(runeFloor, [], .399, true), lit ? '#416323' : '#383129', 31, false), engraving);
  add(ivy, 'Continuous ivy leader', ivyStem([
    [.545,.73,.46],[.54,1.02,.475],[.575,1.31,.46],[.55,1.68,.466],[.562,1.99,.46],
    [.50,2.25,.484],[.472,2.55,.485],[.44,2.78,.475],[.348,3.032,.494],[.22,3.18,.522],[.13,3.32,.338],
  ]));
  const leaves: [Triple, number, number][] = [
    [[.11,3.29,.391],.26,1.12],[[.26,3.21,.518],.33,.89],[[.23,3.04,.545],.38,-.26],
    [[.45,2.98,.472],.30,1.09],[[.037,3.034,.477],.19,-.70],[[.42,2.66,.52],.32,-.30],
    [[.57,2.24,.516],.28,.18],[[.51,1.938,.535],.255,-.43],[[.602,1.616,.457],.185,.62],
    [[.54,1.38,.511],.236,.01],[[.545,.995,.493],.16,-.32],
  ];
  leaves.forEach(([center, size, spin], i) => add(i < 6 ? crown : trail, 'Folded ivy leaf ' + (i + 1), ivyLeaf(center, size, spin, i + 13)));
  const chips: [Triple, Triple][] = [
    [[-.584,.089,.406],[.168,.103,.136]],[[.214,.052,.518],[.115,.06,.077]],[[.43,.064,-.466],[.158,.087,.112]],
  ];
  chips.forEach(([center, size], i) => add(splinters, 'Ground granite fragment ' + (i + 1), chip(center, size, 3 + i * 4)));

  const bounds = new THREE.Box3().setFromObject(frame, true);
  const size = V([1.8, 3.4, 1.2]).divide(bounds.getSize(new THREE.Vector3()));
  const center = bounds.getCenter(new THREE.Vector3());
  for (const mesh of Object.values(meshes)) {
    mesh.geometry.translate(-center.x, -bounds.min.y, -center.z).scale(size.x, size.y, size.z);
  }
  for (const node of Object.values(nodes)) {
    const box = new THREE.Box3().setFromObject(node, true);
    const pivot = box.getCenter(new THREE.Vector3());
    pivot.y = box.min.y;
    node.position.copy(pivot);
    node.children.forEach((child) => child.position.sub(pivot));
  }
  const mount = new THREE.Object3D();
  mount.name = 'StandingStoneGroundPivot';
  root.add(mount);
  root.updateMatrixWorld(true);
  if (options.mergeForExport) {
    for (const material of [granite, engraving]) {
      const pieces = Object.values(meshes).filter((piece) => piece.material === material)
        .map((piece) => piece.geometry.clone().applyMatrix4(piece.matrixWorld));
      const packed = mergeGeometries(pieces);
      pieces.forEach((piece) => piece.dispose());
      if (!packed) throw new Error('Could not batch the ancient standing stone');
      const mesh = new THREE.Mesh(packed, material);
      mesh.name = material.name.replaceAll(' ', '_');
      mesh.castShadow = options.castShadow ?? false;
      mesh.receiveShadow = options.receiveShadow ?? false;
      root.add(mesh);
    }
    frame.removeFromParent();
    for (const mesh of Object.values(meshes)) mesh.geometry.dispose();
  } else {
    Object.defineProperty(root.userData, 'sculptRuntime', { value: {
      nodes, meshes, sockets: { mount },
      colliders: Object.fromEntries(Object.entries(nodes).map(([id, part]) => [id, new THREE.Box3().setFromObject(part, true)])),
      destructionGroups: Object.fromEntries(Object.entries(nodes).map(([id, part]) => [id, [part]])),
    } });
  }
  return root;
}

