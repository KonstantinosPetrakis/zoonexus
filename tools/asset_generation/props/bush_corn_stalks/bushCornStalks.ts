import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
export interface CornStalkOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}
const UP=new THREE.Vector3(0,1,0);
const TAU=2*Math.PI;
const LEAF=['#4c6819','#5e781d','#425d18','#647e21','#3f5e20'];
const HUSK=['#365317','#52701d','#466318'];
const EAR=['#d79724','#c98316','#e5ac32','#d9911c'];
function noise(seed: number): number {
  let mixed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 4294967296;
}

function colorize(geometry: THREE.BufferGeometry, base: string, highlight = .1): THREE.BufferGeometry {
  const tint = new THREE.Color(base);
  const position = geometry.getAttribute('position');
  const colors: number[] = [];
  const yValues = Array.from({ length: position.count }, (_, i) => position.getY(i));
  const low = Math.min(...yValues);
  const height = Math.max(1e-8, Math.max(...yValues) - low);
  for (const y of yValues) {
    const bright = 1 - highlight + highlight*2*(y-low)/height;
    colors.push(tint.r*bright,tint.g*bright,tint.b*bright);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors,3));
  return geometry;
}

function cornBlade(root: THREE.Vector3, angle: number, length: number, width: number, tint: string, lift = 1, upright = false): THREE.BufferGeometry {
  const toward = new THREE.Vector3(Math.cos(angle),0,Math.sin(angle));
  const across = new THREE.Vector3(-toward.z,0,toward.x);
  const points: THREE.Vector3[][] = [];
  const steps = 5;
  for (let i=0;i<=steps;i++) {
    const t=i/steps;
    const bend = upright ? length*(.94*t+.1*Math.sin(Math.PI*t)) : length*lift*(0.66*Math.sin(Math.PI*t)-.12*t);
    const center = root.clone().addScaledVector(toward,upright ? length*(.08*t+.22*Math.sin(Math.PI*t)) : length*t*(.70+.23*t)/Math.sqrt(lift)).addScaledVector(UP,bend);
    const wide=Math.max(.001,width*Math.sin(Math.PI*t)**.75);
    points.push([
      center.clone().addScaledVector(across,-wide).addScaledVector(UP,-wide*.28),
      center.clone().addScaledVector(UP,wide*.21),
      center.clone().addScaledVector(across,wide).addScaledVector(UP,-wide*.32),
    ]);
  }
  const positions:number[]=[];
  const uvs:number[]=[];
  const indices:number[]=[];
  for (let row=0;row<=steps;row++) {
    for (let col=0;col<3;col++) {
      points[row][col].toArray(positions,positions.length);
      uvs.push(col/2,row/steps);
    }
  }
  for(let row=0;row<steps;row++) for(let col=0;col<2;col++) {
    const a=row*3+col;
    indices.push(a,a+3,a+4,a,a+4,a+1);
  }
  const ribbon=new THREE.BufferGeometry();
  ribbon.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  ribbon.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  ribbon.setIndex(indices);
  ribbon.computeVertexNormals();
  const geometry=ribbon.toNonIndexed();
  ribbon.dispose();
  colorize(geometry,tint,.22);
  const color = geometry.getAttribute('color');
  const uv = geometry.getAttribute('uv');
  for (let i=0;i<color.count;i++) {
    if (Math.abs(uv.getX(i)-.5)<.05) color.setXYZ(i,color.getX(i)*1.23,color.getY(i)*1.19,color.getZ(i)*.86);
  }
  return geometry;
}

function straightStem(radius:number, start:THREE.Vector3,end:THREE.Vector3, tint:string):THREE.BufferGeometry {
  const delta=end.clone().sub(start);
  const source=new THREE.CylinderGeometry(radius*.56,radius,delta.length(),4,1);
  const geometry=source.toNonIndexed();
  source.dispose();
  const align=new THREE.Quaternion().setFromUnitVectors(UP,delta.normalize());
  geometry.applyQuaternion(align).translate(...start.clone().lerp(end,.5).toArray());
  return colorize(geometry,tint,.15);
}


function tasselRay(start:THREE.Vector3,end:THREE.Vector3):THREE.BufferGeometry{
  const delta=end.clone().sub(start);
  const cone=new THREE.ConeGeometry(.015,delta.length(),3,1,false);
  const geo=cone.toNonIndexed();
  cone.dispose();
  const axis=new THREE.Quaternion().setFromUnitVectors(UP,delta.normalize());
  geo.applyQuaternion(axis).translate(...start.clone().lerp(end,.5).toArray());
  return colorize(geo,'#b58e3a',.16);
}

