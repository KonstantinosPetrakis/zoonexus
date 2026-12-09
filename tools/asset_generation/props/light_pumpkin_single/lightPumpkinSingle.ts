import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { noise, octagon, paint } from '../shared/propPrimitives';
import { carvedInset, type Cut, type Face, geometryFrom } from '../shared/pumpkinCarving';

export interface PumpkinLanternOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

function roundSweep(points:THREE.Vector3[],segments:number,radius:number,sides:number,color:string,seed:number) {
  const curve=new THREE.CatmullRomCurve3(points,false,'centripetal');
  const indexed=new THREE.TubeGeometry(curve,segments,radius,sides,false);
  const position=indexed.getAttribute('position');
  const triangles=Array.from(indexed.getIndex()!.array);
  const terminal=segments*(sides+1);
  for(let i=1;i<sides-1;i++) {
    triangles.push(0,i,i+1,terminal,terminal+i+1,terminal+i);
  }
  const result=new THREE.BufferGeometry();
  const xyz:number[]=[],uv:number[]=[];
  const texture=indexed.getAttribute('uv');
  for(const vertex of triangles) {
    xyz.push(position.getX(vertex),position.getY(vertex),position.getZ(vertex));
    uv.push(texture.getX(vertex),texture.getY(vertex));
  }
  result.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  result.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  result.computeVertexNormals();
  indexed.dispose();
  return paint(result,color,seed);
}


const AROUND=36;
const TAU=2*Math.PI;
const FACES=[0,.08,.175,.294,.414,.552,.66,.713,.745,.776,.793];
const WIDTH=[.19,.343,.463,.492,.504,.482,.432,.383,.324,.236,.103];

function rindParts() {
  const outline:THREE.Vector3[]=[];
  const colors:THREE.Color[]=[];
  const coordinates:number[]=[];
  const rowFace:Face[][]=[[],[],[]];
  const cuts:Record<Cut,Face[]>={eyes:[],mouth:[]};
  const at=(row:number,column:number)=>row*AROUND+(column+AROUND)%AROUND;
  for(let i=0;i<FACES.length;i++) {
    for(let j=0;j<AROUND;j++) {
      const theta=TAU*j/AROUND;
      const flank=Math.min(j,AROUND-j);
      const facing=Math.max(0,1-flank/5);
      const groove=(1+Math.cos(theta*9+.12*Math.sin(i*.9)))*.5;
      const rib=WIDTH[i]*(.871+.164*groove+.026*Math.sin(theta*3+.45));
      let y=FACES[i];
      if(i===2&&flank<=5) y+=.082*(1-facing)**1.6+(flank===2||flank===3?.056:0);
      if(i===3&&flank<=5) y+=.073*(1-facing)**1.45;
      const center=-.013*Math.sin(i*.8);
      outline.push(new THREE.Vector3(center+Math.sin(theta)*rib,y,Math.cos(theta)*rib));
      const shade=.60+.39*groove+.125*Math.sin(Math.PI*y/.89)+.063*noise(i*41+j);
      const color=new THREE.Color(i<2?'#9e3910':'#be4d0e').multiplyScalar(shade);
      colors.push(color);
      coordinates.push(j/AROUND,y);
    }
  }
  for(let i=0;i<FACES.length-1;i++) {
    for(let j=-AROUND/2;j<AROUND/2;j++) {
      const a=at(i,j), b=at(i,j+1), d=at(i+1,j), e=at(i+1,j+1);
      const eyeFirst=i===4&&(j===-4||j===2);
      const eyeSecond=i===4&&(j===-3||j===3);
      const parts=i<2?0:i<5?1:2;
      if (i===2&&j>=-5&&j<5) cuts.mouth.push([a,b,e],[a,e,d]);
      else if(eyeFirst) {cuts.eyes.push([a,b,e]);rowFace[parts].push([a,e,d]);}
      else if(eyeSecond) {cuts.eyes.push([a,b,d]);rowFace[parts].push([b,e,d]);}
      else rowFace[parts].push([a,b,e],[a,e,d]);
    }
  }
  const top=FACES.length-1;
  const bottomHub=outline.length, topHub=outline.length+1;
  outline.push(new THREE.Vector3(0,FACES[0],0),new THREE.Vector3(0,FACES[top],0));
  colors.push(new THREE.Color('#783313'),new THREE.Color('#a54910'));
  coordinates.push(.5,FACES[0],.5,FACES[top]);
  for(let i=0;i<AROUND;i++) {
    rowFace[0].push([bottomHub,at(0,i+1),at(0,i)]);
    rowFace[2].push([topHub,at(top,i),at(top,i+1)]);
  }
  const joined=new THREE.BufferGeometry();
  joined.setAttribute('position',new THREE.Float32BufferAttribute(outline.flatMap(v=>v.toArray()),3));
  joined.setIndex(rowFace.flat(2));
  joined.computeVertexNormals();
  const vertexNormals=joined.getAttribute('normal');
  const solids=rowFace.map(faces=>{
    const p:number[]=[],uv:number[]=[],colorsOut:number[]=[],normals:number[]=[];
    for(const index of faces.flat()) {
      p.push(...outline[index].toArray());uv.push(coordinates[index*2],coordinates[index*2+1]);
      colorsOut.push(...colors[index].toArray());
      normals.push(vertexNormals.getX(index),vertexNormals.getY(index),vertexNormals.getZ(index));
    }
    return geometryFrom(p,uv,colorsOut,normals);
  });
  joined.dispose();
  return {outline,solids,cuts};
}

