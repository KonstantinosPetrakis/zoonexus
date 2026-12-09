import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface BirdhousePostOptions {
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
const UP = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;

function rod(from: XYZ, to: XYZ, start: number, end: number, sides = 6) {
  const a = vec(from), b = vec(to);
  const axis = b.clone().sub(a);
  return new THREE.CylinderGeometry(end, start, axis.length(), sides)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, axis.normalize()))
    .translate(...a.lerp(b, .5).toArray());
}

const FLOOR=1.708;
const EAVE=2.207;
const RIDGE=2.529;
const HOLE_Y=2.120;
const HOLE_R=.103;
const FRONT_DEPTH=.301;
const SUBDIVISIONS=18;

function gablePanel(hole: boolean, rear: boolean) {
  const shape=new THREE.Shape();
  shape.moveTo(-.298,FLOOR);shape.lineTo(.298,FLOOR);shape.lineTo(.298,EAVE);
  shape.lineTo(0,RIDGE);shape.lineTo(-.298,EAVE);shape.closePath();
  if(hole) {
    const circle=new THREE.Path();
    for(let i=0;i<SUBDIVISIONS;i++) {
      const angle=-TAU*i/SUBDIVISIONS;
      const x=HOLE_R*Math.cos(angle),y=HOLE_Y+HOLE_R*Math.sin(angle);
      if(i===0) circle.moveTo(x,y);
      else circle.lineTo(x,y);
    }
    circle.closePath();
    shape.holes.push(circle);
  }
  return new THREE.ExtrudeGeometry(shape,{depth:.047,steps:1,bevelEnabled:false})
    .translate(0,0,rear?-.301:.254);
}

function squarePost() {
  const shape=new THREE.Shape();
  const corners=[[-.078,-.066],[-.067,-.079],[.066,-.079],[.079,-.067],[.079,.067],
    [.067,.079],[-.067,.079],[-.079,.067]];
  corners.forEach(([x,y],i)=>i===0?shape.moveTo(x,y):shape.lineTo(x,y));shape.closePath();
  return new THREE.ExtrudeGeometry(shape,{depth:1.763,steps:1,bevelEnabled:false})
    .rotateX(-Math.PI/2).translate(-.026,0,-.005);
}

function ring() {
  const profile=[[.102,0],[.119,0],[.123,.009],[.120,.023],[.106,.026],[.102,.017],[.102,0]];
  return new THREE.LatheGeometry(profile.map(([radius,z])=>new THREE.Vector2(radius,z)),SUBDIVISIONS)
    .rotateX(Math.PI/2).translate(0,HOLE_Y,FRONT_DEPTH-.003);
}

function slopeBoard(side: number, offset: number, width: number, z: number, length: number, depth: number, lift=0) {
  const a=.71;
  return new THREE.BoxGeometry(width,depth,length).rotateZ(-side*a)
    .translate(side*offset*Math.cos(a),2.556-offset*Math.sin(a)+lift,z);
}