const GEOMETRY_STALKS = [
  [0,0,2.51],[-.40,-.30,2.19],[.42,-.30,2.10],[-.63,.19,1.62],
  [-.25,.43,1.76],[.26,.42,1.65],[.62,.16,1.51],
] as const;

function stalk(origin:THREE.Vector3, end:THREE.Vector3, seed:number):THREE.BufferGeometry{
  const length=end.distanceTo(origin);
  const points=[new THREE.Vector2(0,0),new THREE.Vector2(.067,0)];
  for(let segment=0;segment<3;segment++){
    const at=segment*length/3;
    const width=.063-segment*.006;
    points.push(new THREE.Vector2(width,at+.044),new THREE.Vector2(width*.82,at+.11),
      new THREE.Vector2(width*.89,at+length/3-.060),new THREE.Vector2(width*1.06,at+length/3-.02));
  }
  points.push(new THREE.Vector2(.024,length),new THREE.Vector2(0,length));
  const source=new THREE.LatheGeometry(points,5);
  const geometry=source.toNonIndexed();
  source.dispose();
  const align=new THREE.Quaternion().setFromUnitVectors(UP,end.clone().sub(origin).normalize());
  return colorize(geometry.applyQuaternion(align).translate(...origin.toArray()),LEAF[seed%LEAF.length],.17);
}

