import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface ScarecrowCampOptions {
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

function squaredTimber(from: XYZ,to: XYZ,width: number,depth: number,seed: number) {
  const length=vec(to).distanceTo(vec(from));
  const half=width/2,back=depth/2,corner=Math.min(width,depth)*.13;
  const profile=[
    [-half+corner,-back],[half-corner,-back],[half,-back+corner],[half,back-corner],
    [half-corner,back],[-half+corner,back],[-half,back-corner],[-half,-back+corner],
  ];
  const outline=new THREE.Shape();
  profile.forEach(([x,y],i)=>i===0?outline.moveTo(x,y):outline.lineTo(x,y));
  outline.closePath();
  const g=new THREE.ExtrudeGeometry(outline,{depth:length,steps:1,bevelEnabled:true,
    bevelThickness:.009,bevelSize:.008,bevelSegments:1});
  const p=g.getAttribute('position');
  for(let i=0;i<p.count;i++) {
    const v=p.getZ(i)/length;
    p.setX(i,p.getX(i)*(1+v*.07)+Math.sin(v*2.31+seed)*.009);
  }
  g.rotateX(-Math.PI/2);
  const a=vec(from),b=vec(to);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP,b.sub(a).normalize())).translate(...a.toArray());
  g.computeVertexNormals();
  return g;
}

function forkIron() {
  const s=new THREE.Shape();
  s.moveTo(-.035,-.045);s.lineTo(-.045,.044);
  s.quadraticCurveTo(-.049,.087,-.117,.100);
  s.quadraticCurveTo(-.257,.134,-.228,.318);
  s.quadraticCurveTo(-.205,.500,-.156,.620);
  s.quadraticCurveTo(-.169,.514,-.175,.376);
  s.quadraticCurveTo(-.184,.220,-.133,.176);
  s.quadraticCurveTo(0,.127,.132,.177);
  s.quadraticCurveTo(.188,.223,.181,.383);
  s.quadraticCurveTo(.177,.506,.169,.623);
  s.quadraticCurveTo(.223,.479,.234,.330);
  s.quadraticCurveTo(.262,.155,.127,.102);
  s.quadraticCurveTo(.043,.079,.041,.040);
  s.lineTo(.041,-.046);s.closePath();
  return new THREE.ExtrudeGeometry(s,{depth:.045,curveSegments:2,steps:1,bevelEnabled:true,
    bevelThickness:.010,bevelSize:.009,bevelSegments:1}).translate(0,0,-.0225);
}

