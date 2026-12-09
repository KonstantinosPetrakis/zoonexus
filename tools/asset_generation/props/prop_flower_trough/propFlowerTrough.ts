import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface FlowerTroughOptions {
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

type XY = [number,number];
function lens(outline: XY[], thickness: number, center: XY) {
  const points=outline.map(([x,y])=>new THREE.Vector2(x,y));
  if(THREE.ShapeUtils.isClockWise(points)) points.reverse();
  const xyz:number[]=[],uv:number[]=[];
  const bounds=new THREE.Box2().setFromPoints(points);
  const size=bounds.getSize(new THREE.Vector2());
  function put(p:XY,z:number) {
    xyz.push(...p,z);
    uv.push((p[0]-bounds.min.x)/size.x,(p[1]-bounds.min.y)/size.y);
  }
  for(let i=0;i<points.length;i++){
    const p=points[i].toArray(),q=points[(i+1)%points.length].toArray();
    put(center,thickness);put(p,0);put(q,0);
    put(center,-thickness*.41);put(q,0);put(p,0);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  const normals=g.getAttribute('normal');
  const facet=new THREE.Vector3(), broad=new THREE.Vector3();
  for(let i=0;i<normals.count;i++) {
    facet.fromBufferAttribute(normals,i);
    broad.set(0,0,Math.sign(facet.z));
    facet.lerp(broad,.37).normalize();
    normals.setXYZ(i,facet.x,facet.y,facet.z);
  }
  return g;
}

function boxWall(axis:'x'|'z',side:number,low:number,high:number) {
  const long=axis==='z';
  const g=new THREE.BoxGeometry(long?2.30:.066,high-low,long?.061:.831);
  const p=g.getAttribute('position');
  for(let i=0;i<p.count;i++) {
    const y=p.getY(i)+(low+high)/2;
    const alpha=y/.54;
    if(long) p.setXYZ(i,p.getX(i)*(.885+.115*alpha),y,p.getZ(i)+side*(.343+.100*alpha));
    else p.setXYZ(i,p.getX(i)+side*(.996+.146*alpha),y,p.getZ(i)*(.842+.158*alpha));
  }
  g.computeVertexNormals();
  return g;
}

function foliage(origin:XYZ,direction:number,size:number) {
  return lens([[0,0],[.52,-.51],[1.03,0],[.51,.51]],.146,[.5,0])
    .scale(size,size, size).rotateY(-.69).rotateX(-.94).rotateY(direction).translate(...origin);
}
function ivyLeaf(axis:XYZ,size:number,turn:number) {
  return lens([[0,.31],[-.54,.08],[-.58,-.18],[-.24,-.17],[0,-.73],[.24,-.19],[.57,-.19],[.53,.07]],.095,[0,-.12])
    .scale(size,size,size).rotateZ(turn).rotateX(-.14).translate(...axis);
}
function petal(center:XYZ,angle:number,aim:THREE.Quaternion,radius:number,slim:boolean) {
  const width=slim?.265:.45;
  return lens([[.055,0],[.60,-width],[.92,-width*.61],[1.018,width*.34],[.57,width]],.117,[.58,0])
    .scale(radius,radius,radius).rotateZ(angle).applyQuaternion(aim).translate(...center);
}

export function createFlowerTroughModel(options: FlowerTroughOptions = {}) {
  const root = new THREE.Group();
  root.name = 'Prop_flower_trough';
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

  const sunflower=options.variant==='sunflower_gold';
  const crimson=options.variant==='red_blossom';
  const petalMain=sunflower?'#cc8c17':crimson?'#a04153':'#3d62ac';
  const petalLight=sunflower?'#dda327':crimson?'#b34e65':'#5a80c3';
  const timber=finish('Warm knotty boards and dark soil',bake('Planter cedar grain',(x,y,n)=>
    190+21*Math.sin(y*.40+2*Math.sin(x*.074+y*.084))+15*Math.cos(y*.86+1.7*Math.sin(x*.063))+22*n));
  const living=finish('Folded ivy and orchard blooms',bake('Leaf veins and soft petal grain',(x,y,n)=>{
    const vein=Math.max(0,1-Math.abs(y-64)*.17);
    return 212+19*vein+16*Math.sin(x*.37+y*.32)*Math.sin(y*.38-x*.21)+20*n;
  }));
  const earthColor='#3a2518';
  for(const side of [-1,1]) {
    add('long-side-boards','Sloped long face lower plank',boxWall('z',side,.076,.281),timber,'#8d542e',26+side,.29);
    add('long-side-boards','Sloped long face upper plank',boxWall('z',side,.285,.495),timber,'#a46738',27+side,.31);
    add('end-grain-panels','End panel lower plank',boxWall('x',side,.076,.281),timber,'#784629',42+side,.26);
    add('end-grain-panels','End panel upper plank',boxWall('x',side,.285,.495),timber,'#90572e',43+side,.25);
    add('reinforced-rim','Thick long rim rail',new THREE.BoxGeometry(2.385,.070,.091)
      .translate(0,.519,side*.440),timber,'#b17640',25+side,.22);
    add('reinforced-rim','Thick end rim rail',new THREE.BoxGeometry(.088,.068,.888)
      .translate(side*1.137,.519,0),timber,'#a76a3a',28+side,.24);
    add('standing-feet-and-cleats','Low oak foot runner',new THREE.BoxGeometry(.162,.082,.826)
      .translate(side*.853,.041,0),timber,'#7b4c2f',43+side,.24);
    add('standing-feet-and-cleats','Long low outside cleat',new THREE.BoxGeometry(2.22,.049,.063)
      .translate(0,.151,side*.408),timber,'#a26a3a',43+side,.24);
    for(const z of [-1,1]) {
      add('corner-posts-and-nails','Angled corner stave',new THREE.BoxGeometry(.092,.471,.084).rotateZ(-side*.228)
        .translate(side*1.084,.297,z*.423),timber,'#895331',45+z+side,.25);
    }
  }
  add('planter-soil','Solid dark soil sunk below the lip',new THREE.BoxGeometry(2.158,.141,.798)
    .translate(0,.375,0),timber,earthColor,63,.31);
  const stations:XYZ[]=[
    [-.93,.685,.305],[-.67,.836,-.143],[-.32,.719,.277],[.01,.779,-.143],
    [.365,.723,.252],[.653,.821,-.185],[.940,.702,.245],
  ];
  const greens=['#48661e','#3c581a','#5e7f2c','#466925','#314c13'];
  stations.forEach(([x,y,z],i)=>{
    add('foliage-underplanting','Faceted basal ivy foliage',new THREE.OctahedronGeometry(1)
      .rotateY(.62).scale(.251,.118,.243).translate(x,.561,z*.60),living,greens[(i+2)%5],21+i,.26);
    for(let j=0;j<3;j++) {
      add('pointed-upper-leaves','Folded pointed top leaf',foliage([x,.633,z*.65],TAU*j/3+i*.76,.246+.048*seeded(i*29+j)),
        living,greens[(i+j)%5],32+i*j,.21);
    }
    if(sunflower&&(i===1||i===5)) return;
    const position:XYZ=[x,y,z];
    const aspiration=vec([(i%3-1)*.23,.60+(i%2)*.16,.76]).normalize();
    const aim=new THREE.Quaternion().setFromUnitVectors(vec([0,0,1]),aspiration);
    add('flower-stems','Short planting stem',rod([x,.426,z*.73],position,.014,.010,3),living,'#5d792d',22+i,.16);
    const radius=(sunflower?.147:.131)+.019*seeded(i*19);
    const num=sunflower?7:5;
    for(let k=0;k<num;k++) {
      add('layered-flower-petals','Rounded blossom petal',petal(position,k*TAU/num+i*.67,aim,radius,sunflower),living,
        k%2===0?petalMain:petalLight,44+i+k,.18);
    }
    const pollen=sunflower?'#654028':'#d6a135';
    const center=vec(position).addScaledVector(aspiration,.010);
    add('visible-pollen-centers','Raised blossom pollen disc',new THREE.OctahedronGeometry(radius*(sunflower?.36:.245))
      .scale(1,1,.45).applyQuaternion(aim).translate(...center.toArray()),living,pollen,78+i,.22);
  });
  for(const [i,x] of [-.882,-.144,.535].entries()) {
    const tip=.155+.081*(i%2);
    add('hanging-ivy-stems','Upper section of trailing ivy',rod([x,.603,.306],[x+.026,.427,.512],.011,.010,3),
      living,'#5b7136',30+i);
    add('hanging-ivy-stems','Lower section of trailing ivy',rod([x+.026,.430,.507],[x-.046,tip,.488],.010,.007,3),
      living,'#5b7334',34+i);
    for(let j=0;j<3;j++) {
      const y=.493-j*((.49-tip)/2);
      add('draped-ivy-leaves','Folded hanging ivy leaf',ivyLeaf([x+.057*(j%2?1:-1),y,.508-j*.005],.236-.038*j,.48*(j%2?1:-1)),
        living,greens[(i+j+1)%5],61+i*j,.25);
    }
  }
  const bounds = new THREE.Box3().setFromObject(frame, true);
  const scale = vec([2.4,.95,1]).divide(bounds.getSize(new THREE.Vector3()));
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
  mount.name = 'FlowerTroughGroundPivot';
  root.add(mount);
  root.updateMatrixWorld(true);
  if (options.mergeForExport) {
    for (const material of new Set(Object.values(meshes).map((mesh) => mesh.material))) {
      const pieces = Object.values(meshes).filter((mesh) => mesh.material === material)
        .map((mesh) => mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const packed = mergeGeometries(pieces);
      pieces.forEach((piece) => piece.dispose());
      if (!packed) throw new Error('Could not batch the flower trough');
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

