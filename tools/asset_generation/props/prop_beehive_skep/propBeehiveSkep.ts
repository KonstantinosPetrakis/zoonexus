import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface BeehiveSkepOptions {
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


const SIDES=20;
const ANGLES=Array.from({length:SIDES},(_,i)=>i*TAU/SIDES)
  .filter((_,i)=>i!==9&&i!==11).concat([.151,TAU-.151]).sort((a,b)=>a-b);
const TABLE_Y=.549;
const COILS=[
  [.549,.437],[.590,.456],[.633,.440],[.678,.453],[.721,.434],[.763,.445],
  [.803,.421],[.842,.429],[.884,.398],[.925,.405],[.966,.366],[1.006,.372],
  [1.045,.326],[1.080,.327],[1.117,.267],[1.157,.270],[1.196,.191],
  [1.233,.193],[1.264,.093],[1.282,0],
];
const vecAngle = (angle: number) => (angle+Math.PI)%TAU-Math.PI;
function arch(angle: number) {
  const x = Math.abs(vecAngle(angle));
  return x >= .324 ? 0 : .131 * Math.sqrt(1 - (x/.324)**2);
}
function rimPoint(row: number, side: number) {
  const a = ANGLES[(side+SIDES)%SIDES];
  const [level, radius] = COILS[row];
  const lift = arch(a) * Math.max(0,1-(level-TABLE_Y)/.245);
  const width = radius * (1+.015*Math.cos(6*a+row*.19));
  return vec([Math.sin(a)*width,level+lift,Math.cos(a)*width]);
}

function hiveSegment(start: number, end: number, lining = false) {
  const xyz: number[] = [], uv: number[] = [];
  const normals: number[] = [];
  function put(row: number, side: number) {
    xyz.push(...rimPoint(row,side).toArray());
    uv.push(side/SIDES*13.0, row*.52);
    if(row===COILS.length-1) {
      normals.push(0,1,0);
    } else {
      const around=rimPoint(row,side+1).sub(rimPoint(row,side-1));
      const up=rimPoint(Math.min(COILS.length-1,row+1),side).sub(rimPoint(Math.max(0,row-1),side));
      normals.push(...around.cross(up).normalize().toArray());
    }
  }
  for (let i=0;i<SIDES;i++) {
    if(lining) {
      xyz.push(0,TABLE_Y+.013,0);
      uv.push(.5,.5);
      normals.push(0,-1,0);
      put(0,i+1);put(0,i);
      continue;
    }
    for(let j=start;j<end;j++) {
      put(j,i);put(j,i+1);put(j+1,i+1);
      if(COILS[j+1][1]!==0) {
        put(j,i);put(j+1,i+1);put(j+1,i);
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  if(!lining) {
    const normal=g.getAttribute('normal');
    const faceted=new THREE.Vector3(), rounded=new THREE.Vector3();
    for(let i=0;i<normal.count;i++) {
      rounded.fromArray(normals,i*3);
      faceted.fromBufferAttribute(normal,i).lerp(rounded,.66).normalize();
      normal.setXYZ(i,faceted.x,faceted.y,faceted.z);
    }
  }
  return g;
}
function curvedRing(points: XYZ[], closed: boolean, radius: number, segments: number, sides: number) {
  const path=new THREE.CatmullRomCurve3(points.map(vec),closed);
  const tube=new THREE.TubeGeometry(path,segments,radius,sides,closed);
  if(closed) return tube;
  const surface=tube.toNonIndexed();
  tube.dispose();
  const attributes=['position','normal','uv'] as const;
  const arrays=Object.fromEntries(attributes.map((key)=>[key,Array.from(surface.getAttribute(key).array)])) as Record<(typeof attributes)[number],number[]>;
  const frames=path.computeFrenetFrames(segments,false);
  for(const end of [0,1]) {
    const row=end*segments;
    const center=path.getPointAt(end);
    const tangent=frames.tangents[row].clone().multiplyScalar(end===0?-1:1);
    for(let j=0;j<sides;j++) {
      const indexedPoint=(i:number)=>{
        const angle=TAU*(i%sides)/sides;
        return center.clone().addScaledVector(frames.normals[row],-radius*Math.cos(angle))
          .addScaledVector(frames.binormals[row],radius*Math.sin(angle));
      };
      const a=indexedPoint(j),b=indexedPoint(j+1);
      const fan=end===0?[center,a,b]:[center,b,a];
      for(const p of fan) {
        arrays.position.push(...p.toArray());
        arrays.normal.push(...tangent.toArray());
        arrays.uv.push(.5,.5);
      }
    }
  }
  for(const key of attributes) surface.setAttribute(key,new THREE.Float32BufferAttribute(arrays[key],key==='uv'?2:3));
  return surface;
}
function leg(signX: number, signZ: number) {
  const size=new THREE.BoxGeometry(.13,.495,.128);
  const p=size.getAttribute('position');
  for(let i=0;i<p.count;i++) {
    const y=p.getY(i)+.2475;
    const a=y/.495;
    p.setXYZ(i,p.getX(i)*(1-.06*a)+signX*(.484-.081*a),y,
      p.getZ(i)*(1-.08*a)+signZ*(.466-.066*a));
  }
  size.computeVertexNormals();
  return size;
}
export function createBeehiveSkepModel(options: BeehiveSkepOptions = {}) {
  const root = new THREE.Group();
  root.name = 'Prop_beehive_skep';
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

  const willow = finish('Oak stool and pegged joins',bake('Fine weathered oak grain',
    (x,y,n)=>193+27*Math.sin(x*.35+y*.04+Math.sin(y*.14))+16*Math.cos(x*.83+y*.043)+27*n));
  const straw = finish('Braided golden straw',bake('Braided straw fibers',
    (x,y,n)=>196+21*Math.cos(x*.28+y*.263+Math.cos(y*.30))+17*Math.sin(x*.66+y*1.02)+24*n
      -50*Math.max(0,Math.cos(y*TAU/128))**8));
  for(const x of [-1,1]) for(const z of [-1,1]) {
    add('splayed-legs','Shaped splayed leg '+x+' '+z,leg(x,z),willow,'#865629',13+x+z,.21);
    add('peg-heads','Raised oak pin',new THREE.BoxGeometry(.045,.046,.026).rotateY(z<0?Math.PI:0)
      .translate(x*.404,.413,z*.467),willow,'#9c6233',21+x+z,.15);
  }
  for(let i=0;i<6;i++) {
    const x=(i-2.5)*.165;
    add('slatted-platform','Individual stand slat '+i,new THREE.BoxGeometry(.159,.056,1.034)
      .translate(x,.521,0),willow,i%2?'#a7743e':'#a46b37',31+i,.28);
  }
  add('front-rear-aprons','Wide front upper apron',new THREE.BoxGeometry(.919,.102,.084)
    .translate(0,.452,.421),willow,'#8a552b',53,.32);
  add('front-rear-aprons','Wide back upper apron',new THREE.BoxGeometry(.919,.103,.084)
    .translate(0,.455,-.422),willow,'#8e5a32',54,.32);
  for(const x of [-1,1]) {
    add('side-braces','Side stretcher and brace',new THREE.BoxGeometry(.083,.074,.889)
      .translate(x*.439,.328,0),willow,'#8e5d35',60+x,.29);
  }
  add('lower-coils','Lower straw coils',hiveSegment(0,6),straw,'#b98232',21,.27);
  add('middle-coils','Middle straw coils',hiveSegment(6,13),straw,'#c59139',41,.24);
  add('upper-coils','Rounded top straw coils',hiveSegment(13,19),straw,'#c48e38',63,.21);
  const archPath: XYZ[]=[];
  for(let i=0;i<=8;i++) {
    const a=-.319+i*.638/8;
    archPath.push([.442*Math.sin(a),TABLE_Y+arch(a),.439*Math.cos(a)+.006]);
  }
  add('arched-bee-entry','Banded arched opening lip',curvedRing(archPath,false,.020,8,5),straw,'#bd8431',49,.22);
  add('entry-lining','Sloped inner entry shadow lining',hiveSegment(0,0,true),straw,'#493015',22,.22);
  const hang: XYZ[]=[];
  for(let i=0;i<10;i++) {
    const a=TAU*i/10;
    hang.push([.053*Math.cos(a),1.346+.074*Math.sin(a),.011*Math.cos(a)]);
  }
  add('straw-pull-loop','Braided closed pull loop',curvedRing(hang,true,.019,10,5),straw,'#bf8930',55,.25);
  add('straw-pull-loop','Knot collar at the handle foot',new THREE.CylinderGeometry(.057,.061,.038,8)
    .translate(0,1.287,0),straw,'#b17b2c',31,.22);
  const bounds = new THREE.Box3().setFromObject(frame, true);
  const scale = vec([1.1,1.5,1.1]).divide(bounds.getSize(new THREE.Vector3()));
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
  mount.name = 'BeehiveSkepGroundPivot';
  root.add(mount);
  root.updateMatrixWorld(true);
  if (options.mergeForExport) {
    for (const material of new Set(Object.values(meshes).map((mesh) => mesh.material))) {
      const pieces = Object.values(meshes).filter((mesh) => mesh.material === material)
        .map((mesh) => mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const packed = mergeGeometries(pieces);
      pieces.forEach((piece) => piece.dispose());
      if (!packed) throw new Error('Could not batch the beehive skep');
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

