import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface CrowPerchCampOptions {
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

type Joint = [number,number,number,number];
function taperedSweep(knots: Joint[], sections: number, sides: number, fluting: number, seed: number) {
  const curve=new THREE.CatmullRomCurve3(knots.map(([x,y,z])=>vec([x,y,z])));
  const frames=curve.computeFrenetFrames(sections,false);
  const rings=Array.from({length:sections+1},(_,j)=>{
    const u=j/sections;
    const t=curve.getUtoTmapping(u,0)*(knots.length-1);
    const i=Math.min(knots.length-2,Math.floor(t));
    const r=THREE.MathUtils.lerp(knots[i][3],knots[i+1][3],t-i);
    const center=curve.getPointAt(u);
    return Array.from({length:sides},(_,slot)=>{
      const a=TAU*slot/sides;
      const w=r*(1+fluting*Math.sin(3*a+u*3.4+seed));
      return center.clone().addScaledVector(frames.normals[j],w*Math.cos(a))
        .addScaledVector(frames.binormals[j],w*Math.sin(a));
    });
  });
  const xyz:number[]=[],uv:number[]=[];
  function put(row:number,s:number,cap=false) {
    const point=cap?curve.getPointAt(row/sections):rings[row][s%sides];
    xyz.push(...point.toArray());uv.push(s/sides,row/sections);
  }
  for(let s=0;s<sides;s++) {
    for(let j=0;j<sections;j++) {
      put(j,s);put(j,s+1);put(j+1,s+1);
      put(j,s);put(j+1,s+1);put(j+1,s);
    }
    put(0,s,true);put(0,s+1);put(0,s);
    put(sections,s,true);put(sections,s);put(sections,s+1);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  return g;
}

function squaredPerchTimber(from:XYZ,to:XYZ,width:number,depth:number,bow=0) {
  const a=vec(from),b=vec(to);
  const axis=b.clone().sub(a);
  const length=axis.length();
  const hx=width/2,hz=depth/2,bevel=Math.min(hx,hz)*.27;
  const corners=[[-hx+bevel,-hz],[hx-bevel,-hz],[hx,-hz+bevel],[hx,hz-bevel],
    [hx-bevel,hz],[-hx+bevel,hz],[-hx,hz-bevel],[-hx,-hz+bevel]];
  const shape=new THREE.Shape();
  corners.forEach(([x,y],i)=>i===0?shape.moveTo(x,y):shape.lineTo(x,y));shape.closePath();
  const g=new THREE.ExtrudeGeometry(shape,{depth:length,steps:length>1?5:1,bevelEnabled:true,
    bevelThickness:.008,bevelSize:.007,bevelSegments:1});
  const xyz=g.getAttribute('position');
  for(let i=0;i<xyz.count;i++){
    const t=xyz.getZ(i)/length;
    const x=xyz.getX(i)*(1-.142*t)+Math.sin(t*Math.PI)*bow;
    xyz.setXYZ(i,x,xyz.getY(i)*(1-.097*t),xyz.getZ(i));
  }
  g.rotateX(-Math.PI/2);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP,axis.normalize())).translate(...a.toArray());
  g.computeVertexNormals();
  return g;
}

const SACK_SIDES=26;
const SACK_RINGS=[
  [.027,0],[.027,.217],[.068,.316],[.163,.348],[.311,.360],[.465,.325],
  [.574,.281],[.662,.280],[.707,.314],[.758,.313],[.777,.286],[.752,.264],
  [.692,.242],[.604,.221],[.551,.160],[.54,0],
];