export function createCornStalksModel(options:CornStalkOptions={}):THREE.Group{
  const root=new THREE.Group(); root.name='Bush_corn_stalks';
  const parts=new THREE.Group(); parts.name='Maize clump';root.add(parts);
  const leaf=new THREE.MeshStandardMaterial({name:'Maize leaves and stems',roughness:.9,side:THREE.DoubleSide,vertexColors:true,color:0xc1d4af});
  const fruit=new THREE.MeshStandardMaterial({name:'Yellow corn kernels',roughness:.8,vertexColors:true});
  const tassel=new THREE.MeshStandardMaterial({name:'Dry tassels',roughness:.93,vertexColors:true});
  const nodes:Record<string,THREE.Group>={};
  const meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};

  function part(id:string):THREE.Group{
    const node=new THREE.Group();
    node.name=id; node.userData.componentId=id;
    parts.add(node);nodes[id]=node;return node;
  }
  function add(node:THREE.Group,id:string,geometry:THREE.BufferGeometry,material:THREE.MeshStandardMaterial):void{
    material.wireframe=options.wireframe??false;
    const object=new THREE.Mesh(geometry,material);
    object.name=id;
    object.userData.componentId=node.name;
    object.userData.explodeWithParent=true;
    object.castShadow=options.castShadow??true;
    object.receiveShadow=options.receiveShadow??true;
    node.add(object);
    meshes[node.name+':'+id]=object;
  }

  const main=part('central-stems');
  const outer=part('outer-stems');
  const low=part('low-blades');
  const upper=part('upper-blades');
  const silk=part('tassels');
  const cobCore=part('cob-spines');
  const kernels=part('kernels');
  const husks=part('husks');
  const roots=part('root-collars');

  for(let i=0;i<GEOMETRY_STALKS.length;i++){
    const [x,z,height]=GEOMETRY_STALKS[i];
    const bottom=new THREE.Vector3(x*.46,0,z*.46);
    const top=new THREE.Vector3(x,height,z);
    const direction=top.clone().sub(bottom).normalize();
    const at=(progress:number)=>bottom.clone().lerp(top,progress);
    add(i<3?main:outer,'Rooted maize stem '+i,stalk(bottom,top,i),leaf);
    add(roots,'Stem base '+i,straightStem(.073,bottom,at(.07),LEAF[(i+2)%5]),leaf);
    for(let j=0;j<5;j++){
      const progress=.17 + j*.168;
      const angle=Math.atan2(z,x)+(j%2?-.92:1.28)+j*.42+(noise(i*61+j)-.5)*.44;
      const width=(j>2?.096:.137)+.032*noise(i*7+j*3);
      const length=(j>2?.48:.67)+.14*noise(i*9+j*22);
      add(j<3?low:upper,'Arched leaf '+i+'.'+j,cornBlade(at(progress),angle,length,width,LEAF[(i+j)%5]),leaf);
    }
    const extraLevel=i<3?.84:.31;
    const extraAngle=Math.atan2(z,x)+2.27;
    add(i<3?upper:low,'Dense foliage blade '+i,
      cornBlade(at(extraLevel),extraAngle,.68,.15,LEAF[(i+1)%5]),leaf);
    for(let thread=0;thread<5;thread++){
      const angle=i*.51+thread*TAU/5;
      const radial=new THREE.Vector3(Math.cos(angle),0,Math.sin(angle));
      const start=top.clone().addScaledVector(direction,-.005);
      const end=top.clone().addScaledVector(direction,.13+noise(i*24+thread)*.08).addScaledVector(radial,.027+noise(thread*17)*.058);
      add(silk,'Tassel ray '+i+'.'+thread,tasselRay(start,end),tassel);
    }

    const facing=new THREE.Vector3(x*.26,0,.104+z*.054);
    const base=at(.53+noise(i*47)*.05).add(facing);
    const cobDir=new THREE.Vector3(x*.22,.97,.19).normalize();
    const bar=new THREE.Quaternion().setFromUnitVectors(UP,cobDir);
    const cobLength=.39+.09*noise(i*6);
    const tip=base.clone().addScaledVector(cobDir,cobLength);
    const profile=[new THREE.Vector2(0,0),new THREE.Vector2(.091,0),new THREE.Vector2(.108,.085),
      new THREE.Vector2(.106,cobLength*.62),new THREE.Vector2(.075,cobLength*.88),new THREE.Vector2(0,cobLength)];
    const earBase=new THREE.LatheGeometry(profile,6);
    add(cobCore,'Cob interior '+i,colorize(earBase.toNonIndexed().applyQuaternion(bar).translate(...base.toArray()),'#bd8025'),fruit);
    earBase.dispose();
    for(let row=0;row<4;row++){
      const t=.19+row*.21;
      const ring=.108*(1-.50*t**3);
      for(let col=0;col<5;col++){
        const theta=(col/5)*TAU+.27*(row%2);
        const kernel=new THREE.IcosahedronGeometry(1,0);
        kernel.setAttribute('normal',kernel.getAttribute('position').clone());
        kernel.scale(.057,.050*(1-.19*t),.054)
          .translate(ring*Math.cos(theta),cobLength*t,ring*Math.sin(theta))
          .applyQuaternion(bar).translate(...base.toArray());
        add(kernels,'Maize kernel '+i+'.'+row+'.'+col,colorize(kernel,EAR[(i+row+col)%4],.12),fruit);
      }
    }
    for(let j=0;j<3;j++){
      const angle = i*.37+(j-1)*1.15;
      const offset=new THREE.Vector3(Math.sin(angle)*.068,0,Math.cos(angle)*.055);
      const leafPoint=base.clone().add(offset).addScaledVector(cobDir,.02);
      add(husks,'Folded cob husk '+i+'.'+j,cornBlade(leafPoint,angle,.30,.06,HUSK[(i+j)%3],1.64,true),leaf);
    }
    add(silk,'Cob silk '+i,straightStem(.011,tip,tip.clone().addScaledVector(cobDir,.055),'#c69a47'),tassel);
  }

  for(const node of Object.values(nodes)){
    const box=new THREE.Box3().setFromObject(node,true);
    const pivot=box.getCenter(new THREE.Vector3());
    pivot.y=box.min.y;
    node.position.copy(pivot);
    node.children.forEach(child=>child.position.sub(pivot));
  }
  const bounds=new THREE.Box3().setFromObject(parts,true);
  const scale=new THREE.Vector3(1.9,2.6,1.9).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  parts.scale.copy(scale);
  parts.position.set(-center.x*scale.x,-bounds.min.y*scale.y,-center.z*scale.z);
  root.updateMatrixWorld(true);
  const anchor=new THREE.Object3D();anchor.name='corn-footprint';root.add(anchor);

  if(options.mergeForExport){
    const groups=new Map<THREE.MeshStandardMaterial,THREE.BufferGeometry[]>();
    for(const mesh of Object.values(meshes)){
      const batch=groups.get(mesh.material)??[];
      batch.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      groups.set(mesh.material,batch);
    }
    parts.removeFromParent();
    for(const [material,batch] of groups){
      const packed=mergeGeometries(batch);
      batch.forEach(geometry=>geometry.dispose());
      if(!packed) throw new Error('Could not batch corn material '+material.name);
      const mesh=new THREE.Mesh(packed,material);
      mesh.name=root.name+'_'+material.name.replaceAll(' ','_');
      root.add(mesh);
    }
    Object.values(meshes).forEach(mesh=>mesh.geometry.dispose());
  }else{
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{footprint:anchor},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,new THREE.Box3().setFromObject(node,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,[node]])),
    }});
  }
  return root;
}

