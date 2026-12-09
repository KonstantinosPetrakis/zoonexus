import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface CrystalTotemOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

function noise(seed: number): number {
  let mixed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 4294967296;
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
      const grain = 204 + 12 * ridge + 22 * noise(seed * 3);
      const field = Math.cos(x * 0.065 + y * 0.10) + Math.sin(y * 0.09) * 0.7 + noise(seed);
      const moss = Math.max(0, Math.min((field - 1.46) * 1.05, 1));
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


function octagon(profile: ReadonlyArray<readonly [number, number]>, color: string, seed: number) {
  const sides = 8;
  const turn = 2 * Math.PI;
  const vertices: number[] = [];
  const uv: number[] = [];
  const emit = (y: number, radius: number, side: number, u: number) => {
    const angle = turn * (side + .5) / sides;
    const circumradius = radius / Math.cos(Math.PI / 8);
    vertices.push(Math.sin(angle) * circumradius, y, Math.cos(angle) * circumradius);
    uv.push(u, y * .87);
  };
  for (let ring = 1; ring < profile.length; ring++) {
    const [bottom, bottomRadius] = profile[ring - 1];
    const [top, topRadius] = profile[ring];
    for (let side = 0; side < sides; side++) {
      if (bottomRadius > 0) {
        emit(bottom, bottomRadius, side, 0);
        emit(bottom, bottomRadius, side + 1, 1);
        emit(top, topRadius, side + 1, 1);
      }
      if (topRadius > 0) {
        emit(bottom, bottomRadius, side, 0);
        emit(top, topRadius, side + 1, 1);
        emit(top, topRadius, side, 0);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return paint(geometry, color, seed);
}

function plate(outline: ReadonlyArray<readonly [number, number]>, depth: number,
  bevel: number, color: string, seed: number) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel,
    bevelThickness: bevel, bevelSegments: 1, curveSegments: 1, steps: 1 });
  geometry.clearGroups();
  return paint(geometry, color, seed);
}

function face(geometry: THREE.BufferGeometry, yaw: number, x: number, y: number, z: number) {
  return geometry.translate(x, y, z).rotateY(yaw);
}

function line(from: THREE.Vector3, to: THREE.Vector3, radius: number, color: string, seed: number) {
  const axis = to.clone().sub(from);
  const center = from.clone().lerp(to, .5);
  const indexed = new THREE.CylinderGeometry(radius, radius, axis.length(), 5, 1);
  const shape = indexed.toNonIndexed();
  indexed.dispose();
  const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize());
  shape.applyQuaternion(rotation).translate(center.x, center.y, center.z);
  return paint(shape, color, seed);
}

function crystalShape(red: boolean) {
  const position: number[] = [];
  const uv: number[] = [];
  const colors: number[] = [];
  const hues = (red ? ['#ff7eb6', '#e93e89', '#ffadc8', '#dc266c', '#ed4e9e', '#b91b62'] :
    ['#4edbdf', '#1295b5', '#87ecdf', '#16a1bd', '#4bd5e1', '#05678a']).map(color => new THREE.Color(color));
  const points = Array.from({ length: 6 }, (_, i) => {
    const angle = Math.PI * (i / 3 + 1 / 12);
    return new THREE.Vector3(Math.sin(angle) * .59, 0, Math.cos(angle) * .59);
  });
  const rails = points.map((vector, index) => new THREE.Vector3(vector.x * .85, index % 2 ? .16 : .23, vector.z * .85));
  const tip = new THREE.Vector3(0, .7, 0);
  const tail = new THREE.Vector3(0, -.7, 0);
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, hue: THREE.Color, shade: number) => {
    position.push(...a.toArray(), ...b.toArray(), ...c.toArray());
    uv.push(0, 0, 1, 0, .5, 1);
    colors.push(...hue.clone().multiplyScalar(shade).toArray(), ...hue.toArray(), ...hue.clone().multiplyScalar(.78).toArray());
  };
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    tri(points[i], points[j], rails[i], hues[i], .77);
    tri(points[j], rails[j], rails[i], hues[i], .92);
    tri(rails[i], rails[j], tip, hues[i], 1.19);
    tri(points[j], points[i], tail, hues[(i + 2) % 6], .85);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

const CRYSTAL_CENTER = 6.5;