export function createScarecrowCampModel(options: ScarecrowCampOptions = {}) {
  const root = new THREE.Group();
  root.name = 'Camp_scarecrow_post';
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

  const wood=finish('Checked and chipped camp timber',bake('Mottled timber and splitting grain',(x,y,n)=>
    187+28*Math.sin(x*.53+.8*Math.sin(y*.06)+.5*Math.sin(x*.08))+14*Math.cos(y*.154+x*.41)+25*n));
  const straw=finish('Braided harvest straw fibers',bake('Braided straw and rope',(x,y,n)=>
    188+23*Math.sin(x*.48+y*.27)+14*Math.sin(x*.99+y*.63)+25*n));
  const metal=finish('Pitted rust and iron',bake('Rust pits and dark iron scale',(x,y,n)=>
    172+31*Math.sin(x*.31+y*.20)*Math.cos(x*.39-y*.48)+39*n),{metalness:.22,roughness:.85});
  const oak=['#835c3d','#805337','#94643e','#765139'];
  let plank=0;
  function beam(id:string,label:string,from:XYZ,to:XYZ,w:number,d:number) {
    add(id,label,squaredTimber(from,to,w,d,plank),wood,oak[plank%oak.length],15+plank++,.34);
  }
  function bolt(id:string,x:number,y:number,z:number,r:number) {
    add(id,'Hammered rust pin',new THREE.IcosahedronGeometry(r).scale(1,1,.48).translate(x,y,z),metal,'#583c2e',22+y,.29);
  }
  const tc:[number,number,number]=[-.590,1.688,.260];
  beam('target-upright','Tall target timber post',[-.644,.04,.204],[-.548,2.259,.062],.205,.235);
  beam('target-upright','Square timber cap',[-.692,2.197,.056],[-.418,2.219,.072],.074,.228);
  beam('post-foot-braces','Left diagonal buttress',[-1.016,.080,.566],[-.671,.645,.300],.111,.142);
  beam('post-foot-braces','Front right knee brace',[-.367,.088,.555],[-.537,.613,.285],.111,.151);
  beam('post-foot-braces','Rear kick brace',[-.597,.068,-.575],[-.579,.765,.166],.115,.131);
  for(const [x,z] of [[-1.013,.563],[-.366,.550],[-.601,-.53]]) {
    beam('post-foot-braces','Square base shoe',[x,.058,z-.10],[x,.058,z+.105],.101,.157);
  }
  add('target-center-disc','Solid end-cut target face and back',new THREE.CylinderGeometry(.412,.412,.172,36)
    .rotateX(Math.PI/2).translate(...tc),wood,'#6c4532',59,.32);
  const bands:[[number,number],string][]=[
    [[0,.086],'#a15442'],[[.086,.156],'#694835'],[[.156,.248],'#a05542'],
    [[.248,.322],'#76533a'],[[.322,.411],'#945944'],
  ];
  for(const [[inner,outer],tone] of bands) add('painted-target-rings','Painted concentric target stripe',
    (inner===0?new THREE.CircleGeometry(outer,36):new THREE.RingGeometry(inner,outer,36)).translate(tc[0],tc[1],tc[2]+.0885),wood,tone,62+outer,.27);
  const binding=new THREE.TorusGeometry(.419,.098,9,30).scale(1,1,1.10).translate(tc[0],tc[1],tc[2]+.019);
  add('straw-rim','Thick plaited outer straw target ring',binding,straw,'#b18043',48,.25);
  const ropeAngles=[.29,1.49,2.69,3.80,5.0];
  for(const a of ropeAngles) for(const sign of [-1,1]) {
    const g=new THREE.TorusGeometry(.108,.015,5,9).rotateX(Math.PI/2)
      .translate(.421,sign*.024,.019).rotateZ(a).translate(...tc);
    add('target-lashing','Five pairs of straw rope lashings',g,straw,'#8f6135',40+sign+a,.25);
  }
  for(let i=0;i<24;i++) {
    const a=i*TAU/24+.068;
    const c=Math.cos(a),s=Math.sin(a);
    add('straw-rim','Loose straw whisker around the rim',
      rod([tc[0]+c*.474,tc[1]+s*.474,tc[2]],[tc[0]+c*(.527+.039*seeded(i)),tc[1]+s*.529,tc[2]+.019],.007,.0018,3),
      straw,'#ad7940',35+i,.26);
  }

  const left=.012,right=1.132;
  const leanZ=(y:number)=>.525-.52*y;
  for(const x of [left,right]) {
    beam('tilted-rack-uprights','Front slanted rack stile',[x-.055,.042,leanZ(.042)],[x+.168,1.388,leanZ(1.388)],.147,.141);
    beam('rear-rack-braces','Rear A-frame rack prop',[x+.012,.042,-.650],[x+.157,1.30,leanZ(1.30)-.023],.111,.119);
    add('rack-bottom-ledge','Grounded rack toe shoe',new THREE.BoxGeometry(.158,.094,.223)
      .translate(x,.047,.530),wood,'#73503a',23+x,.24);
  }
  for(const y of [.436,.815,1.248]) {
    const x=.164*y-.055;
    beam('spaced-rack-crossbars','Wide horizontal rack slat',[left+x-.053,y,leanZ(y)+.010],[right+x+.047,y-.042,leanZ(y)+.010],.122,.115);
    for(const side of [left,right]) bolt('rack-fasteners',side+x,y,leanZ(y)+.078,.023);
  }
  beam('rack-bottom-ledge','Stout rack bottom ledge',[-.052,.172,.487],[1.227,.177,.475],.134,.240);
  beam('rack-bottom-ledge','Rack bottom toe rail',[-.051,.112,.638],[1.234,.111,.638],.102,.092);
  beam('rear-rack-braces','Cross-link from target to tool rack',[-.584,.758,.139],[.190,.645,.119],.084,.106);

  const forks:[XYZ,XYZ][]=[
    [[.246,.202,.535],[.499,1.574,-.019]],
    [[.741,.195,.528],[1.020,1.302,.096]],
  ];
  forks.forEach(([a,b],i)=>{
    const axis=vec(b).sub(vec(a)).normalize();
    const orientation=new THREE.Quaternion().setFromUnitVectors(UP,axis);
    const head=forkIron().scale(i===0?1:.89,i===0?1:.88,1).applyQuaternion(orientation).translate(...b);
    add('paired-fork-handles','Tapered upright farm tool handle',rod(a,b,.043,.035,9),wood,'#8f603a',20+i,.23);
    add('dual-tine-heads','Matched pair of separated rusted tines '+(i+1),head,metal,'#67422e',22+i,.37);
    add('fork-collars','Rusted ferrule at the haft',new THREE.CylinderGeometry(.057,.049,.144,10)
      .applyQuaternion(orientation).translate(...vec(b).addScaledVector(axis,-.083).toArray()),metal,'#75503b',23+i,.34);
  });

  const bundles:[XYZ,number,number][]=[
    [[-.997,.210,.542],.391,-.19],[[1.252,.190,.562],.329,.19],[[-1.030,.104,.429],.311,1.23],
  ];
  bundles.forEach(([center,height,tilt],idx)=>{
    const pivot=vec(center);
    function put(geometry:THREE.BufferGeometry) {
      return geometry.rotateZ(tilt).translate(...pivot.toArray());
    }
    for(let i=0;i<16;i++) {
      const a=TAU*i/16, x=Math.cos(a),z=Math.sin(a);
      const r=.078+.071*seeded(i*2+idx);
      const start:XYZ=[x*r*.98,-height*.53,z*r*.98];
      const middle:XYZ=[x*.053,-.007,z*.053];
      const end:XYZ=[x*r,height*.52+.070*seeded(i+idx),z*r];
      add('small-straw-bundles','Frayed straw bundle strand',put(rod(start,middle,.012,.017,3)),
        straw,'#a77838',50+idx+i,.29);
      add('small-straw-bundles','Flared top straw bundle strand',put(rod(middle,end,.017,.0035,3)),
        straw,'#bd904f',65+idx+i,.30);
    }
    for(const y of [-.009,.014]) {
      const knot=new THREE.TorusGeometry(.066,.014,5,11).rotateX(Math.PI/2).translate(0,y,0);
      add('straw-bundle-ties','Thick knotted ties on bound straw',put(knot),straw,'#8e6139',48+idx,.25);
    }
  });
  for(let i=0;i<10;i++){
    const x=(i<6?-1.08:1.12)+(seeded(i*49)-.5)*.43;
    const z=.56+(seeded(i*24)-.5)*.47;
    add('ground-straw-slips','Small ground straw slip',rod([x,.018,z],[x+.058,.022,z+.08*(seeded(i+7)-.5)],.006,.0015,3),
      straw,'#ae7b3a',32+i,.26);
  }
  for(const [id,mesh] of Object.entries(meshes)) {
    if(/^(target-|post-foot|painted-target|straw-rim)/.test(id)) {
      mesh.geometry.translate(.104,0,0);
    }
  }
  const bounds = new THREE.Box3().setFromObject(frame, true);
  const scale = vec([2.4,2.3,1.6]).divide(bounds.getSize(new THREE.Vector3()));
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
  mount.name = 'ScarecrowCampGroundPivot';
  root.add(mount);
  root.updateMatrixWorld(true);
  if (options.mergeForExport) {
    for (const material of new Set(Object.values(meshes).map((mesh) => mesh.material))) {
      const pieces = Object.values(meshes).filter((mesh) => mesh.material === material)
        .map((mesh) => mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const packed = mergeGeometries(pieces);
      pieces.forEach((piece) => piece.dispose());
      if (!packed) throw new Error('Could not batch the scarecrow camp');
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

