import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

interface ShrubOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const TURN = 2 * Math.PI;
const GREEN = ['#5a741c', '#4f661d', '#3f591a', '#36501d', '#2a451b'];
const BERRIES = ['#a82914', '#bb3018', '#c34a1b', '#96201c'];

function point(x: number, y: number, z: number): THREE.Vector3 {
  return new THREE.Vector3(x, y, z);
}

function polar(angle: number, radius: number, y: number): THREE.Vector3 {
  return point(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
}

function paint(geometry: THREE.BufferGeometry, color: string, contrast: number) {
  const positions = geometry.getAttribute('position');
  const shades = new Float32Array(positions.count * 3);
  const tint = new THREE.Color(color);
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox!;
  const height = Math.max(bounds.max.y - bounds.min.y, .001);
  for (let i = 0; i < positions.count; i++) {
    const y = (positions.getY(i) - bounds.min.y) / height;
    const variation = Math.sin(positions.getX(i) * 23 + positions.getZ(i) * 17) * .05;
    const light = 1 + (y - .5 + variation) * contrast;
    shades.set([tint.r * light, tint.g * light, tint.b * light], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(shades, 3));
  return geometry;
}

function roundShape(center: THREE.Vector3, scale: THREE.Vector3, detail: number, color: string) {
  const shape = new THREE.IcosahedronGeometry(1, detail);
  shape.setAttribute('normal', shape.getAttribute('position').clone());
  shape.scale(scale.x, scale.y, scale.z).translate(center.x, center.y, center.z);
  return paint(shape, color, .52);
}

function taperedTwig(from: THREE.Vector3, to: THREE.Vector3, base: number, end: number, color: string) {
  const offset = to.clone().sub(from);
  const rotation = new THREE.Quaternion().setFromUnitVectors(UP, offset.clone().normalize());
  const center = from.clone().lerp(to, .5);
  const indexed = new THREE.CylinderGeometry(end, base, offset.length(), 7, 1);
  const geometry = indexed.toNonIndexed();
  indexed.dispose();
  geometry.applyQuaternion(rotation).translate(center.x, center.y, center.z);
  return paint(geometry, color, .4);
}

// The closed lens has a raised center vein and a convex reverse face.
function leaf(start: THREE.Vector3, angle: number, length: number, width: number,
  rise: number, color: string) {
  const axis = polar(angle, 1, 0);
  const side = polar(angle + Math.PI / 2, 1, 0);
  const outline = [
    start.clone(), start.clone().addScaledVector(axis, .30 * length).addScaledVector(side, .80 * width),
    start.clone().addScaledVector(axis, .66 * length).addScaledVector(side, width),
    start.clone().addScaledVector(axis, length).addScaledVector(UP, rise),
    start.clone().addScaledVector(axis, .66 * length).addScaledVector(side, -width),
    start.clone().addScaledVector(axis, .30 * length).addScaledVector(side, -.80 * width),
  ];
  outline[1].y += rise * .24;
  outline[2].y += rise * .56;
  outline[4].y += rise * .56;
  outline[5].y += rise * .24;
  const mid = start.clone().addScaledVector(axis, length * .51).addScaledVector(UP, rise * .5);
  const ridge = mid.clone().addScaledVector(UP, width * .52);
  const reverse = mid.clone().addScaledVector(UP, -width * .23);
  const position: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i < outline.length; i++) {
    const current = outline[i];
    const next = outline[(i + 1) % outline.length];
    position.push(...ridge.toArray(), ...current.toArray(), ...next.toArray());
    position.push(...reverse.toArray(), ...next.toArray(), ...current.toArray());
    uv.push(.5, .5, 0, 0, 1, 0, .5, .5, 1, 0, 0, 0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return paint(geometry, color, .52);
}

export function createOrchardShrubModel(options: ShrubOptions = {}): THREE.Group {
  const blossom = options.variant === 'blossom';
  const root = new THREE.Group();
  root.name = 'Bush_orchard_shrub';
  const parts = new THREE.Group();
  root.add(parts);

  function finish(name: string, roughness: number) {
    return new THREE.MeshStandardMaterial({ name, color: 0xffffff, vertexColors: true,
      roughness, wireframe: options.wireframe ?? false });
  }

  const foliage = finish('Orchard leaves', .89);
  const bark = finish('Orchard bark', .94);
  const crop = finish(blossom ? 'Orchard blossoms' : 'Orchard berries', blossom ? .88 : .58);
  const nodes: Record<string, THREE.Group> = {};
  const meshes: Record<string, THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>> = {};

  function group(id: string) {
    const node = new THREE.Group();
    node.name = id;
    nodes[id] = node;
    parts.add(node);
    return node;
  }

  function add(group: THREE.Group, name: string, geometry: THREE.BufferGeometry,
    material: THREE.MeshStandardMaterial) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.userData.componentId = group.name;
    mesh.castShadow = options.castShadow ?? false;
    mesh.receiveShadow = options.receiveShadow ?? false;
    meshes[group.name + '-' + group.children.length] = mesh;
    group.add(mesh);
  }

  const base = group('root-stock');
  const branches = group('woody-fan');
  const interior = group('canopy-interior');
  const skirt = group('skirt-sprays');
  const shoulder = group('side-sprays');
  const crown = group('crown-sprays');
  const rosettes = group('leaf-rosettes');
  const stems = group('fruit-stems');
  const clusters = group('fruit-clusters');

  add(base, 'Flared rooted base', taperedTwig(point(0, 0, 0), point(-.026, .27, .014), .157, .085, '#482f1d'), bark);
  for (let i = 0; i < 6; i++) {
    const angle = TURN * i / 6 + .21;
    const start = polar(angle, .032, .035);
    const bend = polar(angle + .25, .17 + .019 * (i % 3), .26);
    const end = polar(angle + .11, .47, .62 + .05 * (i % 3));
    const rootFlare = polar(angle, .17, .04);
    add(base, 'Root flare ' + i, taperedTwig(rootFlare, start, .030, .049, '#51351f'), bark);
    add(branches, 'Lower curved bough ' + i, taperedTwig(start, bend.clone().lerp(end, .1), .061, .046, '#4e321d'), bark);
    add(branches, 'Upper outward bough ' + i, taperedTwig(bend, end, .051, .028, '#51351f'), bark);
  }

  add(interior, 'Dense interior of the leaf canopy',
    roundShape(point(0, .87, 0), point(.68, .49, .64), 1, '#27421c'), foliage);

  function spray(node: THREE.Group, center: THREE.Vector3, radius: number, seed: number, isCrown: boolean) {
    if (!isCrown || seed % 2 === 0) {
      add(node, 'Dense leaf base', roundShape(center.clone().addScaledVector(UP, -.06),
        point(radius * .79, radius * .34, radius * .79), 0, GREEN[4]), foliage);
    }
    const outward = Math.atan2(center.z, center.x);
    for (let i = 0; i < 7; i++) {
      const direction = outward + TURN * i / 7 + .32 * Math.sin(seed * 8 + i * 3);
      const start = center.clone().add(polar(direction, radius * .10, radius * .25));
      const length = radius * (1.08 + .16 * Math.sin(seed + i * 5));
      const dip = -radius * (.54 + .26 * Math.cos(i * 2.2));
      add(node, 'Folded outer leaf', leaf(start, direction, length, radius * .45, dip,
        GREEN[(i + seed + (isCrown ? 0 : 1)) % 4]), foliage);
      if (i % 3 === 0 && (seed + i) % 2 === 0) {
        const top = center.clone().add(polar(direction + .28, radius * .05, radius * .39));
        add(node, 'Young upper leaf', leaf(top, direction + .35, length * .75,
          radius * .23, -radius * .10, GREEN[(i / 2 + seed) % 3]), foliage);
      }
    }
  }

  for (let i = 0; i < 9; i++) {
    const angle = TURN * i / 9 + .04;
    const center = polar(angle, .60 + .07 * Math.cos(i * 2.5), .48 + .06 * Math.sin(i * 2.3));
    spray(skirt, center, .28 + .03 * Math.cos(i * 1.5), i, false);
  }
  for (let i = 0; i < 9; i++) {
    const angle = TURN * i / 9 + .34;
    const center = polar(angle, .68 + .045 * Math.sin(i * 2), .86 + .045 * Math.cos(i * 1.73));
    spray(shoulder, center, .267 + .022 * Math.sin(i * 1.5), i + 11, false);
  }
  for (let i = 0; i < 7; i++) {
    const angle = TURN * i / 7 + .18;
    const center = polar(angle, .57 + .024 * Math.sin(i * 2), 1.14 + .036 * Math.cos(i * 1.73));
    spray(shoulder, center, .259 + .025 * Math.sin(i * 1.5), i + 31, false);
  }
  for (let i = 0; i < 4; i++) {
    const center = polar(TURN * i / 4 + .34, .35, 1.32 + .08 * Math.cos(i * 2.1));
    spray(crown, center, .25 + .025 * Math.sin(i * 2), i + 21, true);
  }
  spray(crown, point(-.045, 1.49, .065), .23, 25, true);

  const bearingSpots = [
    point(-.045, 1.55, .15), point(-.57, 1.21, .48), point(.55, 1.16, .52),
    point(-.58, .72, .60), point(.61, .74, .57), point(-.06, .985, .87),
    point(-.58, 1.09, -.45), point(.48, 1.18, -.51), point(.03, .75, -.81),
  ];
  bearingSpots.forEach((center, i) => {
    for (let j = 0; j < 4; j++) {
      const angle = TURN * j / 4 + .46 * i;
      add(rosettes, 'Leaf below fruit cluster', leaf(center.clone().addScaledVector(UP, -.04),
        angle, .16 + .03 * Math.sin(j * 3 + i), .042, -.044, GREEN[(i + j) % 3]), foliage);
    }
    if (blossom) {
      const base = center.clone().addScaledVector(UP, .022);
      add(stems, 'Blossom stalk', taperedTwig(center.clone().addScaledVector(UP, -.07), base, .019, .012, '#63502c'), bark);
      for (let j = 0; j < 5; j++) {
        const angle = TURN * j / 5;
        const petal = polar(angle, .060, .010).add(base);
        add(clusters, 'Rounded white-pink petal',
          roundShape(petal, point(.054, .021, .054), 0, j % 2 ? '#e9b6a6' : '#f4cee0'), crop);
      }
      add(clusters, 'Yellow blossom center', roundShape(base, point(.042, .031, .042), 0, '#e7b046'), crop);
    } else {
      const stem = center.clone().addScaledVector(UP, .045);
      add(stems, 'Berry truss', taperedTwig(center.clone().addScaledVector(UP, -.05), stem, .016, .009, '#685333'), bark);
      for (let j = 0; j < 3; j++) {
        const angle = i * .39 + j * TURN / 3;
        const berry = polar(angle, .036, .044 + .009 * Math.sin(angle)).add(center);
        const size = .046 + .009 * Math.sin(i * 7 + j);
        add(clusters, 'Warm red orchard berry',
          roundShape(berry, point(size * 1.08, size, size), 0, BERRIES[(i + j) % 4]), crop);
      }
    }
  });

  for (const node of Object.values(nodes)) {
    const bounds = new THREE.Box3().setFromObject(node, true);
    const pivot = bounds.getCenter(new THREE.Vector3());
    pivot.y = bounds.min.y;
    node.position.copy(pivot);
    node.children.forEach(child => child.position.sub(pivot));
  }
  const bounds = new THREE.Box3().setFromObject(parts, true);
  const scale = point(2, 1.7, 2).divide(bounds.getSize(new THREE.Vector3()));
  const center = bounds.getCenter(new THREE.Vector3());
  parts.scale.copy(scale);
  parts.position.set(-center.x * scale.x, -bounds.min.y * scale.y, -center.z * scale.z);
  root.updateMatrixWorld(true);

  const footprint = new THREE.Object3D();
  footprint.name = 'orchard-shrub-footprint';
  root.add(footprint);

  if (options.mergeForExport) {
    const batches = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();
    for (const mesh of Object.values(meshes)) {
      const batch = batches.get(mesh.material) ?? [];
      batch.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      batches.set(mesh.material, batch);
    }
    parts.removeFromParent();
    for (const [material, batch] of batches) {
      const packed = mergeGeometries(batch);
      batch.forEach(geometry => geometry.dispose());
      if (!packed) throw new Error('Could not batch orchard shrub material ' + material.name);
      const mesh = new THREE.Mesh(packed, material);
      mesh.name = root.name + '_' + material.name.replaceAll(' ', '_');
      root.add(mesh);
    }
    Object.values(meshes).forEach(mesh => mesh.geometry.dispose());
  } else {
    Object.defineProperty(root.userData, 'sculptRuntime', { value: {
      nodes, meshes, sockets: { footprint },
      colliders: Object.fromEntries(Object.entries(nodes).map(([id, node]) => [id, new THREE.Box3().setFromObject(node, true)])),
      destructionGroups: Object.fromEntries(Object.entries(nodes).map(([id, node]) => [id, [node]])),
    } });
  }
  return root;
}