function crystalClips(name: string) {
  const up = new THREE.Vector3(0, 1, 0);
  const idleSpin = new THREE.QuaternionKeyframeTrack(name + '.quaternion', [0, 1.8, 3.6, 5.4, 7.2],
    [0, Math.PI / 2, Math.PI, Math.PI * 1.5, Math.PI * 2].flatMap(angle =>
      new THREE.Quaternion().setFromAxisAngle(up, angle).toArray()));
  const idleBob = new THREE.VectorKeyframeTrack(name + '.position', [0, 1.8, 3.6, 5.4, 7.2],
    [0, CRYSTAL_CENTER, 0, 0, CRYSTAL_CENTER + .10, 0, 0, CRYSTAL_CENTER, 0,
      0, CRYSTAL_CENTER - .10, 0, 0, CRYSTAL_CENTER, 0]);
  const fireScale = new THREE.VectorKeyframeTrack(name + '.scale', [0, .12, .23, .46, .8],
    [1, 1, 1, 1.18, 1.10, 1.18, .84, 1.16, .84, .96, .98, .96, 1, 1, 1]);
  const fireRecoil = new THREE.VectorKeyframeTrack(name + '.position', [0, .12, .23, .46, .8],
    [0, CRYSTAL_CENTER, 0, 0, CRYSTAL_CENTER + .08, -.04, 0, CRYSTAL_CENTER - .09, -.22,
      0, CRYSTAL_CENTER + .035, .015, 0, CRYSTAL_CENTER, 0]);
  return [new THREE.AnimationClip('idle', 7.2, [idleSpin, idleBob]),
    new THREE.AnimationClip('fire', .8, [fireScale, fireRecoil])];
}