export function createBirdhousePostModel(options: BirdhousePostOptions = {}) {
  const root = new THREE.Group();
  root.name = 'Prop_birdhouse_post';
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

  const trimColor=options.variant==='red_trim'?'#8e3c30':'#566489';
  const cedar=finish('Cedar, cream and painted trim',bake('Long cedar grain and knots',(x,y,n)=>{
    const knots=Math.sin(x*.23+y*.058+Math.sin(y*.096)*2.2);
    return 211+20*knots+10*Math.sin(x*.92+2*knots)+19*n;
  }));
  const pine='#a56b3c';
  const cream='#c39e65';
  add('chamfered-single-post','Squared chamfered cedar post',squarePost(),cedar,'#8d5d38',16,.20);
  add('mounting-floor','Raised painted sill board',new THREE.BoxGeometry(.682,.050,.692)
    .translate(0,1.692,0),cedar,trimColor,32,.17);
  add('mounting-floor','Dark cabin floor',new THREE.BoxGeometry(.542,.020,.563)
    .translate(0,1.724,0),cedar,'#513826',22,.26);
  add('gable-entry-face','Front gable with a cut through circle',gablePanel(true,false),cedar,pine,36,.19);
  add('rear-and-side-walls','Rear cabin gable',gablePanel(false,true),cedar,'#835230',25,.23);
  for(const x of [-1,1]) {
    add('rear-and-side-walls','Solid cedar side wall',new THREE.BoxGeometry(.047,.495,.541)
      .translate(x*.275,FLOOR+.2475,0),cedar,'#925d35',29+x,.26);
    add('rear-and-side-walls','Shadowed interior board',new THREE.BoxGeometry(.01,.445,.521)
      .translate(x*.249,1.946,0),cedar,'#48311e',33+x,.13);
    for(const z of [-1,1]) {
      add('cream-wall-battens','Cream upright corner',new THREE.BoxGeometry(.036,.488,.03)
        .translate(x*.277,1.956,z*.307),cedar,cream,27+z+x,.15);
    }
    add('cream-wall-battens','Narrow central cream batten',new THREE.BoxGeometry(.027,.627,.020)
      .translate(x*.131,2.025,.309),cedar,cream,39+x,.15);
    add('entry-wall-seams','Dark vertical cedar board seam',new THREE.BoxGeometry(.005,.450,.008)
      .translate(x*.210,1.95,.3),cedar,'#78451f',58+x,.15);
  }
  add('entry-wall-seams','Vertical seam beneath the peg',new THREE.BoxGeometry(.004,.242,.006)
    .translate(0,1.826,.302),cedar,'#7e4e29',35,.12);
  add('rear-and-side-walls','Shadowed inside back panel',gablePanel(false,true).translate(0,0,.048),cedar,'#463022',58,.20);
  add('round-entrance-and-perch','Shallow turned entry surround',ring(),cedar,'#9c7045',52,.17);
  add('round-entrance-and-perch','Cedar landing peg',rod([0,1.934,.293],[0,1.949,.439],.025,.023,10),cedar,'#a97442',57,.18);

  const tileTones=['#755138','#6b4c35','#795b42','#6a4d37','#846147'];
  for(const side of [-1,1]) {
    add('gable-roof-base','Solid peaked roof board',slopeBoard(side,.273,.547,0,.831,.037),cedar,'#583c2b',22+side,.17);
    for(const z of [-1,1]) {
      add('colored-eave-fascia','Painted gable edge',slopeBoard(side,.278,.566,z*.416,.037,.064,.008),cedar,trimColor,21+z+side,.14);
      add('cream-gable-fascia','Cream bargeboard beneath blue',slopeBoard(side,.267,.548,z*.427,.024,.032,-.028),cedar,cream,15+z+side,.17);
    }
    for(let row=0;row<3;row++) {
      for(let i=0;i<6;i++) {
        const key=row*7+i+side+2;
        const z=(i-2.5)*.130+.008*(row%2);
        const depth=.017+.01*seeded(key+21);
        add('overlapping-roof-shingles','Split shingle '+side+' '+row+' '+i,
          slopeBoard(side,.092+row*.163,.184,z,.125,depth,.035+(.016*(2-row))),
          cedar,tileTones[key%tileTones.length],key,.28);
      }
    }
  }
  add('painted-ridge-cap','Painted wooden ridge cap',new THREE.BoxGeometry(.122,.058,.883)
    .translate(0,2.613,0),cedar,trimColor,32,.16);
  for (const [id, mesh] of Object.entries(meshes)) {
    if (!id.startsWith('chamfered-single-post')) {
      mesh.geometry.translate(0,-2.642,0).scale(1,.944,1).translate(0,2.642,0);
    }
  }
  const bounds = new THREE.Box3().setFromObject(frame, true);
  const scale = vec([.9,2.6,.9]).divide(bounds.getSize(new THREE.Vector3()));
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
  mount.name = 'BirdhouseGroundPivot';
  root.add(mount);
  root.updateMatrixWorld(true);
  if (options.mergeForExport) {
    for (const material of new Set(Object.values(meshes).map((mesh) => mesh.material))) {
      const pieces = Object.values(meshes).filter((mesh) => mesh.material === material)
        .map((mesh) => mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const packed = mergeGeometries(pieces);
      pieces.forEach((piece) => piece.dispose());
      if (!packed) throw new Error('Could not batch the birdhouse post');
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