export function createSinglePumpkinLanternModel(options:PumpkinLanternOptions={}) {
  const emerald=options.variant==='emerald';
  const root=new THREE.Group();root.name='Light_pumpkin_single';
  const frame=new THREE.Group();root.add(frame);
  const rind=new THREE.MeshStandardMaterial({name:'Warm orange rind and olive stalk',color:'#edd2a9',vertexColors:true,roughness:.87});
  const glow=new THREE.MeshStandardMaterial({name:emerald?'Emerald carved lantern':'Amber carved lantern',
    vertexColors:true,roughness:.71,emissive:emerald?'#347c1e':'#bd4107',emissiveIntensity:emerald?.18:.15});
  rind.wireframe=glow.wireframe=options.wireframe??false;
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const item=new THREE.Group();item.name=id;item.userData.componentId=id;
    nodes[id]=item;frame.add(item);return item;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,material:THREE.MeshStandardMaterial) {
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }
  const lower=group('lower-rind'),middle=group('face-rind'),upper=group('upper-rind');
  const eye=group('triangle-eye-glow'),mouth=group('two-tooth-grin'),walls=group('carved-reveals');
  const scar=group('stem-scar'),neck=group('stem-shoulder'),curl=group('stem-hook');
  const body=rindParts();
  add(lower,'Golden low squash ribs',body.solids[0],rind);
  add(middle,'Face-bearing orange squash shell',body.solids[1],rind);
  add(upper,'Rounded upper orange rib shoulders',body.solids[2],rind);
  const eyes=carvedInset(body.outline,body.cuts.eyes,emerald,true);
  const grin=carvedInset(body.outline,body.cuts.mouth,emerald,false);
  add(walls,'Two inner triangular cut walls',eyes.wall,rind);
  add(walls,'Jagged grin cut walls and teeth',grin.wall,rind);
  add(eye,'Eye lamps behind thick rind',eyes.panel,glow);
  add(mouth,'Two-tooth recessed lantern smile',grin.panel,glow);

  add(scar,'Pressed ring around the stem',
    octagon([[.770,0],[.770,.123],[.802,.113],[.810,.084],[.810,0]],'#aa5a27',205,10),rind);
  add(neck,'Rooted green stem shoulder',
    octagon([[.783,0],[.783,.105],[.823,.092],[.874,.066],[.874,0]],'#4b4b22',211,8),rind);
  const points=[new THREE.Vector3(0,.811,0),new THREE.Vector3(.012,.876,.007),
    new THREE.Vector3(-.025,.941,.014),new THREE.Vector3(-.088,.970,.027),
    new THREE.Vector3(-.154,.954,.041),new THREE.Vector3(-.189,.921,.051)];
  add(curl,'Thick curved olive pumpkin stem',roundSweep(points,10,.062,7,'#414a25',221),rind);

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const scale=new THREE.Vector3(1.1,1,1.1).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const mesh of Object.values(meshes)) {
    mesh.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(scale.x,scale.y,scale.z);
  }
  for(const node of Object.values(nodes)) {
    const box=new THREE.Box3().setFromObject(node,true);
    const pivot=box.getCenter(new THREE.Vector3());
    pivot.y=box.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const socket=new THREE.Object3D();socket.name='PumpkinGlowCenter';
  socket.position.set(0,.398,.345);root.add(socket);
  root.updateMatrixWorld(true);
  if(options.mergeForExport) {
    const batches=new Map<THREE.MeshStandardMaterial,THREE.BufferGeometry[]>();
    for(const mesh of Object.values(meshes)) {
      const batch=batches.get(mesh.material)??[];
      batch.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));batches.set(mesh.material,batch);
    }
    frame.removeFromParent();
    for(const [material,batch] of batches) {
      const packed=mergeGeometries(batch);batch.forEach(geometry=>geometry.dispose());
      if(!packed) throw new Error('Could not batch pumpkin lantern material '+material.name);
      const mesh=new THREE.Mesh(packed,material);mesh.name=material.name.replaceAll(' ','_');root.add(mesh);
    }
    for(const m of Object.values(meshes)) m.geometry.dispose();
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{light:socket},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,new THREE.Box3().setFromObject(node,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,[node]])),
    }});
  }
  return root;
}
