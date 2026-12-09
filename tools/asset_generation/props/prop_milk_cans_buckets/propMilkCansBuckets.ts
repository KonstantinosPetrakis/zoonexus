import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface MilkChurnsBucketOptions {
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
  const size = 128;
  panel.width = panel.height = size;
  const context = panel.getContext('2d');
  if (!context) throw new Error('Could not build oak grain');
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (2 * x) / size;
      const v = y / size;
      const wave = u + 0.038 * Math.sin(v * 10 + u * 21) + 0.004 * Math.sin(v * 26 + u * 90);
      const scar = Math.max(0, Math.sin(wave * 85)) ** 18;
      const knotDistance = Math.hypot((u - 0.39) * 10, (v - 0.56) * 12);
      const grain = 199 + 19 * Math.sin(wave * 134) + 8 * Math.sin(wave * 305)
        - 23 * scar - Math.exp(-knotDistance * knotDistance) * (24 - 11 * Math.sin(knotDistance * 34))
        + noise(x + y * size) * 9;
      const fleck = Math.sin(x*.68+Math.sin(y*.51)*2.8)*Math.sin(y*.57+Math.sin(x*.39));
      const corrosion = Math.sin(x*.247-y*.298)*Math.cos(y*.205+1.7*Math.sin(x*.31));
      const stone = 189 + 19*corrosion + 30*fleck + 35*noise(x*177+y*361);
      const stave = 55*Math.exp(-(((x-4)/1.6)**2)) + 61*Math.exp(-(((x-60)/1.8)**2));
      const tone = x < size/2 ? grain-stave : x < size*.96 ? stone : 227;
      const offset = (y * size + x) * 4;
      image.data[offset] = tone;
      image.data[offset + 1] = tone;
      image.data[offset + 2] = tone;
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(panel);
  texture.name = 'Oak stave grain and weathered zinc atlas';
  texture.colorSpace = THREE.SRGBColorSpace;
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

function octagon(profile: ReadonlyArray<readonly [number, number]>, color: string, seed: number, sides = 8) {
  const turn = 2 * Math.PI;
  const vertices: number[] = [];
  const uv: number[] = [];
  const emit = (y: number, radius: number, side: number, u: number) => {
    const angle = turn * (side + .5) / sides;
    const circumradius = radius / Math.cos(Math.PI / sides);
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

function swept<T extends THREE.Curve<THREE.Vector3>>(curve:T,segments:number,sides:number,
  radius:(u:number,side:number)=>number,color:string,seed:number) {
  const source=new THREE.TubeGeometry(curve,segments,1,sides,false);
  const positions=source.getAttribute('position');
  const uv=source.getAttribute('uv');
  const origin=new THREE.Vector3();
  const offset=new THREE.Vector3();
  for(let row=0;row<=segments;row++) {
    curve.getPointAt(row/segments,origin);
    for(let j=0;j<=sides;j++) {
      const i=row*(sides+1)+j;
      offset.fromBufferAttribute(positions,i).sub(origin).multiplyScalar(radius(row/segments,j%sides)).add(origin);
      positions.setXYZ(i,offset.x,offset.y,offset.z);
      uv.setXY(i,j/sides,row/segments);
    }
  }
  const faces=Array.from(source.getIndex()!.array);
  const last=segments*(sides+1);
  for(let i=1;i<sides-1;i++) faces.push(0,i,i+1,last,last+i+1,last+i);
  source.setIndex(faces);
  const built=source.toNonIndexed();
  source.dispose();
  built.computeVertexNormals();
  return paint(built,color,seed);
}




const BUCKET_X=.450;
const BUCKET_Z=.269;

function strap(points:ReadonlyArray<readonly [number,number,number]>,radius:number,seed:number,segments=5) {
  const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
  return swept(curve,segments,4,u=>radius*(1-.077*Math.sin(Math.PI*u)),'#73695c',seed);
}

function drum() {
  const geo=octagon([[0,0],[0,.246],[.046,.276],[.141,.278],[.581,.277],
    [.602,.268],[.643,.253],[.772,.187],[.842,.188],[.843,0]],'#8b8d90',108,10);
  const p=geo.getAttribute('position'),col=geo.getAttribute('color');
  for(let i=0;i<p.count;i++) {
    const height=p.getY(i);
    const bright=height>=.64?1.12:height<.048?.83:height>.139&&height<.170?.92:1;
    col.setXYZ(i,col.getX(i)*bright,col.getY(i)*bright,col.getZ(i)*bright);
  }
  return geo;
}

function flatWater(y:number,radius:number,x:number,z:number) {
  const xyz:number[]=[],uv:number[]=[],colors:number[]=[];
  const tint=new THREE.Color('#172c36');
  const sides=10;
  for(let i=0;i<sides;i++) {
    const a=2*Math.PI*i/sides,b=2*Math.PI*(i+1)/sides;
    for(const [u,v] of [[0,0],[Math.sin(a)*radius,Math.cos(a)*radius],[Math.sin(b)*radius,Math.cos(b)*radius]]) {
      xyz.push(x+u,y,z+v);uv.push(.982,.5);
      const facet=.70+.32*noise(i*13+250);
      colors.push(tint.r*facet,tint.g*facet,tint.b*facet);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  return geo;
}

export function createMilkChurnsBucketModel(options:MilkChurnsBucketOptions={}) {
  const root=new THREE.Group();root.name='Prop_milk_cans_buckets';
  const frame=new THREE.Group();root.add(frame);
  const grain=grainTexture();grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  const metal=new THREE.MeshStandardMaterial({name:'Muted galvanized cans',map:grain,vertexColors:true,
    roughness:.83,metalness:.145,wireframe:options.wireframe??false});
  const oak=new THREE.MeshStandardMaterial({name:'Wet oak bucket rope bail and iron hoops',map:grain,vertexColors:true,
    roughness:.93,wireframe:options.wireframe??false});
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,material=metal) {
    const uv=geometry.getAttribute('uv'),p=geometry.getAttribute('position');
    for(let i=0;i<uv.count;i++) {
      const u=uv.getX(i),v=uv.getY(i);
      if(node===bucket) uv.setXY(i,.025+.447*u,.10+.84*v);
      else if(node===stock||node===small||node===lids) uv.setXY(i,.553+.361*u,.083+.879*v+.067*p.getZ(i));
      else if(node===rope||node===knots) uv.setXY(i,.551+.367*(u-Math.floor(u)),.06+.86*(p.getY(i)%1));
      else uv.setXY(i,.984,.50);
    }
    const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }
  const stock=group('large-galvanized-churn'),small=group('short-galvanized-churn'),lids=group('galvanized-seated-lids');
  const handles=group('can-lid-and-side-handles'),bucket=group('tapered-hollow-wood-bucket'),hoops=group('bucket-retaining-hoops');
  const rope=group('raised-hemp-bucket-bail'),knots=group('knotted-bucket-anchors'),water=group('low-blue-water-surface');

  for(const [index,[x,z,scale]] of [[-.434,-.072,1],[.101,-.235,.856]].entries()) {
    const seat=(geometry:THREE.BufferGeometry)=>geometry.scale(scale,scale,scale).translate(x,0,z);
    add(index===0?stock:small,'Stout galvanized milk drum',seat(drum()));
    const lid=octagon([[.838,0],[.840,.183],[.851,.217],[.879,.216],[.894,0]],
      '#939598',137+index,10);
    add(lids,'Circular pressed churn lid',seat(lid));
    add(handles,'Square lifted lid strap',seat(strap([[-.048,.884,.005],[-.045,.958,.005],[-.035,.986,.005],
      [.043,.986,.005],[.058,.954,.005],[.058,.887,.005]],.015,166+index,5)));
    for(const side of [-1,1]) {
      const ring=strap([[side*.246,.552,0],[side*.303,.574,0],[side*.327,.636,0],
        [side*.301,.704,0],[side*.278,.724,0],[side*.224,.701,0]],.022,181+side+index,6);
      add(handles,'Bent side carry loop',seat(ring));
    }
  }

  const vessel=octagon([[0,0],[0,.158],[.051,.181],[.302,.210],[.448,.226],[.460,.224],
    [.460,.184],[.424,.181],[.154,.153],[.096,.139],[.089,0]],'#735033',223,9);
  add(bucket,'Hollow cedar bucket staves and floor',vessel.translate(BUCKET_X,0,BUCKET_Z),oak);
  for(const [i,[y,r,height]] of [[.083,.192,.069],[.313,.222,.075]].entries()) {
    add(hoops,'Bent dark iron stave band',octagon([[y,r-.027],[y,r],[y+height,r+.006],
      [y+height,r-.024],[y,r-.027]],'#49423b',248+i,9).translate(BUCKET_X,0,BUCKET_Z),oak);
  }
  const loop: Array<[number,number,number]>=Array.from({length:9},(_,i)=>{
    const angle=Math.PI*i/8;
    return [BUCKET_X+Math.cos(angle)*.204,.427+Math.sin(angle)*.251,BUCKET_Z+Math.sin(angle)*.036];
  });
  const arch=new THREE.CatmullRomCurve3(loop.map(point=>new THREE.Vector3(...point)));
  add(rope,'Curved hemp rope arch with round cross section',swept(arch,10,5,(u,side)=>.025*(.97+.08*Math.sin(u*46+side*1.3)),
    '#ae8858',270),oak);
  for(const side of [-1,1]) {
    const knot=paint(new THREE.OctahedronGeometry(.040).scale(1.05,1,.92)
      .translate(BUCKET_X+side*.205,.432,BUCKET_Z+.015),'#a98152',280+side);
    add(knots,'Tied rope hitches on wooden lip',knot,oak);
  }
  add(water,'Still opaque slate-blue water below lip',flatWater(.355,.178,BUCKET_X,BUCKET_Z),oak);

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(1.5,1,1.1).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const geom of Object.values(meshes)) geom.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const mount=new THREE.Object3D();mount.name='MilkChurnClusterGround';
  mount.position.set(0,0,0);
  root.add(mount);root.updateMatrixWorld(true);

  if(options.mergeForExport) {
    const sets=new Map<THREE.MeshStandardMaterial,THREE.BufferGeometry[]>();
    for(const mesh of Object.values(meshes)) {
      const batch=sets.get(mesh.material)??[];
      batch.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));sets.set(mesh.material,batch);
    }
    frame.removeFromParent();
    for(const [material,batch] of sets) {
      const geometry=mergeGeometries(batch);batch.forEach(b=>b.dispose());
      if(!geometry) throw new Error('Could not assemble the churn and bucket cluster '+material.name);
      const mesh=new THREE.Mesh(geometry,material);mesh.name=material.name.replaceAll(' ','_');root.add(mesh);
    }
    for(const mesh of Object.values(meshes)) mesh.geometry.dispose();
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{mount},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,new THREE.Box3().setFromObject(p,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,[p]])),
    }});
  }
  return root;
}