function sackSection(start:number, stop:number) {
  const xyz:number[]=[], uv:number[]=[];
  function put(row:number,slot:number) {
    const [y,r]=SACK_RINGS[row];
    const a=TAU*(slot%SACK_SIDES)/SACK_SIDES;
    const fold=1+.074*Math.cos(a*5.0+y*2.8)+.035*Math.sin(a*9-y*.34);
    const gathered=r>0?Math.sin(a*4+y*2)*(.019+.018*Number(y>.59))+.014*Math.sin(a*7+y*3):0;
    xyz.push(Math.sin(a)*r*fold-.044*y,(row<2?y:y+gathered),Math.cos(a)*r*fold*.93 + .043*y);
    uv.push(slot/SACK_SIDES*2.1,y*.92);
  }
  for(let j=start;j<stop;j++){
    for(let i=0;i<SACK_SIDES;i++){
      if(SACK_RINGS[j][1]){
        put(j,i);put(j,i+1);put(j+1,i+1);
      }
      if(SACK_RINGS[j+1][1]){
        put(j,i);put(j+1,i+1);put(j+1,i);
      }
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  return g;
}

function maize(seed:number,length:number) {
  const g=new THREE.IcosahedronGeometry(1,0).scale(length,length*.69,length*.83).rotateY(seed*2.83);
  const xyz=g.getAttribute('position');
  for(let i=0;i<xyz.count;i++) {
    const bump=1+.11*xyz.getX(i)/length;
    xyz.setY(i,xyz.getY(i)*bump);
  }
  g.computeVertexNormals();
  return g;
}

function flightFeather(scale:number) {
  const y=.013;
  const points:XYZ[]=[[0,0,0]];
  for(let i=0;i<13;i++) {
    const t=(i+1)/14;
    const width=.098*Math.sin(t*Math.PI)**.72*(i%3===2?.73:1.0);
    points.push([t*.55,y+.037*Math.sin(2.4*t),-width*.69-.024*t]);
  }
  points.push([.568,.062,-.025]);
  for(let i=12;i>=0;i--) {
    const t=(i+1)/14;
    const width=.119*Math.sin(t*Math.PI)**.73*(i%2?.79:1);
    points.push([t*.55,y+.047*Math.sin(2.34*t),width-.031*t]);
  }
  const up:XYZ=[.271,.066,-.001],low:XYZ=[.271,.028,-.001];
  const xyz:number[]=[], uv:number[]=[];
  function put(p:XYZ) {
    xyz.push(...p);uv.push(p[0]*1.74,.48+p[2]*4.21);
  }
  for(let i=0;i<points.length;i++) {
    const next=points[(i+1)%points.length];
    put(up);put(next);put(points[i]);
    put(low);put(points[i]);put(next);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  return g.scale(scale,scale,scale);
}

export function createCrowPerchCampModel(options: CrowPerchCampOptions = {}) {
  const root = new THREE.Group();
  root.name = 'Camp_crow_perch';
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

  const oak=finish('Warm cracked timber and wood pegs',bake('Long orchard timber grain',(x,y,n)=>
    192+24*Math.sin(x*.49+1.2*Math.sin(y*.093))+13*Math.cos(x*.94-y*.021)+30*n));
  const burlap=finish('Dusty woven sack and hemp repair',bake('Burlap weave',(x,y,n)=>
    186+34*Math.sin(1.61*x)*Math.sin(1.7*y)+16*Math.cos(x*.33+y*.31)+27*n));
  const scatter=finish('Gold kernels and charcoal feather vanes',bake('Kernel speckle and feather ridges',(x,y,n)=>
    208+12*Math.cos(x*.27+y*.59)+21*Math.sin(y*.42-x*.36)+18*n),{roughness:.79});
  let index=0;
  function beam(id:string,label:string,from:XYZ,to:XYZ,w:number,d:number,bow=0) {
    add(id,label,squaredPerchTimber(from,to,w,d,bow),oak,
      ['#7e5231','#8d5b37','#6d472e','#855534'][index%4],48+index++,.30);
  }
  beam('high-left-perch-post','Tall warped left support',[-.781,.076,-.035],[-.854,2.176,-.094],.265,.221,.064);
  beam('low-right-perch-post','Short inward leaning support',[.677,.082,-.041],[.864,1.739,-.119],.230,.215,-.035);
  for(const x of [-.783,.688]) {
    beam('footings-and-base-shoes','Long ground runner timber',[x,.076,-.672],[x,.071,.569],.170,.220);
    beam('footings-and-base-shoes','Broad cross foot at front',[x-.261,.082,.365],[x+.248,.081,.365],.126,.216);
    beam('short-kick-braces','Front short timber kick brace',[x-.161,.116,.421],[x+.032,.406,.093],.112,.140);
    beam('short-kick-braces','Rear short timber kick brace',[x+.069,.114,-.562],[x-.021,.45,-.148],.105,.125);
  }
  beam('long-diagonal-brace','Main lower diagonal brace',[-.727,.344,-.072],[.723,1.121,-.067],.102,.119,.025);
  const topRail:Joint[]=[
    [-1.221,1.950,-.075,.026],[-1.110,1.885,-.037,.055],[-.902,1.868,-.022,.070],
    [-.629,1.857,-.026,.079],[-.390,1.730,-.047,.077],[-.125,1.738,-.028,.083],
    [.225,1.604,-.028,.066],[.522,1.548,-.043,.063],[.816,1.553,-.055,.070],
    [1.072,1.471,-.053,.053],[1.303,1.505,-.023,.047],[1.439,1.572,-.006,.025],
  ];
  add('crooked-top-rail','Long crooked natural upper rail',taperedSweep(topRail,25,10,.13,8),oak,'#8d613c',68,.29);
  add('crooked-top-rail','Left narrow fork on rail',taperedSweep([
    [-1.102,1.883,-.036,.039],[-1.180,1.962,-.040,.031],[-1.259,1.998,-.022,.023],[-1.337,1.995,-.022,.013],
  ],6,7,.12,16),oak,'#8a603d',69,.27);
  add('crooked-top-rail','Short outer twig on rail',taperedSweep([
    [1.124,1.486,-.05,.030],[1.211,1.566,-.036,.024],[1.270,1.591,-.024,.013],
  ],5,7,.12,14),oak,'#8e6339',70,.27);
  add('crooked-lower-crossbar','Thin wavy lower branch brace',taperedSweep([
    [-.739,1.139,-.018,.056],[-.469,1.127,-.021,.056],[-.178,1.171,-.029,.046],
    [.189,1.145,-.034,.044],[.478,1.153,-.003,.051],[.757,1.109,-.008,.049],
  ],15,8,.12,39),oak,'#815536',71,.32);
  const studs:XYZ[]=[[-.796,1.865,.082],[-.730,1.137,.096],[-.727,.373,.099],[.836,1.553,.049],
    [.768,1.111,.072],[-.864,.083,.487],[-.670,.083,.487],[.606,.103,.485],[.779,.100,.481]];
  studs.forEach((p,i)=>add('joinery-pins','Rounded capped wood peg',new THREE.CylinderGeometry(.041,.037,.049,8)
    .rotateX(Math.PI/2).translate(...p),oak,'#986c45',59+i,.31));
  for(const [x,y,z] of [[-.757,1.429,.108],[.790,1.311,.026],[-.089,1.752,.026]]) {
    add('joinery-pins','Raised weathered wood knot',new THREE.IcosahedronGeometry(1)
      .scale(.037,.055,.011).translate(x,y,z),oak,'#604124',13+x,.38);
  }

  const body=sackSection(0,7), collar=sackSection(7,11), lining=sackSection(11,15);
  const bend=new THREE.Matrix4().makeRotationX(.302).multiply(new THREE.Matrix4().makeRotationZ(.259))
    .multiply(new THREE.Matrix4().makeScale(1.043,1.25,1.018));
  body.applyMatrix4(bend);
  body.computeBoundingBox();
  const sackPosition=vec([1.078,-body.boundingBox!.min.y,.399]);
  function bag(geometry:THREE.BufferGeometry) {
    return geometry.applyMatrix4(bend).translate(...sackPosition.toArray());
  }
  body.translate(...sackPosition.toArray());
  add('tilted-burlap-shell','Bulging burlap exterior with gathered folds',body,burlap,'#aa895f',38,.34);
  add('rolled-sack-collar','Rolled cloth sack mouth cuff',bag(collar),burlap,'#b19470',43,.31);
  add('inner-sack-lining','Closed shaded cloth interior walls',bag(lining),burlap,'#674d33',55,.31);
  for(let i=0;i<11;i++) {
    const y=.169+i*.040;
    const x=.126+.010*Math.sin(i*.97);
    const z=.286+.042*Math.sin(i*.50+.23);
    add('hand-stitched-sack-seam','Raised stitch bridging the burlap seam',bag(rod([x-.019,y-.012,z],[x+.017,y+.012,z-.008],.007,.006,4)),
      burlap,'#c3a277',62+i,.19);
  }
  const cornColors=['#ca8c20','#d49a2b','#cd932c','#bf8120','#dca437'];
  for(let i=0;i<48;i++) {
    const a=i*2.399963229728653;
    const r=.213*Math.sqrt((i+.6)/48);
    const kernel=maize(i,.033+.013*seeded(i+17)).rotateZ(.51*i);
    add('corn-in-sack','Visible gold corn in sack opening',bag(kernel.translate(Math.cos(a)*r-.027,
      .699+.049*seeded(i*.29) - r*.21,Math.sin(a)*r+.038)),scatter,cornColors[i%5],48+i,.31);
  }
  for(let i=0;i<25;i++) {
    const edge=i<18;
    const x=edge?.755+.547*seeded(i*13.27):-.399+.989*seeded(i*17.31);
    const z=edge?.696+.397*seeded(i*21.51):.415+.417*seeded(i*21);
    const k=.025+.012*seeded(i*9.1);
    add('scattered-corn-kernels','Individual corn kernel on the ground',maize(i,k)
      .rotateX(seeded(i*1.2)).translate(x,.036,z),scatter,cornColors[i%5],52+i,.29);
  }
  const feathers:[XYZ,number,number][]=[
    [[-.420,.022,.823],.79,-.65],[[.851,.018,1.086],.81,.59],
  ];
  feathers.forEach(([p,scale,angle],i)=>{
    add('dark-outer-flight-feathers','Serrated charcoal crow feather vane',flightFeather(scale).rotateX(.32).rotateY(angle).translate(...p),
      scatter,i===0?'#303442':'#303943',33+i,.21);
    add('feather-ridge-and-quills','Dark brown-blue feather ridge and quill',taperedSweep([
      [-.057*scale,.011,0,.004],[.067*scale,.029,0,.006],[.229*scale,.058,0,.005],
      [.403*scale,.055,-.010,.004],[.543*scale,.061,-.021,.0016],
    ],10,4,.02,42+i).rotateX(.32).rotateY(angle).translate(...p),scatter,'#4d4850',59+i,.24);
  });
  const bounds = new THREE.Box3().setFromObject(frame, true);
  const scale = vec([2.5,2.2,1.8]).divide(bounds.getSize(new THREE.Vector3()));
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
  mount.name = 'CrowCampGroundPivot';
  root.add(mount);
  root.updateMatrixWorld(true);
  if (options.mergeForExport) {
    for (const material of new Set(Object.values(meshes).map((mesh) => mesh.material))) {
      const pieces = Object.values(meshes).filter((mesh) => mesh.material === material)
        .map((mesh) => mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const packed = mergeGeometries(pieces);
      pieces.forEach((piece) => piece.dispose());
      if (!packed) throw new Error('Could not batch the crow perch');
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

