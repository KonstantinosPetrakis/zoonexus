import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface MillstoneOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

function seeded(seed: number): number {
  const value = Math.sin(seed * 723.928) * 14234.728;
  return value - Math.floor(value);
}

function tint(geometry: THREE.BufferGeometry, color: string, seed: number, variation = .16) {
  const buffer = geometry.index ? geometry.toNonIndexed() : geometry;
  if (buffer !== geometry) geometry.dispose();
  const positions = buffer.getAttribute('position');
  const rgb = new Float32Array(positions.count * 3);
  const pigment = new THREE.Color(color);
  for (let i = 0; i < positions.count; i++) {
    const brightness = 1 - variation * .5 + seeded(seed + Math.floor(i / 3) * 29) * variation;
    rgb.set([pigment.r * brightness, pigment.g * brightness, pigment.b * brightness], i * 3);
  }
  buffer.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  buffer.clearGroups();
  return buffer;
}

function bake(
  name: string,
  style: (x: number, y: number, unit: number) => number,
) {
  const canvas = document.createElement('canvas');
  const resolution = 128;
  canvas.width = canvas.height = resolution;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not paint procedural map');
  const image = ctx.createImageData(resolution, resolution);
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      const tone = style(x, y, seeded(x * 224 + y * 769));
      const i = (y * resolution + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = tone;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = name;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

type XYZ = [number, number, number];
const vec = (xyz: XYZ) => new THREE.Vector3(...xyz);
const TAU = Math.PI * 2;


type Ring = { size: number; depth: number; square?: boolean; relief?: number; twist?: number };
const MILL_RINGS: Ring[] = [
  {size:.184,depth:.239,square:true},
  {size:.374,depth:.242,relief:.049,twist:.026},
  {size:.751,depth:.239,relief:.061,twist:.071},
  {size:.845,depth:.204,relief:.036,twist:.088},
  {size:.891,depth:.125,twist:.088},
  {size:.893,depth:-.126,twist:.071},
  {size:.839,depth:-.227,twist:.043},
  {size:.184,depth:-.238,square:true},
  {size:.162,depth:-.188,square:true},
  {size:.162,depth:.181,square:true},
];

const grindAngles = Array.from({ length: 6 }, (_, i) => .201 + TAU*i/6);
function turn(angle: number) {
  return (angle + TAU) % TAU;
}
const angles = [
  ...grindAngles.flatMap((a) => [-.074,-.032,.032,.074,.25,.48,.73].map((d) => turn(a+d))),
  Math.PI/4, Math.PI*3/4, Math.PI*5/4, Math.PI*7/4,
].sort((a,b) => a-b);

function groove(angle: number) {
  const distance = Math.min(...grindAngles.map((value) => Math.min(
    Math.abs(angle-value),Math.abs(angle-value+TAU),Math.abs(angle-value-TAU))));
  return 1 - THREE.MathUtils.smoothstep(distance,.030,.074);
}

function wheelPatch(start: number, end: number, channels: boolean | null = null) {
  const xyz: number[] = [];
  const uv: number[] = [];
  function point(row: number, side: number) {
    const slot = side%angles.length;
    const a = angles[slot];
    const ring = MILL_RINGS[row%MILL_RINGS.length];
    const rotation = a + (ring.twist ?? 0);
    const x = Math.cos(rotation), y = Math.sin(rotation);
    const radius = ring.square ? ring.size / Math.max(Math.abs(x),Math.abs(y)) :
      ring.size * (.982 + .039 * seeded(slot*19 + (row===4||row===5?64:row*7)));
    const bevel = ring.square ? 0 : (seeded(slot*21+row*.71)-.5)*.017;
    return [x*radius,y*radius,ring.depth+bevel-groove(a)*(ring.relief??0)] as XYZ;
  }
  function put(row: number, side: number) {
    const v = point(row,side);
    xyz.push(...v);
    uv.push(.5+v[0]*.54+v[2]*.39,.49+v[1]*.54-v[2]*.30);
  }
  for(let row=start; row<end; row++) {
    for(let i=0;i<angles.length;i++) {
      const inset = groove(angles[i]) > .12 || groove(angles[(i+1)%angles.length]) > .12;
      if(channels !== null && inset !== channels) continue;
      put(row,i);put(row+1,i);put(row+1,i+1);
      put(row,i);put(row+1,i+1);put(row,i+1);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  return g;
}

function rockFoot(center: XYZ, size: XYZ, turn: number) {
  const g = new THREE.IcosahedronGeometry(1,0).rotateY(turn).scale(...size).translate(...center);
  const xyz=g.getAttribute('position');
  for (let i=0;i<xyz.count;i++) xyz.setY(i,Math.max(0,xyz.getY(i)));
  g.computeVertexNormals();
  return g;
}

export function createMillstoneModel(options: MillstoneOptions = {}) {
  const flat = options.variant === 'flat_half_buried';
  const root = new THREE.Group();
  root.name = 'Prop_millstone';
  const frame = new THREE.Group();
  root.add(frame);
  const nodes: Record<string, THREE.Group> = {};
  const meshes: Record<string, THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>> = {};
  function add(id: string, name: string, geometry: THREE.BufferGeometry,
    material: THREE.MeshStandardMaterial, color: string, seed: number, variation?: number) {
    let part = nodes[id];
    if (!part) {
      part = new THREE.Group();
      part.name = id;
      part.userData.componentId = id;
      nodes[id] = part;
      frame.add(part);
    }
    const mesh = new THREE.Mesh(tint(geometry, color, seed, variation), material);
    mesh.name = name;
    mesh.userData.componentId = id;
    mesh.castShadow = options.castShadow ?? false;
    mesh.receiveShadow = options.receiveShadow ?? false;
    meshes[id + '-' + part.children.length] = mesh;
    part.add(mesh);
  }
  function finish(name: string, map?: THREE.Texture, extra: THREE.MeshStandardMaterialParameters = {}) {
    return new THREE.MeshStandardMaterial({ name, vertexColors: true, map, roughness: .94,
      wireframe: options.wireframe ?? false, ...extra });
  }

  const stoneMap = bake('Stone grit and weathered grain', (x,y,n) => 175+21*Math.sin(x*.29+y*.18)*Math.cos(y*.29-x*.22)
    +16*Math.sin(x*.11+y*.08)*Math.sin(y*.20+x*.167)+38*n
    +27*Math.sin(x*.93+y*.61)*Math.cos(y*1.31-x*.60));
  const stone = finish('Mottled carved granite and moss',stoneMap);
  const y = flat ? .236 : .876;
  const z = flat ? 0 : .005;
  const tilt = flat ? -Math.PI/2 : -.164;
  function piece(part: string,label: string,g: THREE.BufferGeometry,color: string,seed: number,contrast: number) {
    return add(part,label,g.rotateX(tilt).translate(0,y,z),stone,color,seed,contrast);
  }
  piece('cut-front-grinding-face','Front ground granite sectors',wheelPatch(0,3,false),'#7a7067',38,.33);
  piece('radial-grinding-grooves','Cut grinding channel sidewalls and floors',wheelPatch(0,3,true),'#6d6258',34,.32);
  piece('front-rim-bevel','Chiseled front bevel band',wheelPatch(3,4),'#82776b',78,.41);
  piece('thick-wheel-rim','Thick irregular outer rim',wheelPatch(4,6),'#6b6258',82,.43);
  piece('granite-back-face','Coarse stone back face',wheelPatch(6,7),'#72695d',91,.32);
  piece('square-axle-bevels','Rear square mouth bevel',wheelPatch(7,8),'#62594d',44,.3);
  piece('square-axle-walls','Square bore sidewalls',wheelPatch(8,9),'#5b5349',51,.29);
  piece('square-axle-bevels','Front square mouth bevel',wheelPatch(9,10),'#7d7061',55,.38);
  const seat: [XYZ,XYZ][] = flat ? [
    [[.797,.054,.206],[.134,.090,.26]],[[.701,.04,.433],[.122,.100,.202]],
    [[-.655,.028,-.510],[.161,.067,.139]],[[.466,.03,-.690],[.148,.08,.155]],
  ] : [
    [[.491,.079,-.129],[.267,.225,.209]],[[.663,.047,-.114],[.169,.112,.124]],
    [[-.315,.017,.112],[.12,.063,.146]],[[.561,.024,-.32],[.131,.069,.121]],
  ];
  seat.forEach(([center,extent],i) => add(i<2?'mossy-stone-seat':'scattered-rim-fragments',
    (i<2?'Banked mossy wedge ':'Loose rock fragment ')+(i+1),rockFoot(center,extent,1+i*.6),stone,
    i<2?'#676549':'#665e50',81+i,.45));
  const bounds = new THREE.Box3().setFromObject(frame, true);
  const scale = vec(flat ? [1.9,.34,1.8] : [1.9,1.8,.8]).divide(bounds.getSize(new THREE.Vector3()));
  const center = bounds.getCenter(new THREE.Vector3());
  for (const mesh of Object.values(meshes)) {
    mesh.geometry.translate(-center.x, -bounds.min.y, -center.z).scale(scale.x, scale.y, scale.z);
  }
  for (const part of Object.values(nodes)) {
    const box = new THREE.Box3().setFromObject(part, true);
    const pivot = box.getCenter(new THREE.Vector3());
    pivot.y = box.min.y;
    part.position.copy(pivot);
    part.children.forEach((child) => child.position.sub(pivot));
  }
  const mount = new THREE.Object3D();
  mount.name = 'MillstoneGroundPivot';
  root.add(mount);
  root.updateMatrixWorld(true);
  if (options.mergeForExport) {
    for (const material of new Set(Object.values(meshes).map((mesh) => mesh.material))) {
      const pieces = Object.values(meshes).filter((mesh) => mesh.material === material)
        .map((mesh) => mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const packed = mergeGeometries(pieces);
      pieces.forEach((piece) => piece.dispose());
      if (!packed) throw new Error('Could not batch the millstone');
      const batch = new THREE.Mesh(packed, material);
      batch.name = material.name.replaceAll(' ', '_');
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

