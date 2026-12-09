import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface FountainObeliskOptions {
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
      image.data[offset] = grain - moss * 33;
      image.data[offset + 1] = grain - moss * 27;
      image.data[offset + 2] = grain - moss * 37;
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

const CRYSTAL_CENTER = 6.69;

function crystalClips(name: string) {
  const up = new THREE.Vector3(0, 1, 0);
  const idleSpin = new THREE.QuaternionKeyframeTrack(name + '.quaternion', [0, 1.8, 3.6, 5.4, 7.2],
    [0, Math.PI / 2, Math.PI, Math.PI * 1.5, Math.PI * 2].flatMap(angle =>
      new THREE.Quaternion().setFromAxisAngle(up, angle).toArray()));
  const idleBob = new THREE.VectorKeyframeTrack(name + '.position', [0, 1.8, 3.6, 5.4, 7.2],
    [0, CRYSTAL_CENTER, 0, 0, CRYSTAL_CENTER + .10, 0, 0, CRYSTAL_CENTER, 0,
      0, CRYSTAL_CENTER + .045, 0, 0, CRYSTAL_CENTER, 0]);
  const fireScale = new THREE.VectorKeyframeTrack(name + '.scale', [0, .12, .23, .46, .8],
    [1, 1, 1, 1.18, 1.04, 1.18, 1.14, 1.13, 1.14, .96, .98, .96, 1, 1, 1]);
  const fireRecoil = new THREE.VectorKeyframeTrack(name + '.position', [0, .12, .23, .46, .8],
    [0, CRYSTAL_CENTER, 0, 0, CRYSTAL_CENTER + .08, 0, 0, CRYSTAL_CENTER + .16, 0,
      0, CRYSTAL_CENTER + .035, 0, 0, CRYSTAL_CENTER, 0]);
  return [new THREE.AnimationClip('idle', 7.2, [idleSpin, idleBob]),
    new THREE.AnimationClip('fire', .8, [fireScale, fireRecoil])];
}


function shaftRadius(y: number): number {
  return 1.02 - .105 * (y - 1.24);
}

function slatePier(profile: ReadonlyArray<readonly [number, number]>, color: string, seed: number) {
  const corners = [[-.88, 1], [.88, 1], [1, .88], [1, -.88], [.88, -1], [-.88, -1], [-1, -.88], [-1, .88]];
  const position: number[] = [];
  const uv: number[] = [];
  function vertex(corner: number, y: number, radius: number, u: number) {
    const [x, z] = corners[corner % corners.length];
    position.push(x * radius, y, z * radius);
    uv.push(u, y * .79);
  }
  for (let i = 1; i < profile.length; i++) {
    const [bottom, rb] = profile[i - 1];
    const [top, rt] = profile[i];
    for (let j = 0; j < corners.length; j++) {
      if (rb > 0) {
        vertex(j, bottom, rb, 0); vertex(j + 1, bottom, rb, 1); vertex(j + 1, top, rt, 1);
      }
      if (rt > 0) {
        vertex(j, bottom, rb, 0); vertex(j + 1, top, rt, 1); vertex(j, top, rt, 0);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return paint(geometry, color, seed);
}

function moldToFace(geometry: THREE.BufferGeometry, yaw: number, inset: number) {
  const pos = geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    pos.setZ(i, pos.getZ(i) + shaftRadius(pos.getY(i)) + inset);
  }
  geometry.computeVertexNormals();
  return geometry.rotateY(yaw);
}

export function createFountainObeliskModel(options: FountainObeliskOptions = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Struct_fountain_obelisk';
  const frame = new THREE.Group();
  root.add(frame);
  const red = options.variant === 'red';
  const stone = new THREE.MeshStandardMaterial({name: 'Weathered dressed slate', map: ashlarTexture(), vertexColors: true, roughness: .87});
  const metal = new THREE.MeshStandardMaterial({name: 'Iron with copper fittings', vertexColors: true, color: '#b6b7ba', roughness: .62, metalness: .29});
  const rune = new THREE.MeshStandardMaterial({name: 'Enchanted wheat inlay', vertexColors: true, color: red ? '#ff9fb9' : '#20e1ec',
    roughness: .45, emissive: red ? '#d31561' : '#03b1bc', emissiveIntensity: .48});
  const gem = new THREE.MeshStandardMaterial({name: red ? 'Rose fountain crystal' : 'Cyan fountain crystal', color: red ? '#ffc9db' : '#0cdae9',
    vertexColors: true, emissive: red ? '#d6236d' : '#00b8c5', emissiveIntensity: .42, roughness: .58, metalness: .14});
  for (const material of [stone, metal, rune, gem]) material.wireframe = options.wireframe ?? false;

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

  const footing = group('dais-ground');
  const risers = group('dais-risers');
  const pier = group('tapered-pier');
  const blocks = group('pier-blocks');
  const rails = group('corner-ribs');
  const collars = group('compression-collars');
  const relief = group('harvest-panel');
  const escutcheons = group('rune-settings');
  const glyphs = group('wheat-glyphs');
  const capital = group('capital');
  const prism = group('apex-crystal');

  const stepTints = ['#40505e', '#495664', '#455463', '#404b56'];
  for (let i = 0; i < 3; i++) {
    const base = .41 * i;
    const top = base + .44;
    const radius = 2.3 - i * .30;
    const tier = i === 0 ? footing : risers;
    add(tier, 'Solid octagonal step', octagon([[base, 0], [base, radius - .04], [base + .045, radius],
      [top - .046, radius], [top, radius - .052], [top, 0]], stepTints[i], 301 + i), stone);
    for (let j = 0; j < 8; j++) {
      const yaw = Math.PI * j / 4;
      const length = 2 * radius * Math.tan(Math.PI / 8);
      for (let k = 0; k < 3; k++) {
        const x = (k - 1) * length / 3;
        const tile = block(length / 3 - .021, .29, .245, .036, stepTints[(i + j + k) % 4], 420 + i * 11 + j * 23 + k);
        add(tier, 'Cut outer tread and riser', face(tile, yaw, x, base + .274, radius - .124), stone);
      }
    }
  }
  add(pier, 'Solid chamfered tower pier', slatePier([[1.27, 0], [1.27, 1.04], [1.47, 1.01],
    [5.39, .585], [5.46, .526], [5.46, 0]], '#535550', 510), stone);
  add(pier, 'Beveled lower column splay', slatePier([[1.29, 0], [1.29, 1.085], [1.45, 1.085],
    [1.52, 1.025], [1.52, 0]], '#83806b', 525), stone);

  const stones = ['#68655f', '#625e56', '#72685a', '#63584f', '#60615f'];
  for (let side = 0; side < 4; side++) {
    const yaw = side * Math.PI / 2;
    for (let row = 0; row < 10; row++) {
      const base = 1.52 + .380 * row;
      const width = shaftRadius(base + .19) * 1.77;
      const distribution = row % 2 ? [0, .36, .70, 1] : [0, .29, .62, 1];
      for (let j = 0; j < 3; j++) {
        const x0 = (distribution[j] - .5) * width + .009;
        const x1 = (distribution[j + 1] - .5) * width - .009;
        const outline = [[x0 + .008, base], [x1, base + .009], [x1 - .018, base + .359], [x0 + .018, base + .365]] as const;
        const piece = plate(outline, .035, .009, stones[(side + row * 2 + j) % 5], row * 13 + side * 30 + j);
        add(blocks, 'Individual face ashlar', moldToFace(piece, yaw, -.006), stone);
      }
    }

    for (const handedness of [-1, 1]) {
      const rib = [[handedness * .84, 1.36], [handedness * .95, 1.36], [handedness * .51, 5.48],
        [handedness * .45, 5.48]] as const;
      add(rails, 'Long fitted iron corner rib', moldToFace(plate(rib, .036, .012, '#495258', 740 + side), yaw, .033), metal);
    }

    const frameColor = '#756950';
    const arched = [[-.57, 1.59], [.57, 1.59], [.57, 2.39], [.43, 2.56], [.245, 2.65],
      [0, 2.68], [-.245, 2.65], [-.43, 2.56], [-.57, 2.39]] as const;
    const inner = arched.map(([x,y]) => [x*.86, 1.63+(y-1.59)*.88] as const);
    add(relief, 'Beveled arched harvest panel', moldToFace(plate(arched, .049, .015, frameColor, 355 + side), yaw, .034), stone);
    add(relief, 'Inset stone field under carved sheaf', moldToFace(plate(inner, .042, .008, '#5f6259', 375 + side), yaw, .069), stone);
    for (const branch of [-1.5, 0, 1.5]) {
      const toX = branch * .16;
      const toY = 2.48 - Math.abs(branch) * .105;
      const from = new THREE.Vector3(branch * .025, 1.73, .123);
      const to = new THREE.Vector3(toX, toY, .124);
      add(relief, 'Raised stalk of bundled grain', moldToFace(line(from, to, .022, '#9b8c6d', 440 + side), yaw, 0), stone);
      for (let j = 0; j < 2; j++) {
        const distance = .69 + j * .14;
        for (const sign of [-1, 1]) {
          const leaf = [[0, 0], [sign * .040, .048], [sign * .049, .116], [sign * .010, .144], [-sign * .015, .067]] as const;
          const x = from.x + (to.x - from.x) * distance;
          const y = from.y + (to.y - from.y) * distance;
          const geometry = plate(leaf, .017, .005, '#a0906f', 410 + j + side)
            .rotateZ(-branch * .13).translate(x, y, .135);
          add(relief, 'Modelled grain in the carved sheaf', moldToFace(geometry, yaw, 0), stone);
        }
      }
    }

    for (const y of [2.80, 4.13, 5.38]) {
      const radius = shaftRadius(y) + .075;
      for (const place of [-.59, 0, .59]) {
        const boss = paint(new THREE.IcosahedronGeometry(.061, 0).scale(1, 1, .62), '#a9865a', 650 + side);
        add(collars, 'Bronze strap rivet', face(boss, yaw, radius * place, y, radius), metal);
      }
    }

    const diamond = [[0, 5.13], [.215, 4.79], [0, 4.42], [-.215, 4.79]] as const;
    const center = 4.78;
    const inset = diamond.map(([x,y])=>[x * .78, center + (y-center)*.79] as const);
    add(escutcheons, 'Iron-rimmed diamond seal', moldToFace(plate(diamond,.065,.016,'#776b54',119 + side),yaw,.039), metal);
    add(escutcheons, 'Dark recessed diamond face', moldToFace(plate(inset,.040,.009,'#3e5154',134 + side),yaw,.094), metal);
    add(glyphs, 'Luminous center stem', moldToFace(line(new THREE.Vector3(0,4.58,0),
      new THREE.Vector3(0,4.99,0), .015, '#fafafa',455 + side),yaw,.155), rune);
    for (let i = 0; i < 3; i++) {
      for (const sign of [-1, 1]) {
        const leaf = [[0,0],[sign*.055,.026],[sign*.069,.093],[sign*.055,.13],[sign*.016,.084]] as const;
        add(glyphs, 'Orchard wheat sigil grain', moldToFace(plate(leaf,.013,.006,'#eeeeee',622 + i)
          .translate(0,4.63 + .086 * i,.137),yaw,0), rune);
      }
    }
  }
  for (const [y, depth] of [[2.8,.216],[4.13,.209],[5.38,.115]]) {
    const r = shaftRadius(y);
    const bottom = y - depth / 2, top = y + depth / 2;
    add(collars, 'Riveted continuous iron compression band', slatePier([[bottom,0],[bottom,r+.04],
      [bottom+.036,r+.077],[top-.038,r+.062],[top,r+.035],[top,0]], '#414a51', 92 + Math.round(y * 13)), metal);
  }

  add(capital, 'Shallow flaring iron capital', octagon([[5.41,0],[5.41,.52],[5.50,.55],[5.78,.82],
    [5.82,.82],[5.82,0]], '#414b55', 889), metal);
  add(capital, 'Iron rim around the crown', octagon([[5.75,0],[5.75,.83],[5.79,.90],[5.89,.89],[5.91,.85],
    [5.91,0]], '#4a5a62', 931), metal);
  add(capital, 'Turquoise resting plate beneath the airborne jewel',
    octagon([[5.903,0],[5.903,.655],[5.913,.655],[5.913,0]], '#f0ffff', 935), rune);
  for (let i = 0; i < 8; i++) {
    const knob = paint(new THREE.IcosahedronGeometry(.051,0).scale(1,1,.72), '#ad8659', 950 + i);
    add(capital, 'Riveted iron crown face', face(knob, i * Math.PI / 4, 0, 5.84, .89), metal);
  }

  for (const mesh of Object.values(meshes)) {
    const part = mesh.userData.componentId;
    if (part === 'dais-ground' || part === 'dais-risers') {
      mesh.geometry.scale(1, .835, 1);
      continue;
    }
    const positions = mesh.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      const y = positions.getY(i);
      const taper = .83 - .11 * THREE.MathUtils.clamp((y - 2) / 3.6, 0, 1);
      const height = y - THREE.MathUtils.lerp(.21, .15, THREE.MathUtils.clamp((y - 1.2) / 4.7, 0, 1));
      positions.setXYZ(i, positions.getX(i) * taper, height, positions.getZ(i) * taper);
    }
    mesh.geometry.computeVertexNormals();
  }
  const crystal = add(prism, 'ObeliskCrystal', crystalShape(red).scale(1.025, .91 / .7, 1.025), gem);
  crystal.position.y = CRYSTAL_CENTER;
  const fx = new THREE.Object3D();
  fx.name = 'FountainCastOrigin';
  fx.position.y = CRYSTAL_CENTER;
  root.add(fx);
  root.animations = crystalClips(crystal.name);

  for (const node of Object.values(nodes)) {
    if (node === prism) continue;
    const bounds = new THREE.Box3().setFromObject(node, true);
    const pivot = bounds.getCenter(new THREE.Vector3());
    pivot.y = bounds.min.y;
    node.position.copy(pivot);
    node.children.forEach(child => child.position.sub(pivot));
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
      if (!packed) throw new Error('Could not batch fountain obelisk material ' + material.name);
      const mesh = new THREE.Mesh(packed, material);
      mesh.name = material.name.replaceAll(' ', '_');
      root.add(mesh);
    }
    for (const mesh of Object.values(meshes)) if (mesh !== crystal) mesh.geometry.dispose();
  } else {
    Object.defineProperty(root.userData, 'sculptRuntime', {value: {
      nodes, meshes, sockets: {castOrigin: fx},
      colliders: Object.fromEntries(Object.entries(nodes).map(([id,node]) => [id,new THREE.Box3().setFromObject(node,true)])),
      destructionGroups: Object.fromEntries(Object.entries(nodes).map(([id,node]) => [id,[node]])),
    }});
  }
  return root;
}
