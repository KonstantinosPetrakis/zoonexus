import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface CiderBarrelCrateOptions {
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
      const layers=199+19*Math.sin(wave*56)+13*Math.sin(wave*174)+10*noise(x+y*size);
      const seam=68*Math.exp(-(((x-4)/1.8)**2))+77*Math.exp(-(((x-61)/1.7)**2));
      const tone = x < size/2 ? grain*.95-seam : x < size*.96 ? layers : 227;
      const offset = (y * size + x) * 4;
      image.data[offset] = tone;
      image.data[offset + 1] = tone;
      image.data[offset + 2] = tone;
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(panel);
  texture.name = 'Procedural end-to-end oak grain';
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


const TAU=Math.PI*2;
const CASK_X=-.529;
const CASK_Z=-.225;
const CRATE_X=.493;
const CRATE_Z=.260;

function slat(w:number,h:number,d:number,color:string,seed:number) {
  const geometry=new THREE.BoxGeometry(w,h,d).toNonIndexed();
  return paint(geometry,color,seed);
}

function barrelBand(y:number,r:number,height:number,seed:number) {
  return octagon([[y,r-.039],[y,r],[y+height,r-.010],[y+height,r-.037],[y,r-.039]],
    '#4e4643',seed,12).translate(CASK_X,0,CASK_Z);
}

function circularLid(index:number) {
  const cuts=[-.405,-.138,.138,.405];
  const r=.421;
  const z0=cuts[index]+.009,z1=cuts[index+1]-.009;
  const middle=(z0+z1)/2;
  const rim=(z:number)=>Math.sqrt(r*r-z*z);
  const shape=new THREE.Shape();
  shape.moveTo(-rim(z0),z0);
  shape.lineTo(rim(z0),z0);
  shape.lineTo(rim(middle),middle);
  shape.lineTo(rim(z1),z1);
  shape.lineTo(-rim(z1),z1);
  shape.lineTo(-rim(middle),middle);
  shape.closePath();
  const plank=new THREE.ExtrudeGeometry(shape,{steps:1,depth:.041,curveSegments:1,bevelEnabled:false});
  plank.clearGroups();
  return paint(plank.rotateX(-Math.PI/2).translate(CASK_X,1.297,CASK_Z),'#7a482a',163+index);
}

function appleShape(radius:number,color:string,seed:number) {
  const fruit=new THREE.IcosahedronGeometry(radius,0);
  const p=fruit.getAttribute('position');
  for(let i=0;i<p.count;i++) {
    const y=p.getY(i);
    const t=Math.abs(y/radius);
    const shoulders=1+.083*Math.max(0,1-t);
    p.setXYZ(i,p.getX(i)*shoulders,y*.93,p.getZ(i)*(1+.07*t));
  }
  fruit.computeVertexNormals();
  return paint(fruit.rotateY(noise(seed)*2.92).rotateZ(.091*Math.sin(seed)),color,seed);
}

function appleLeaf(x:number,y:number,z:number,angle:number,seed:number) {
  const points=[0,0,0,.071,.032,-.036,.153,.045,.008,.075,.023,.040,.071,.061,0,.070,.019,0];
  const faces=[0,4,1,1,4,2,2,4,3,3,4,0,1,5,0,2,5,1,3,5,2,0,5,3];
  const xyz=faces.flatMap(index=>points.slice(index*3,index*3+3));
  const geom=new THREE.BufferGeometry();
  geom.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  const uv=new Float32Array(faces.length*2);uv.fill(.50);
  geom.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geom.computeVertexNormals();
  return paint(geom.rotateY(angle).translate(x,y,z),'#648030',seed);
}

export function createCiderBarrelCrateModel(options:CiderBarrelCrateOptions={}) {
  const apples=options.variant!=='empty_barrels';
  const root=new THREE.Group();root.name='Prop_barrels_crates';
  const frame=new THREE.Group();root.add(frame);
  const grain=grainTexture();grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  const wall=new THREE.MeshStandardMaterial({name:'Oak barrel and crate plank materials',map:grain,vertexColors:true,
    roughness:.90,wireframe:options.wireframe??false});
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,label:string,geometry:THREE.BufferGeometry) {
    const uv=geometry.getAttribute('uv'),p=geometry.getAttribute('position');
    for(let i=0;i<uv.count;i++) {
      const u=uv.getX(i),v=uv.getY(i);
      if(node===cask) uv.setXY(i,.023+.450*u,v+.11);
      else if(node===lid||node===slats||node===deck) uv.setXY(i,.527+.417*(v-Math.floor(v)),
        .48+.67*(p.getX(i)-CRATE_X)+.34*p.getZ(i));
      else if(node===posts) uv.setXY(i,.532+.409*(u-Math.floor(u)),v);
      else uv.setXY(i,.982,.5);
    }
    const mesh=new THREE.Mesh(geometry,wall);mesh.name=label;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }

  const cask=group('oak-barrel-stave-shell'),bands=group('three-iron-hoop-bands'),studs=group('iron-cask-studs');
  const slats=group('slatted-apple-crate'),posts=group('corner-pegs-and-crate-nails'),deck=group('bottom-crate-floor');
  const lid=apples?group('fitted-cask-lid'):null,fruit=apples?group('assorted-cider-apples'):null;
  const stems=apples?group('apple-stems-and-leaves'):null;

  const staveShell=octagon([[0,0],[0,.430],[.111,.465],[.354,.502],[.733,.530],[1.078,.498],
    [1.318,.447],[1.400,.445],[1.400,.409],[1.252,.408],[.701,.471],[.145,.397],[.137,0]],'#8b562e',97,12);
  add(cask,'Hollow bulging oak barrel with continuous inner floor',staveShell.translate(CASK_X,0,CASK_Z));

  const bandsData=[[.034,.472,.149],[.655,.544,.076],[1.187,.492,.135]] as const;
  for(const [i,[y,radius,height]] of bandsData.entries()) {
    add(bands,'Forged dark barrel retaining hoop',barrelBand(y,radius,height,120+i*9));
    for(let j=0;j<5;j++) {
      const angle=TAU*j/5+.12*i;
      const p=radius+.004;
      const rivet=paint(new THREE.OctahedronGeometry(i===1?.019:.027).scale(1,1,.53)
        .rotateY(angle).translate(CASK_X+Math.sin(angle)*p,y+.55*height,CASK_Z+Math.cos(angle)*p),'#746b65',150+i+j);
      add(studs,'Hammered iron hoop rivet head',rivet);
    }
  }

  for(const side of [-1,1]) {
    for(const [index,y] of [.119,.370].entries()) {
      add(slats,'Long edge oak crate slat',slat(1.115,.194,.089,'#8d582e',190+index)
        .translate(CRATE_X,y,CRATE_Z+side*.499));
      add(slats,'Short end oak crate slat',slat(.919,.194,.086,'#85512e',198+index)
        .rotateY(Math.PI/2).translate(CRATE_X+side*.512,y,CRATE_Z));
      for(const x of [-1,1]) {
        const nail=paint(new THREE.OctahedronGeometry(.018).scale(1,1,.52),'#494341',234+index);
        add(studs,'Small dark crate slat nail',nail.translate(CRATE_X+x*.456,y,CRATE_Z+side*.542));
      }
    }
    for(const x of [-1,1]) {
      add(posts,'Chamfered wooden crate corner peg',slat(.142,.540,.125,'#8e582e',246+x)
        .translate(CRATE_X+x*.493,.270,CRATE_Z+side*.477));
    }
  }
  for(let i=0;i<3;i++) {
    add(deck,'Solid floor plank of empty crate',slat(1.048,.065,.304,'#694123',272+i)
      .translate(CRATE_X,.063,CRATE_Z+(i-1)*.320));
  }

  if(lid&&fruit&&stems) {
    for(let i=0;i<3;i++) add(lid,'Fitted oak lid stave',circularLid(i));
    const position=[
      [-.294,.553,-.298,.173],[-.003,.566,-.282,.181],[.307,.628,-.276,.183],
      [-.244,.505,.031,.162],[.109,.528,.028,.182],[.356,.498,.202,.159],
      [-.088,.499,.300,.179],
    ];
    for(const [index,[x,y,z,radius]] of position.entries()) {
      const hue=index===1||index===5?'#778522':['#a82316','#9e2015','#a72a16'][index%3];
      add(fruit,'Red or green cider apple',appleShape(radius,hue,329+index*9).translate(CRATE_X+x,y,CRATE_Z+z));
      const top=y+radius*.81;
      const dry=paint(new THREE.OctahedronGeometry(.042).scale(.34,1.00,.33)
        .rotateZ(.17+index*.027).translate(CRATE_X+x+.006,top+.015,CRATE_Z+z),'#705035',381+index);
      add(stems,'Stub orchard apple stem',dry);
      if(index===2||index===6) add(stems,'Short olive fruit leaf',
        appleLeaf(CRATE_X+x+.006,top+.037,CRATE_Z+z,-.81+index*.42,399+index));
    }
  }

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(2.2,1.4,1.6).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const geom of Object.values(meshes)) geom.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const mount=new THREE.Object3D();mount.name='BarrelCrateGround';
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
      if(!geometry) throw new Error('Could not assemble the cider barrel and crate '+material.name);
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
