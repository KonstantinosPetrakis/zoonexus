import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

interface OrchardTreeOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

type Point = [number, number, number];
type BarkKnot = [number, number, number, number];

const FORWARD = new THREE.Vector3(0, 0, 1);
const TAU = 2 * Math.PI;
const v = ([x, y, z]: Point) => new THREE.Vector3(x, y, z);
const fract = (value: number) => value - Math.floor(value);
const seeded = (seed: number) => fract(Math.sin(seed * 523.7289) * 71369.458);

const palettes = {
  blue: {
    bark: '#594e44', moss: '#646741',
    leaves: ['#294b4a', '#335958', '#3a6362', '#3d6868', '#51746b', '#316064'],
    flower: '#adcdd8', bud: '#e0be69',
  },
  red: {
    bark: '#634333', moss: '#746339',
    leaves: ['#713e51', '#88475e', '#a34e69', '#b5627b', '#ce7892', '#944a63'],
    flower: '#f9bed1', bud: '#f3bd67',
  },
  autumn_gold: {
    bark: '#5d4331', moss: '#736242',
    leaves: ['#8e4823', '#a65d23', '#b57127', '#c9872b', '#d8a639', '#a86425'],
    flower: '#f8ce67', bud: '#8b432b',
  },
};

function grainMap(bark: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not paint orchard tree atlas');
  const image = context.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const scale = bark ? 1 : .68;
      const ripple = Math.sin(y * .11) * 2 + Math.sin(y * .042 + x * .052) * 1.9;
      const striation = Math.sin(x * .53 + ripple);
      const mottling = Math.sin((x * .29 + y * .14) * scale) * Math.cos((y * .31 - x * .22) * scale);
      const fine = seeded(x * 499 + y * 37);
      const value = bark ? 192 + striation * 21 + mottling * 14 + fine * 18 : 210 + mottling * 23 + fine * 20;
      const i = (y * 128 + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = value;
      image.data[i + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.name = bark ? 'Twisting orchard bark grain' : 'Orchard canopy leaf mottling';
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function colored(geometry: THREE.BufferGeometry, color: string,
  shade: (x: number, y: number, z: number) => number) {
  const p = geometry.getAttribute('position');
  const rgb = new Float32Array(p.count * 3);
  const tint = new THREE.Color(color);
  for (let i = 0; i < p.count; i++) {
    const k = shade(p.getX(i), p.getY(i), p.getZ(i));
    rgb.set([k * tint.r, k * tint.g, k * tint.b], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  return geometry;
}

function curvedWood(knots: BarkKnot[], sides: number, sections: number, bark: string, moss: string, seed: number) {
  const bend = new THREE.CatmullRomCurve3(knots.map(([x, y, z]) => v([x, y, z])), false, 'centripetal');
  const frames = bend.computeFrenetFrames(sections, false);
  const ring: THREE.Vector3[][] = [];
  const rgb: number[] = [];
  const uv: number[] = [];
  const xyz: number[] = [];
  const wood = new THREE.Color(bark);
  const algae = new THREE.Color(moss);
  const tint = new THREE.Color();
  for (let j = 0; j <= sections; j++) {
    const t = j / sections;
    const center = bend.getPointAt(t);
    const knot = bend.getUtoTmapping(t, 0) * (knots.length - 1);
    const i = Math.min(knots.length - 2, Math.floor(knot));
    const radius = THREE.MathUtils.lerp(knots[i][3], knots[i + 1][3], knot - i);
    ring.push(Array.from({ length: sides }, (_, side) => {
      const a = TAU * side / sides - t * 1.2;
      const width = radius * (1 + .15 * Math.sin(3 * a + seed) + .058 * Math.cos(side * 2 + t * 4));
      return center.clone().addScaledVector(frames.normals[j], width * Math.cos(a))
        .addScaledVector(frames.binormals[j], width * Math.sin(a));
    }));
  }
  function put(j: number, side: number, center?: THREE.Vector3) {
    const point = center ?? ring[j][side % sides];
    const stripe = .84 + .26 * seeded(seed + side * 18.914);
    const mossFactor = Math.max(0, Math.sin(side * 1.91 + j * .53 + seed) * .48 + .34 - point.y * .082);
    tint.copy(wood).lerp(algae, mossFactor * .73).multiplyScalar(stripe);
    xyz.push(...point.toArray());
    uv.push(side / sides, j / sections * bend.getLength() * .88);
    rgb.push(tint.r, tint.g, tint.b);
  }
  for (let side = 0; side < sides; side++) {
    for (let j = 0; j < sections; j++) {
      put(j, side); put(j + 1, side + 1); put(j + 1, side);
      put(j, side); put(j, side + 1); put(j + 1, side + 1);
    }
    put(0, side, bend.getPointAt(0)); put(0, side + 1); put(0, side);
    put(sections, side, bend.getPointAt(1)); put(sections, side); put(sections, side + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function cloud(center: THREE.Vector3, size: THREE.Vector3, detail: number, tint: string, seed: number) {
  const geometry = new THREE.IcosahedronGeometry(1, detail);
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const lobes = 1 + .095 * Math.sin(7 * x - 5 * z + seed) * Math.cos(6 * y + seed * .63);
    position.setXYZ(i, lobes * x, lobes * (y < 0 ? y * .80 : y), lobes * z);
  }
  colored(geometry, tint, (x, y, z) => .86 + .37 * y + .14 * Math.sin(6 * x + 9 * z + seed));
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal');
  const smooth = new THREE.Vector3();
  const facet = new THREE.Vector3();
  for (let i = 0; i < normals.count; i++) {
    smooth.fromBufferAttribute(position, i).normalize();
    facet.fromBufferAttribute(normals, i).lerp(smooth, .55).normalize();
    normals.setXYZ(i, facet.x, facet.y, facet.z);
  }
  geometry.scale(...size.toArray()).translate(...center.toArray());
  return geometry;
}

function bloom(center: THREE.Vector3, aim: THREE.Vector3, radius: number, petal: string, bud: string, seed: number) {
  const rotation = new THREE.Quaternion().setFromUnitVectors(FORWARD, aim);
  const pieces: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const angle = TAU * i / 5 + seed;
    const petalShape = new THREE.SphereGeometry(1, 6, 2);
    const geometry = petalShape.toNonIndexed()
      .scale(radius * .51, radius * .35, radius * .185)
      .translate(radius * .59, 0, radius * .025).rotateZ(angle);
    petalShape.dispose();
    pieces.push(colored(geometry, petal, (_x, _y, z) => 1 + z * 3));
  }
  pieces.push(colored(new THREE.OctahedronGeometry(radius * .32).scale(1, 1, .54)
    .translate(0, 0, radius * .18), bud, () => 1));
  const built = mergeGeometries(pieces);
  pieces.forEach((piece) => piece.dispose());
  if (!built) throw new Error('Could not assemble orchard flower');
  return built.applyQuaternion(rotation).translate(...center.toArray());
}

export function createOrchardTreeModel(options: OrchardTreeOptions = {}): THREE.Group {
  const theme = palettes[options.variant as keyof typeof palettes] ?? palettes.blue;
  const root = new THREE.Group();
  root.name = 'Prop_orchard_tree';
  const frame = new THREE.Group();
  root.add(frame);
  function material(name: string, roughness: number, map?: THREE.Texture) {
    return new THREE.MeshStandardMaterial({ name, roughness, map, vertexColors: true,
      wireframe: options.wireframe ?? false });
  }
  const bark = material('Gnarled bark with muted moss', .94, grainMap(true));
  const foliage = material('Layered orchard foliage', .89, grainMap(false));
  const flowers = material('Five petal canopy blossoms', .78);
  const nodes: Record<string, THREE.Group> = {};
  const meshes: Record<string, THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>> = {};
  function group(id: string) {
    const node = new THREE.Group();
    node.name = id;
    node.userData.componentId = id;
    nodes[id] = node;
    frame.add(node);
    return node;
  }
  function add(node: THREE.Group, name: string, geometry: THREE.BufferGeometry, finish: THREE.MeshStandardMaterial) {
    const mesh = new THREE.Mesh(geometry, finish);
    mesh.name = name;
    mesh.userData.componentId = node.name;
    mesh.castShadow = options.castShadow ?? false;
    mesh.receiveShadow = options.receiveShadow ?? false;
    meshes[node.name + '-' + node.children.length] = mesh;
    node.add(mesh);
  }
  function wood(node: THREE.Group, name: string, knots: BarkKnot[], sides: number, sections: number, seed: number) {
    add(node, name, curvedWood(knots, sides, sections, theme.bark, theme.moss, seed), bark);
  }

  const trunk = group('gnarled-rootstock');
  const roots = group('splayed-surface-roots');
  const left = group('left-fork-bough');
  const right = group('right-fork-bough');
  const crown = group('upper-crown');
  const low = group('lower-canopy-clouds');
  const middle = group('middle-canopy-clouds');
  const lobes = group('scalloped-leaf-lobes');
  const flowersGroup = group('petal-sprays');
  const rearFlowers = group('rear-petal-sprays');
  const crests = group('canopy-crests');
  const leftTips = group('left-branch-tips');
  const rightTips = group('right-branch-tips');

  wood(trunk, 'Gnarled continuous stock', [
    [-.16,.25,0,.43],[-.25,.73,-.06,.42],[-.05,1.31,.01,.41],[.29,1.87,.015,.40],
    [.32,2.17,-.05,.34],[.15,2.50,-.04,.29],[.08,2.74,-.01,.24],
  ], 12, 14, 1);
  const rootAngles = [.57, 2.08, 4.14, 5.55];
  rootAngles.forEach((angle, i) => {
    const x = 1.11 * Math.sin(angle), z = Math.cos(angle);
    const reach = 1.24 + .09 * Math.cos(i * 2.4);
    wood(roots, 'Curling anchoring root ' + (i + 1), [
      [-.15 + .12*x,.68,.13*z,.21],
      [-.15 + .41*x,.37,.42*z,.195],
      [-.15 + .74*x,.23,.69*z,.148],
      [-.14 + (reach-.23)*x,.21,(reach-.23)*z,.094],
      [-.14 + (reach-.099)*x+.04*z,.151,(reach-.099)*z-.04*x,.058],
      [-.14 + reach*x+.092*z,.054,reach*z-.093*x,.019],
    ], 7, 5, i + 8);
  });
  const leftFork: BarkKnot[] = [
    [.13,2.38,-.01,.262],[-.30,2.63,.02,.26],[-.70,2.89,.05,.20],
    [-1.16,3.01,.10,.136],[-1.60,3.31,.31,.09],[-1.68,3.79,.34,.039],
  ];
  const rightFork: BarkKnot[] = [
    [.25,2.36,-.045,.271],[.23,2.72,-.037,.24],[.43,3.08,-.04,.208],[.73,3.35,-.09,.18],
    [.84,3.67,-.14,.12],[.66,4.07,-.19,.054],
  ];
  wood(left, 'Sweeping left fork', leftFork, 10, 10, 15);
  wood(right, 'Raised right fork', rightFork, 10, 10, 18);
  const twigs: [THREE.Group, string, BarkKnot[]][] = [
    [leftTips,'Interior ascending left bough',[[-.44,2.92,.09,.16],[-.63,3.33,-.13,.14],[-.68,3.83,-.29,.099],[-.72,4.22,-.58,.058],[-.85,4.88,-.55,.029]]],
    [leftTips,'Left outer twig',[[-1.30,3.04,.11,.10],[-1.70,3.04,.13,.077],[-2.03,3.23,.28,.039],[-2.12,3.36,.37,.022]]],
    [leftTips,'Front peach bough',[[-.51,2.91,.17,.13],[-.62,3.32,.47,.106],[-.77,3.73,.77,.069],[-1.03,4.02,.91,.029]]],
    [rightTips,'Right outward bough',[[.44,3.16,-.04,.14],[.81,3.29,.10,.12],[1.32,3.40,.19,.102],[1.70,3.60,.52,.066],[1.90,3.86,.65,.037]]],
    [rightTips,'Rear right fork',[[.63,3.31,-.13,.13],[1.04,3.63,-.34,.11],[1.30,3.96,-.49,.068],[1.42,4.56,-.50,.034]]],
    [rightTips,'Rear core bough',[[.29,2.99,-.18,.15],[.29,3.45,-.64,.131],[.22,3.85,-1.04,.095],[.13,4.40,-1.31,.041]]],
    [rightTips,'Front central fork',[[.43,3.29,.01,.117],[.32,3.61,.39,.096],[.24,3.83,.60,.071],[.16,4.39,.67,.036]]],
  ];
  twigs.forEach(([node, name, knots], i) => wood(node, name, knots, 7, 5, i + 29));

  const boughs: [THREE.Group, Point, Point, number][] = [
    [crown,[-.72,5.69,-.01],[.82,.71,.79],3],
    [crown,[-.78,5.25,-.69],[.97,.68,.84],2],
    [crown,[-.41,5.03,.36],[.83,.67,.75],3],
    [middle,[.23,4.37,.56],[.86,.77,.79],3],
    [middle,[1.14,4.71,-.37],[.74,.65,.85],2],
    [middle,[-1.41,4.57,-.55],[.66,.48,.77],1],
    [low,[-1.57,3.88,.34],[.81,.64,.82],2],
    [low,[1.69,3.73,.54],[.65,.59,.72],2],
    [low,[.94,3.66,-.94],[.77,.57,.84],1],
    [low,[-.88,3.62,.84],[.61,.48,.64],3],
    [middle,[.15,4.32,-1.31],[.94,.63,.84],0],
  ];
  boughs.forEach(([node, position, scale, tone], index) => {
    const center = v(position), radius = v(scale);
    add(node, 'Rounded foliage cloud ' + (index + 1), cloud(center, radius, index <= 4 ? 2 : 1, theme.leaves[tone], index + 16), foliage);
    for (let i = 0; i < 3; i++) {
      const a = TAU * i / 3 + 3.18 * seeded(index + .18);
      const height = i === 0 ? .78 : -.34 + .45 * seeded(index + i * 11.7);
      const spread = i === 0 ? .48 : .81;
      const point = center.clone().add(v([radius.x * Math.sin(a) * spread, radius.y * height, radius.z * Math.cos(a) * spread]));
      const width = .31 + .11 * seeded(index * 38 + i);
      add(i === 0 ? crests : lobes, 'Scalloped leaf tuft ' + (index + 1) + '.' + (i + 1),
        cloud(point, v([width, width * .66, width * .83]), i === 0 ? 1 : 0, theme.leaves[(tone + i) % 5], (index + 9) * (i + 1)), foliage);
    }
  });
  add(crests, 'Small highest tuft', cloud(v([-.77,6.35,-.16]), v([.23,.18,.27]), 1, theme.leaves[4], 69), foliage);
  add(lobes, 'Low left twig foliage', cloud(v([-2.09,3.35,.40]), v([.277,.245,.28]), 0, theme.leaves[2], 83), foliage);
  add(lobes, 'Central hanging leaves', cloud(v([.28,3.82,.49]), v([.37,.37,.31]), 0, theme.leaves[1], 84), foliage);
  const flowerClouds = [0, 3, 4, 6, 7, 9, 10];
  for (const i of flowerClouds) {
    const [, position, scale] = boughs[i];
    for (let j = 0; j < 3; j++) {
      const back = i === 10 ? -1 : 1;
      const x = (j % 2 ? .25 : -.21) + .20 * seeded(i * 17.21 + j);
      const y = .08 + (j > 1 ? .23 : -.03) + .17 * seeded(i * 2.3 + j);
      const direction = v([x, y, back * Math.sqrt(1 - x * x - y * y)]);
      const center = direction.clone().multiply(v(scale)).multiplyScalar(1.036).add(v(position));
      add(back === 1 ? flowersGroup : rearFlowers, 'Orchard blossom ' + i + '.' + j,
        bloom(center, direction, .060 + seeded(i + j * 12) * .039, theme.flower, theme.bud, j * 1.4), flowers);
    }
  }
  const bounds = new THREE.Box3().setFromObject(frame, true);
  const scale = v([4.8, 6.5, 4.8]).divide(bounds.getSize(new THREE.Vector3()));
  const center = bounds.getCenter(new THREE.Vector3());
  for (const mesh of Object.values(meshes)) {
    mesh.geometry.translate(-center.x, -bounds.min.y, -center.z).scale(scale.x, scale.y, scale.z);
  }
  for (const node of Object.values(nodes)) {
    const box = new THREE.Box3().setFromObject(node, true);
    const pivot = box.getCenter(new THREE.Vector3());
    pivot.y = box.min.y;
    node.position.copy(pivot);
    node.children.forEach((child) => child.position.sub(pivot));
  }
  const mount = new THREE.Object3D();
  mount.name = 'OrchardTreeGroundPivot';
  root.add(mount);
  root.updateMatrixWorld(true);
  if (options.mergeForExport) {
    for (const finish of [bark, foliage, flowers]) {
      const pieces = Object.values(meshes).filter((mesh) => mesh.material === finish)
        .map((mesh) => mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const packed = mergeGeometries(pieces);
      pieces.forEach((piece) => piece.dispose());
      if (!packed) throw new Error('Could not batch the orchard tree');
      const batch = new THREE.Mesh(packed, finish);
      batch.name = finish.name.replaceAll(' ', '_');
      batch.castShadow = options.castShadow ?? false;
      batch.receiveShadow = options.receiveShadow ?? false;
      root.add(batch);
    }
    frame.removeFromParent();
    Object.values(meshes).forEach((mesh) => mesh.geometry.dispose());
  } else {
    Object.defineProperty(root.userData, 'sculptRuntime', { value: {
      nodes, meshes, sockets: { mount },
      colliders: Object.fromEntries(Object.entries(nodes).map(([id, part]) => [id, new THREE.Box3().setFromObject(part, true)])),
      destructionGroups: Object.fromEntries(Object.entries(nodes).map(([id, part]) => [id, [part]])),
    } });
  }
  return root;
}

