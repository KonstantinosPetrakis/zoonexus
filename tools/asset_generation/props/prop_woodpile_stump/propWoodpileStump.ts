import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface WoodpileStumpOptions {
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

function woodAtlas() {
  const canvas=document.createElement('canvas');canvas.width=canvas.height=192;
  const ctx=canvas.getContext('2d');
  if(!ctx) throw new Error('Could not paint the firewood atlas');
  const pixels=ctx.createImageData(192,192);
  for(let y=0;y<192;y++) for(let x=0;x<192;x++) {
    const u=x%96;
    const r=Math.hypot((u-52)*.99,(y-101)*.46);
    const n=seeded(x*13+y*21);
    const rings=Math.sin(r*1.17+Math.cos(y*.052)*.43);
    const split=Math.max(0,Math.cos(Math.atan2(y-98,(u-52)*2.0)*9))**24;
    const bark=Math.sin(u*.45+Math.sin(y*.081)*.84)+.59*Math.cos(u*.89+y*.058);
    const v=x<96?205+17*rings+22*n-31*split:190+33*bark+24*n;
    const i=(y*192+x)*4;
    pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=v;pixels.data[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;tex.name='Oak rings and furrowed bark';
  return tex;
}

function barkUV(g: THREE.BufferGeometry) {
  const uv=g.getAttribute('uv');
  for(let i=0;i<uv.count;i++) uv.setX(i,.527+.442*uv.getX(i));
  return g;
}

function timber(from: XYZ,to: XYZ,width: number,depth=width) {
  const a=vec(from),b=vec(to);
  const direction=b.clone().sub(a);
  return barkUV(new THREE.BoxGeometry(width,direction.length(),depth)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP,direction.normalize()))
    .translate(...a.lerp(b,.5).toArray()));
}

type Face = {points: [XYZ,XYZ,XYZ]; uv: number[]};
function geometry(faces: Face[]) {
  const positions=faces.flatMap((f)=>f.points.flat());
  const uv=faces.flatMap((f)=>f.uv);
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  return g;
}

const shapes = [
  [[-.46,-.35],[.38,-.44],[.53,-.13],[.27,.25],[-.14,.53],[-.47,.13]],
  [[-.48,-.34],[.38,-.37],[.52,.14],[.27,.34],[-.22,.42],[-.50,.08]],
  [[-.34,-.43],[.47,-.29],[.46,.11],[.14,.49],[-.18,.38],[-.50,-.06]],
];

function splitFirewood(center:XYZ,width:number,height:number,length:number,twist:number,seed:number) {
  const edge=shapes[seed%3];
  const sections=[[-.50,.87],[-.457,1.0],[.445,1.0],[.50,.88]];
  const wood:Face[]=[],ends:Face[]=[];
  function point(row:number,i:number):XYZ {
    const [x,y]=edge[i%edge.length];
    const [z,r]=sections[row];
    return [center[0]+r*(x*width*Math.cos(twist)-y*height*Math.sin(twist)),
      center[1]+r*(y*height*Math.cos(twist)+x*width*Math.sin(twist)),
      center[2]+length*z+.027*(y+.16)*Math.sin(seed*3.1)];
  }
  for(let i=0;i<edge.length;i++) {
    for(let row=0;row<3;row++) {
      const u=.56+.38*i/edge.length, un=.56+.38*(i+1)/edge.length;
      const y=row/3, yn=(row+1)/3;
      wood.push({points:[point(row,i),point(row,i+1),point(row+1,i+1)],uv:[u,y,un,y,un,yn]},
        {points:[point(row,i),point(row+1,i+1),point(row+1,i)],uv:[u,y,un,yn,u,yn]});
    }
    if(i>0&&i<edge.length-1) {
      function cap(row:number,order:number[]) {
        ends.push({points:order.map((j)=>point(row,j)) as [XYZ,XYZ,XYZ],
          uv:order.flatMap((j)=>[.26+.37*edge[j][0],.53+.71*edge[j][1]])});
      }
      cap(0,[0,i+1,i]);cap(3,[0,i,i+1]);
    }
  }
  return [geometry(wood),geometry(ends)] as const;
}

function stump() {
  const sides=16;
  const center=[.743,0,.088];
  const levels=[[0,.424],[.072,.447],[.237,.410],[.455,.401],[.490,.370]];
  function point(row:number,j:number): XYZ {
    const a=TAU*(j%sides)/sides;
    const [y,r]=levels[row],bump=.925+.149*seeded(j%sides*31);
    return [center[0]+r*Math.cos(a)*bump,y+(row===0?0:.013*Math.sin(4*a)),
      center[2]+r*Math.sin(a)*bump];
  }
  const wood:Face[]=[],cut:Face[]=[];
  for(let i=0;i<sides;i++) {
    for(let row=0;row<levels.length-1;row++) {
      const u=.55+.40*i/sides,un=.55+.40*(i+1)/sides;
      const v=row/(levels.length-1),vn=(row+1)/(levels.length-1);
      wood.push({points:[point(row,i),point(row+1,i),point(row+1,i+1)],uv:[u,v,u,vn,un,vn]},
        {points:[point(row,i),point(row+1,i+1),point(row,i+1)],uv:[u,v,un,vn,un,v]});
    }
    const p=point(4,i),q=point(4,i+1);
    cut.push({points:[[center[0],.490,center[2]],q,p],uv:[
      .259,.507,.259+(q[0]-center[0])*.54,.507+(q[2]-center[2])*1.1,
      .259+(p[0]-center[0])*.54,.507+(p[2]-center[2])*1.1]});
    wood.push({points:[[center[0],0,center[2]],point(0,i),point(0,i+1)],uv:[.71,.50,.76,.57,.66,.58]});
  }
  return [geometry(wood),geometry(cut)] as const;
}

function choppingHead() {
  const head=new THREE.Shape();
  head.moveTo(-.10,-.115);head.lineTo(.079,-.121);head.lineTo(.075,-.054);
  head.lineTo(.045,.018);head.lineTo(.057,.101);head.lineTo(-.055,.108);head.lineTo(-.084,.017);head.closePath();
  return new THREE.ExtrudeGeometry(head,{depth:.068,steps:1,bevelEnabled:true,bevelSize:.009,bevelThickness:.007,bevelSegments:1})
    .rotateZ(.235).translate(.731,.584,.115);
}

export function createWoodpileStumpModel(options: WoodpileStumpOptions = {}) {
  const root = new THREE.Group();
  root.name = 'Prop_woodpile_stump';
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

  const oak=finish('Oak bark, hewn faces and round end grain',woodAtlas());
  const iron=finish('Dull old iron',undefined,{roughness:.78,metalness:.22});
  const rackColor='#7b593b';
  for(const x of [-1.18,.307]) {
    add('rack-bottom-runners','Wide oak runner timber',timber([x,.043,-.652],[x,.043,.668],.108,.120),oak,rackColor,12,.23);
    for(const z of [-.48,.49]) {
      const side=x<-.5?1:-1;
      add('slanted-rack-uprights','Leaning firewood rack stanchion',timber([x,.091,z],[x+side*.111,1.153,.046+z*.069],.122,.128),oak,rackColor,18+side,.34);
    }
  }
  for(const z of [-.593,.598]) {
    add('rack-end-rails','Low rack rail and retaining board',timber([-1.233,.145,z],[.355,.145,z],.114,.097),oak,'#815c3c',25,.25);
  }
  for(const x of [-1.12,.264]) add('rack-iron-pegs','Iron pin at rail shoulder',
    new THREE.IcosahedronGeometry(.030).scale(1,1,.52).translate(x,.149,.651),iron,'#514d47',24,.17);

  const logPlan: [number,number,number,number,number][]=[
    [-.947,.231,.432,.288,-.31],[-.477,.245,.484,.302,.24],[-.006,.228,.474,.275,-.20],
    [-.93,.458,.428,.263,.27],[-.482,.454,.430,.254,-.34],[-.035,.451,.432,.281,.17],
    [-.963,.675,.328,.259,-.53],[-.615,.681,.368,.254,.29],[-.251,.685,.347,.270,-.56],[.047,.688,.307,.260,.11],
    [-.881,.920,.407,.273,.37],[-.437,.903,.461,.280,-.21],[-.017,.915,.372,.266,.35],
  ];
  logPlan.forEach(([x,y,w,h,turn],i)=>{
    const [bark,ends]=splitFirewood([x,y,.04+seeded(i*.961)*.079],w,h,.937+.13*seeded(i*1.22),turn,i+31);
    add(i<6?'lower-firewood':'upper-firewood','Split firewood shell '+(i+1),bark,oak,['#644a35','#563e2b','#725239'][i%3],51+i,.35);
    add('exposed-split-log-ends','Exposed hewn end '+(i+1),ends,oak,['#ba8248','#c58e4c','#b8824e','#a87543'][i%4],65+i,.26);
  });
  const [bark,cut]=stump();
  add('stump-bark','Cylindrical split bark and flared butt',bark,oak,'#674b36',91,.49);
  add('stump-cut-top','Flat ringed chopping surface',cut,oak,'#bd884c',92,.14);
  add('stump-bark','Ground-level split off stump chip',barkUV(new THREE.IcosahedronGeometry(1)
    .scale(.076,.043,.109).rotateZ(-.32).translate(.729,.036,.494)),oak,'#ad7740',82,.34);
  add('embedded-hatchet','Old iron hatchet head seated in stump',choppingHead(),iron,'#59504b',67,.45);
  add('hatchet-haft','Bent timber handle lower grip',barkUV(rod([.732,.657,.148],[.936,.805,.139],.041,.038,7)),oak,'#a67442',77,.25);
  add('hatchet-haft','Bent timber handle upper grip',barkUV(rod([.909,.786,.141],[1.134,1.052,.121],.039,.032,7)),oak,'#a27142',78,.27);
  const bounds = new THREE.Box3().setFromObject(frame, true);
  const scale = vec([2.2,1.2,1.5]).divide(bounds.getSize(new THREE.Vector3()));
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
  mount.name = 'FirewoodRackGroundPivot';
  root.add(mount);
  root.updateMatrixWorld(true);
  if (options.mergeForExport) {
    for (const material of new Set(Object.values(meshes).map((mesh) => mesh.material))) {
      const pieces = Object.values(meshes).filter((mesh) => mesh.material === material)
        .map((mesh) => mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const packed = mergeGeometries(pieces);
      pieces.forEach((piece) => piece.dispose());
      if (!packed) throw new Error('Could not batch the woodpile and stump');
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

