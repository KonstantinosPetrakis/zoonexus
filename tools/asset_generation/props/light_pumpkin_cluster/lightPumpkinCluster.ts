import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { noise, octagon, paint } from '../shared/propPrimitives';
import { carvedInset, type Cut, type Face, geometryFrom } from '../shared/pumpkinCarving';

export interface PumpkinClusterOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

function stemSegment(from:THREE.Vector3,to:THREE.Vector3,bottom:number,top:number,seed:number) {
  const vertical=to.clone().sub(from);
  const middle=from.clone().lerp(to,.5);
  const indexed=new THREE.CylinderGeometry(top,bottom,vertical.length()+.021,4,1);
  const segment=indexed.toNonIndexed();
  indexed.dispose();
  segment.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),vertical.normalize()));
  return paint(segment.translate(...middle.toArray()),'#515630',seed);
}

const AROUND=16;
const TAU=2*Math.PI;
const FACES=[0,.09,.18,.306,.426,.558,.677,.784];
const WIDTH=[.19,.359,.470,.509,.506,.470,.382,.105];

function rindParts(tone:number) {
  const outline:THREE.Vector3[]=[];
  const colors:THREE.Color[]=[];
  const coordinates:number[]=[];
  const rowFace:Face[][]=[[],[],[]];
  const cuts:Record<Cut,Face[]>={eyes:[],mouth:[]};
  const at=(row:number,column:number)=>row*AROUND+(column+AROUND)%AROUND;
  for(let i=0;i<FACES.length;i++) {
    for(let j=0;j<AROUND;j++) {
      const rays=[0,.23,.438,.67,1.13,1.57,2.18,2.67,Math.PI];
      const theta=j<=8?rays[j]:TAU-rays[AROUND-j];
      const flank=Math.min(j,AROUND-j);
      const facing=Math.max(0,1-flank/3);
      const groove=(1+Math.cos(theta*7+.12*Math.sin(i*.9)))*.5;
      const rib=WIDTH[i]*(.871+.164*groove+.026*Math.sin(theta*3+.45));
      let y=FACES[i];
      if(i===2&&flank<=3) y+=.082*(1-facing)**1.6+(flank===1?.046:0);
      if(i===3&&flank<=3) y+=.073*(1-facing)**1.45;
      const center=-.013*Math.sin(i*.8);
      outline.push(new THREE.Vector3(center+Math.sin(theta)*rib,y,Math.cos(theta)*rib));
      const shade=.60+.39*groove+.125*Math.sin(Math.PI*y/.89)+.063*noise(i*41+j);
      const color=new THREE.Color(i<2?'#993b12':['#cb5311','#b3471a','#e97919'][tone]).multiplyScalar(shade);
      colors.push(color);
      coordinates.push(j/AROUND,y);
    }
  }
  for(let i=0;i<FACES.length-1;i++) {
    for(let j=-AROUND/2;j<AROUND/2;j++) {
      const a=at(i,j), b=at(i,j+1), d=at(i+1,j), e=at(i+1,j+1);
      const eyeFirst=i===4&&(j===-3||j===1);
      const eyeSecond=i===4&&(j===-2||j===2);
      const parts=i<2?0:i<5?1:2;
      if (i===2&&j>=-3&&j<3) cuts.mouth.push([a,b,e],[a,e,d]);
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


export function createStackedPumpkinLanternModel(options:PumpkinClusterOptions={}) {
  const emerald=options.variant==='emerald';
  const root=new THREE.Group();root.name='Light_pumpkin_cluster';
  const frame=new THREE.Group();root.add(frame);
  const rind=new THREE.MeshStandardMaterial({name:'Stacked pumpkin rind and footing',color:'#efd5ae',vertexColors:true,roughness:.90});
  const glow=new THREE.MeshStandardMaterial({name:emerald?'Emerald pumpkin insets':'Amber pumpkin insets',vertexColors:true,
    roughness:.71,emissive:emerald?'#347c1e':'#bd4107',emissiveIntensity:emerald?.18:.17});
  rind.wireframe=glow.wireframe=options.wireframe??false;
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;
    frame.add(part);nodes[id]=part;return part;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,material:THREE.MeshStandardMaterial) {
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }
  const feet=group('low-cobble-base'),straw=group('straw-nest'),base=group('large-pumpkin');
  const middle=group('middle-pumpkin'),top=group('small-pumpkin'),stems=group('curled-stems');
  const cuts=group('carved-reveals'),eyes=group('eye-insets'),smiles=group('mouth-insets');

  const pen=octagon([[0,0],[0,.735],[.036,.737],[.069,.706],[.069,0]],'#584638',51,8)
    .scale(1.18,1,1.10);
  add(feet,'Low straw and slate earthen footing',pen,rind);
  const stoneColors=['#685d56','#75675f','#5b504a'];
  for(let i=0;i<5;i++) {
    const theta=TAU*(i+.17)/5;
    const stone=new THREE.IcosahedronGeometry(1,0)
       .scale(.248+(i%2)*.060,.123,.222+(i%3)*.019).rotateY(theta+.37)
       .translate(Math.sin(theta)*.831,.091,Math.cos(theta)*.717);
    add(feet,'Around-the-footing cobble',paint(stone,stoneColors[i%3],56+i),rind);
  }
  for(let i=0;i<16;i++) {
    if (i===4||i===8||i===11) continue;
    const angle=TAU*(i+.34)/16;
    const geometry=new THREE.TetrahedronGeometry(1).scale(.029,.015,.249)
      .rotateY(angle+.43).translate(Math.sin(angle)*.727,.116,Math.cos(angle)*.656);
    add(straw,'Low dry straw stalk',paint(geometry,i%2?'#935b27':'#ad7533',63+i),rind);
  }

  const shapes=[
    {node:base,position:[.042,.061,-.022], scale:[1.09,.864,1.06],lean:.008,turn:-.029},
    {node:middle,position:[-.163,.576,.011], scale:[.755,.635,.771],lean:.141,turn:.13},
    {node:top,position:[.117,.927,.014], scale:[.57,.599,.633],lean:-.202,turn:-.14},
  ];
  for(const [index,shape] of shapes.entries()) {
    const transform=(geometry:THREE.BufferGeometry)=>
       geometry.scale(shape.scale[0],shape.scale[1],shape.scale[2]).rotateY(shape.turn).rotateZ(shape.lean)
        .translate(shape.position[0],shape.position[1],shape.position[2]);
    const body=rindParts(index);
    const united=mergeGeometries(body.solids);
    if(!united) throw new Error('Failed to assemble pumpkin shell');
    body.solids.forEach(geometry=>geometry.dispose());
    add(shape.node,'Stack pumpkin rind '+index,transform(united),rind);
    const eye=carvedInset(body.outline,body.cuts.eyes,emerald,true);
    const grin=carvedInset(body.outline,body.cuts.mouth,emerald,false);
    add(cuts,'Eye walls '+index,transform(eye.wall),rind);
    add(cuts,'Smile walls '+index,transform(grin.wall),rind);
    add(eyes,'Triangular recessed eye lamps '+index,transform(eye.panel),glow);
    add(smiles,'Recessed two-tooth smile '+index,transform(grin.panel),glow);
    const sign=index===0?-1:1;
    const xOffset=(index===0?.138:index===1?-.069:.032);
    const from=new THREE.Vector3(xOffset,index===0?.726:.762,0);
    const elbow=new THREE.Vector3(xOffset+sign*.032,.876,.019);
    const to=new THREE.Vector3(xOffset+sign*.113,.929,.034);
    add(stems,'Lower bent olive stalk '+index,transform(stemSegment(from,elbow,.047,.043,78+index)),rind);
    add(stems,'Tapered olive stem tip '+index,transform(stemSegment(elbow,to,.042,.022,84+index)),rind);
  }

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(2.1,1.7,1.9).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const mesh of Object.values(meshes)) {
    mesh.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  }
  for(const node of Object.values(nodes)) {
    const box=new THREE.Box3().setFromObject(node,true);
    const pivot=box.getCenter(new THREE.Vector3());pivot.y=box.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const light=new THREE.Object3D();light.name='StackedPumpkinGlowCenter';
  light.position.set(0,.73,.34);root.add(light);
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
      if(!packed) throw new Error('Could not batch stacked pumpkin materials');
      const mesh=new THREE.Mesh(packed,material);mesh.name=material.name.replaceAll(' ','_');root.add(mesh);
    }
    for(const mesh of Object.values(meshes)) mesh.geometry.dispose();
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{light},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,new THREE.Box3().setFromObject(node,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,[node]])),
    }});
  }
  return root;
}