export function createCrystalTotemModel(options: CrystalTotemOptions = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Struct_crystal_totem';
  const frame = new THREE.Group();
  root.add(frame);
  const red = options.variant === 'red';
  const stone = new THREE.MeshStandardMaterial({name: 'Mossy carved stone', color: '#b8c4c2', map: ashlarTexture(), vertexColors: true, roughness: .88});
  const grain = grainTexture();
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  const wood = new THREE.MeshStandardMaterial({name: 'Carved orchard timber', map: grain, vertexColors: true, roughness: .83});
  const metal = new THREE.MeshStandardMaterial({name: 'Aged bronze and iron', vertexColors: true, roughness: .56, metalness: .34});
  const rune = new THREE.MeshStandardMaterial({name: 'Inlaid crop rune', vertexColors: true, roughness: .52,
    emissive: red ? '#ec1b77' : '#12d9de', emissiveIntensity: .32});
  const gem = new THREE.MeshStandardMaterial({name: red ? 'Pink Warden crystal' : 'Cyan Totem crystal', color: red ? '#ffc9db' : '#18e4f6', vertexColors: true,
    emissive: red ? '#ce276c' : '#02b8c7', emissiveIntensity: .54, roughness: .40, metalness: 0});
  for (const material of [stone, wood, metal, rune, gem]) material.wireframe = options.wireframe ?? false;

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
  function add(part: THREE.Group, name: string, geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.userData.componentId = part.name;
    mesh.castShadow = options.castShadow ?? false;
    mesh.receiveShadow = options.receiveShadow ?? false;
    part.add(mesh);
    meshes[part.name + '-' + part.children.length] = mesh;
    return mesh;
  }

  const foot = group('foundation');
  const steps = group('plinth-courses');
  const carvings = group('stone-scrolls');
  const shaft = group('timber-staves');
  const relief = group('wood-wheat');
  const belts = group('bronze-belts');
  const clamps = group('cradle-clamps');
  const prongs = group('cradle-prongs');
  const medallions = group('shield-backs');
  const sigils = group('shield-runes');
  const orb = group('focal-crystal');

  add(foot, 'Octagonal chiseled footing', octagon([[0, 0], [0, 2.17], [.06, 2.2], [.42, 2.12], [.51, 2.04], [.51, 0]], '#4c5758', 11), stone);
  add(steps, 'Lower carved plinth tier', octagon([[.42, 0], [.42, 1.89], [.63, 1.82], [1.00, 1.75], [1.06, 1.68], [1.06, 0]], '#445454', 15), stone);
  add(steps, 'Upper carved plinth tier', octagon([[1.0, 0], [1.0, 1.62], [1.18, 1.57], [1.82, 1.45], [1.94, 1.36], [1.94, 0]], '#435252', 24), stone);
  add(steps, 'Upper ledge and footing for tower', octagon([[1.83, 0], [1.83, 1.47], [1.88, 1.54], [2.09, 1.51], [2.20, 1.43], [2.20, 0]], '#61706d', 35), stone);
  add(shaft, 'Tightly banded central shaft', octagon([[2.08, 0], [2.08, 1.24], [4.89, .96], [5.07, .96], [5.07, 0]], '#583522', 67), wood);
  const stoneColors = ['#535d5e', '#5d6668', '#566364', '#535e62'];
  const barkColors = ['#6e4529', '#6b442a', '#77492c', '#5d3924'];
  const wheat = [[0, 0], [.057, .087], [.039, .205], [0, .254], [-.045, .144], [-.041, .063]] as const;

  for (let side = 0; side < 8; side++) {
    const yaw = side * Math.PI / 4;
    for (const [radius, y, height, columns] of [[2.15, .265, .46, 3], [1.80, 1.01, .20, 3], [1.51, 2.01, .22, 3]]) {
      const wallWidth = 2 * radius * Math.tan(Math.PI / 8);
      for (let col = 0; col < columns; col++) {
        const width = wallWidth / columns;
        const x = (col - (columns - 1) / 2) * width;
        const tint = stoneColors[(side + col + Math.round(y * 4)) % 4];
        const blockRadius = Math.min(radius - .053, 2.11);
        const masonry = block(width - .025, height, .18, .037, tint, side * 13 + col);
        add(y < .6 ? foot : steps, 'Chiseled coping stone', face(masonry, yaw, x, y, blockRadius), stone);
      }
    }
    for (const [height, y, radius] of [[.30, .68, 1.818], [.45, 1.48, 1.518]]) {
      const outline = [[-.40, 0], [-.33, .04], [-.20, .09], [-.08, height * .56], [0, height * .98],
        [.08, height * .56], [.20, .09], [.33, .04], [.40, 0], [.14, .03], [0, height * .43], [-.14, .03]] as const;
      add(carvings, 'Low-relief stone palmette', face(plate(outline, .040, 0, '#536961', side + 7),
        yaw, 0, y, radius + .025), stone);
    }
    for (let board = 0; board < 5; board++) {
      const x = (board - 2) * .188;
      const t = .085;
      const stave = [[x - t, 2.15], [x + t, 2.15], [(x + t) * .81, 4.86], [(x - t) * .81, 4.86]] as const;
      const woodBoard = plate(stave, .038, .015, barkColors[(side + board) % 4], side * 17 + board);
      const pos = woodBoard.getAttribute('position');
      for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) + 1.245 - .101 * (pos.getY(i) - 2.15));
      woodBoard.computeVertexNormals();
      add(shaft, 'Individual hewn oak stave', face(woodBoard, yaw, 0, 0, 0), wood);
    }
    const stemPoint = new THREE.Vector3(0, 2.56, 1.246);
    add(relief, 'Carved wheat stem', face(line(stemPoint, new THREE.Vector3(0, 3.46, 1.157), .033, '#8b603b', side), yaw, 0, 0, 0), wood);
    for (let row = 0; row < 4; row++) {
      for (const sign of [-1, 1]) {
        const wheatLeaf = plate(wheat, .035, .012, barkColors[(row + side) % 3], row * 17 + side)
          .rotateZ(sign * (1.02 - row * .11));
        add(relief, 'Raised wheat ear', face(wheatLeaf, yaw, 0, 2.65 + row * .185, 1.22 - row * .02), wood);
      }
    }
    for (const [y, radius] of [[2.42, 1.29], [4.63, 1.075]]) {
      const rivet = new THREE.IcosahedronGeometry(.070, 0).scale(1, 1, .78);
      add(belts, 'Hammered bronze rivet', face(paint(rivet, '#a48050', side), yaw, 0, y, radius), metal);
    }
  }
  add(belts, 'Lower corrugated bronze belt', octagon([[2.25, 0], [2.25, 1.26], [2.30, 1.305], [2.53, 1.28], [2.58, 1.235], [2.58, 0]], '#65513c', 81), metal);
  add(belts, 'Upper banded cast-bronze collar', octagon([[4.46, 0], [4.46, 1.03], [4.51, 1.086], [4.76, 1.066], [4.82, 1.02], [4.82, 0]], '#69503a', 106), metal);
  add(clamps, 'Heavy cast-iron cradle collar', octagon([[4.77, 0], [4.77, .99], [4.81, 1.02], [5.02, 1.01], [5.06, .97], [5.06, 0]], '#485460', 102), metal);
  add(clamps, 'Bronze cradle lip', octagon([[5.015, 0], [5.015, .80], [5.11, .8], [5.15, .73], [5.15, 0]], '#7f603f', 127), metal);
  for (let i = 0; i < 4; i++) {
    const yaw = Math.PI * (i / 2 + .25);
    add(clamps, 'Banded iron prong root', face(block(.38, .26, .39, .045, '#4d5868', i + 22), yaw, 0, 4.99, .96), metal);
    const hook = [[.72, 5.00], [1.10, 5.00], [1.41, 5.48], [1.30, 5.93], [1.14, 6.01],
      [.94, 6.01], [1.06, 5.56], [.90, 5.31]] as const;
    const shaft = plate(hook.map(([x,y])=>[-x,y] as const), .273, .036, '#784c32', 140 + i * 7)
      .rotateY(Math.PI / 2).translate(-.135, 0, 0).rotateY(yaw);
    add(prongs, 'Elbow-cut timber cradle prong', shaft, wood);
    const lining = [[.70, 5.02], [.85, 5.00], [1.13, 5.51], [1.02, 5.99], [.93, 6.01], [1.04, 5.55]] as const;
    const iron = plate(lining.map(([x,y])=>[-x,y] as const), .312, .022, '#4e5a67', 142 + i)
      .rotateY(Math.PI / 2).translate(-.155, 0, 0).rotateY(yaw);
    add(prongs, 'Formed iron on prong inner face', iron, metal);
    add(prongs, 'Iron wear cap above timber',
      face(block(.365, .18, .36, .035, '#475569', i * 11).rotateX(-.20), yaw, 0, 5.99, 1.14), metal);
  }

  const shieldOutline = [[0, .56], [.34, .34], [.32, -.24], [0, -.55], [-.32, -.24], [-.34, .34]] as const;
  const rows = [[[0, -.37], [0, .28]], [[0, -.13], [.16, .04]], [[0, -.13], [-.16, .04]],
    [[0, .04], [.15, .21]], [[0, .04], [-.15, .21]]] as const;
  for (const yaw of [0, Math.PI]) {
    add(medallions, 'Bronze escutcheon frame', face(plate(shieldOutline, .055, .027, '#9f774a', 134), yaw, 0, 3.77, 1.145), metal);
    const inner = shieldOutline.map(([x, y]) => [x * .82, y * .87] as const);
    add(medallions, 'Dark shield field', face(plate(inner, .035, .015, '#3f626a', 144), yaw, 0, 3.77, 1.21), metal);
    const color = red ? '#ff8cba' : '#65edf0';
    for (const [a, b] of rows) {
      const from = new THREE.Vector3(a[0], a[1], 0);
      const to = new THREE.Vector3(b[0], b[1], 0);
      add(sigils, 'Luminous inlaid wheat stroke', face(line(from, to, .029, color, 155), yaw, 0, 3.77, 1.259), rune);
    }
    const seed = [[0, -.102], [.061, -.007], [0, .092], [-.061, -.007]] as const;
    add(sigils, 'Inlaid diamond grain', face(plate(seed, .019, .006, color, 166), yaw, 0, 4.08, 1.246), rune);
  }

  for (const mesh of Object.values(meshes)) {
    const id = mesh.userData.componentId;
    if (id === 'foundation') continue;
    if (id === 'plinth-courses' || id === 'stone-scrolls') {
      mesh.geometry.scale(.91, 1, .91);
    } else if (id === 'cradle-prongs') {
      mesh.geometry.translate(0, -.065, 0);
    } else {
      mesh.geometry.scale(.85, 1, .85);
    }
  }
  const crystal = add(orb, 'TotemCrystal', crystalShape(red), gem);
  crystal.position.y = CRYSTAL_CENTER;
  const fx = new THREE.Object3D();
  fx.name = 'TotemCastOrigin';
  fx.position.y = CRYSTAL_CENTER;
  root.add(fx);
  root.animations = crystalClips(crystal.name);

  for (const node of Object.values(nodes)) {
    const bounds = new THREE.Box3().setFromObject(node, true);
    const pivot = bounds.getCenter(new THREE.Vector3());
    pivot.y = bounds.min.y;
    node.position.copy(pivot);
    if (node === orb) {
      // Keep the animation target in model space so both runtimes use the same tracks.
      node.position.set(0, 0, 0);
    } else {
      node.children.forEach(child => child.position.sub(pivot));
    }
  }
  root.updateMatrixWorld(true);

  if (options.mergeForExport) {
    const batches = new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();
    crystal.removeFromParent();
    root.add(crystal);
    for (const mesh of Object.values(meshes)) {
      if (mesh === crystal) continue;
      const batch = batches.get(mesh.material) ?? [];
      batch.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      batches.set(mesh.material, batch);
    }
    frame.removeFromParent();
    for (const [material, batch] of batches) {
      const packed = mergeGeometries(batch);
      batch.forEach(geometry => geometry.dispose());
      if (!packed) throw new Error('Could not batch crystal totem material ' + material.name);
      const mesh = new THREE.Mesh(packed, material);
      mesh.name = material.name.replaceAll(' ', '_');
      root.add(mesh);
    }
    for (const mesh of Object.values(meshes)) if (mesh !== crystal) mesh.geometry.dispose();
  } else {
    Object.defineProperty(root.userData, 'sculptRuntime', {value: {
      nodes, meshes, sockets: {castOrigin: fx},
      colliders: Object.fromEntries(Object.entries(nodes).map(([id, node]) => [id, new THREE.Box3().setFromObject(node, true)])),
      destructionGroups: Object.fromEntries(Object.entries(nodes).map(([id, node]) => [id, [node]])),
    }});
  }
  return root;
}
