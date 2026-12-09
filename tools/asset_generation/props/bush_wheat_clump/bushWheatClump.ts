import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface WheatClumpOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;
const GOLDEN = {
  stem: ['#79521c','#8c5d1e','#a16b24'],
  leaf: ['#8c601b','#a97c28','#78591e','#a46f22'],
  kernel: ['#d49320','#bc7920','#e5a935','#cc8924'],
};
const MOONLIT = {
  stem: ['#7b7146','#84774c','#8c7f52'],
  leaf: ['#9d945a','#b2a36c','#817c50','#a49457'],
  kernel: ['#d6be80','#c8aa6b','#e3ce91','#bea06e'],
};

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

function tuftLeaf(root: THREE.Vector3, angle: number, length: number, width: number, tint: string, lift = 1): THREE.BufferGeometry {
  const toward = new THREE.Vector3(Math.cos(angle),0,Math.sin(angle));
  const across = new THREE.Vector3(-toward.z,0,toward.x);
  const points: THREE.Vector3[][] = [];
  const steps = 5;
  for (let i=0;i<=steps;i++) {
    const t=i/steps;
    const bend = length*lift*(0.66*Math.sin(Math.PI*.87*t)+.10*t);
    const center = root.clone().addScaledVector(toward,length*t*(.64+.3*t)/Math.sqrt(lift)).addScaledVector(UP,bend);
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
  return colorize(geometry,tint,.24);
}

function straightStem(radius:number, start:THREE.Vector3,end:THREE.Vector3, tint:string):THREE.BufferGeometry {
  const delta=end.clone().sub(start);
  const source=new THREE.CylinderGeometry(radius*.56,radius,delta.length(),5,1);
  const geometry=source.toNonIndexed();
  source.dispose();
  const align=new THREE.Quaternion().setFromUnitVectors(UP,delta.normalize());
  geometry.applyQuaternion(align).translate(...start.clone().lerp(end,.5).toArray());
  return colorize(geometry,tint,.15);
}

export function createWheatClumpModel(options: WheatClumpOptions={}): THREE.Group {
  const palette = options.variant === 'moonlit' ? MOONLIT : GOLDEN;
  const root=new THREE.Group();
  root.name='Bush_wheat_clump';
  const parts=new THREE.Group();
  parts.name='Wheat clump';
  root.add(parts);
  const foliage=new THREE.MeshStandardMaterial({name:'Cereal stems and leaves', roughness:.91, side:THREE.DoubleSide,vertexColors:true});
  const grain=new THREE.MeshStandardMaterial({name:'Mature grain',roughness:.82,vertexColors:true});
  const nodes:Record<string,THREE.Group>={};
  const meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};

  function part(id:string):THREE.Group{
    const node=new THREE.Group();
    node.name=id;
    node.userData.componentId=id;
    parts.add(node);
    nodes[id]=node;
    return node;
  }
  function add(node:THREE.Group,label:string,geometry:THREE.BufferGeometry,material:THREE.MeshStandardMaterial):void{
    material.wireframe=options.wireframe??false;
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name=label;
    mesh.userData.componentId=node.name;
    mesh.userData.explodeWithParent=true;
    mesh.castShadow=options.castShadow??true;
    mesh.receiveShadow=options.receiveShadow??true;
    node.add(mesh);
    meshes[node.name+':'+label]=mesh;
  }

  const stems=[part('inner-stems'),part('outer-stems')];
  const leaves=[part('lower-leaves'),part('upper-leaves')];
  const ears=[part('central-ears'),part('middle-ears'),part('outer-ears')];
  const tips=part('pointed-awn-tips');
  const collars=part('stem-collars');
  const ringCounts=[3,5,8];
  const radius=[.21,.49,.70];
  const heights=[1.92,1.63,1.38];
  for(let ring=0;ring<ringCounts.length;ring++){
    for(let member=0;member<ringCounts[ring];member++){
      const seed=35+ring*31+member;
      const theta=(member/ringCounts[ring]+ring*.17)*TAU+(noise(seed)-.5)*.51;
      const fan=new THREE.Vector3(Math.cos(theta),0,Math.sin(theta));
      const lateral=new THREE.Vector3(-fan.z,0,fan.x);
      const origin=fan.clone().multiplyScalar(.05+ring*.075);
      const bend=radius[ring]*(.82+.32*noise(seed*9));
      const height=heights[ring]+.28*(noise(seed*14)-.38);
      const neck=fan.clone().multiplyScalar(bend).addScaledVector(UP,height);
      const stalkCurve = new THREE.CatmullRomCurve3([origin,
        origin.clone().lerp(neck,.36).addScaledVector(fan,-.12).addScaledVector(lateral,.04*(noise(seed*4)-.5)),
        neck,
      ]);
      const shaft=new THREE.TubeGeometry(stalkCurve,5,.022+noise(seed)*.009,5,false);
      const stalk=shaft.toNonIndexed();
      shaft.dispose();
      add(stems[ring===0?0:1],'Stalk '+seed,colorize(stalk,palette.stem[seed%3],.19),foliage);

      for(let leaf=0;leaf<3;leaf++){
        const t=leaf===0?.16+.12*noise(seed*8):leaf===1?.34+.14*noise(seed*19):.59+.14*noise(seed*29);
        const branch=stalkCurve.getPointAt(t);
        const yaw=theta+(leaf===0?1:-1)*(.72+noise(seed+leaf*177)*.65);
        const length=(leaf===0?.62:.52)+.22*noise(seed*7+leaf*11);
        const width=(leaf===0?.102:.088)+.047*noise(seed*31+leaf);
        add(leaves[leaf===2?1:0],'Curved blade '+seed+'.'+leaf,tuftLeaf(branch,yaw,length,width,palette.leaf[(seed+leaf)%4]),foliage);
      }

      const plume=stalkCurve.getPointAt(.51+.08*noise(seed*177));
      add(leaves[1],'Rising inner blade '+seed,
        tuftLeaf(plume,theta+1.65,.62+.18*noise(seed*12),.106,palette.leaf[seed%4],1.28),foliage);

      if ((member + ring) % 4 === 0) {
        const stemNode=stalkCurve.getPointAt(.52);
        const direction=stalkCurve.getTangentAt(.52);
        add(collars,'Stalk node '+seed,straightStem(.037,stemNode.clone().addScaledVector(direction,-.015),stemNode.clone().addScaledVector(direction,.016),palette.stem[seed%3]),foliage);
      }

      const axis=new THREE.Vector3(fan.x*(.17+ring*.13),1,fan.z*(.17+ring*.13)).normalize();
      const transverse=new THREE.Vector3().crossVectors(axis,lateral).normalize();
      const grainLength=.37+noise(seed*29)*.13;
      const tip=neck.clone().addScaledVector(axis,grainLength);
      add(ears[ring],'Ear spine '+seed,straightStem(.040,neck,tip,palette.kernel[seed%4]),grain);
      for(let row=0;row<5;row++){
        const progress=row/5;
        const center=neck.clone().lerp(tip,.16+progress*.84);
        for(const sign of [-1,1]){
          const angle=theta*.7+row*.72+(sign<0?Math.PI:0);
          const spread=lateral.clone().multiplyScalar(Math.cos(angle)).addScaledVector(transverse,Math.sin(angle));
          const girth=.070*(1-progress*.39);
          const kernel=new THREE.IcosahedronGeometry(1,0);
          const directions=kernel.getAttribute('position');
          kernel.setAttribute('normal', directions.clone());
          kernel.scale(girth,.10*(1-progress*.39),girth*.88);
          const quaternion=new THREE.Quaternion().setFromUnitVectors(UP,axis.clone().addScaledVector(spread,.37-progress*.14).normalize());
          kernel.applyQuaternion(quaternion).translate(...center.clone().addScaledVector(spread,.045*(1-progress*.55)).toArray());
          add(ears[ring],'Grain '+seed+'.'+row+'.'+sign,colorize(kernel,palette.kernel[(row+seed+(sign>0?1:0))%4],.18),grain);
        }
      }
      add(tips,'Terminal awn '+seed,straightStem(.018,tip.clone().addScaledVector(axis,-.027),tip.clone().addScaledVector(axis,.077),palette.kernel[(seed+2)%4]),grain);
    }
  }

  for (const node of Object.values(nodes)) {
    const bounds=new THREE.Box3().setFromObject(node,true);
    const pivot=bounds.getCenter(new THREE.Vector3());
    pivot.y=bounds.min.y;
    node.position.copy(pivot);
    node.children.forEach((child)=>child.position.sub(pivot));
  }
  const box=new THREE.Box3().setFromObject(parts,true);
  const scale=new THREE.Vector3(1.8,2.4,1.8).divide(box.getSize(new THREE.Vector3()));
  const center=box.getCenter(new THREE.Vector3());
  parts.scale.copy(scale);
  parts.position.set(-center.x*scale.x,-box.min.y*scale.y,-center.z*scale.z);
  root.updateMatrixWorld(true);
  const socket=new THREE.Object3D();
  socket.name='wheat-footprint';
  root.add(socket);
  if(options.mergeForExport){
    const batches=new Map<THREE.MeshStandardMaterial,THREE.BufferGeometry[]>();
    Object.values(meshes).forEach((mesh)=>{
      const batch=batches.get(mesh.material)??[];
      batch.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      batches.set(mesh.material,batch);
    });
    parts.removeFromParent();
    for(const [material,batch] of batches){
      const geometry=mergeGeometries(batch);
      batch.forEach((item)=>item.dispose());
      if(!geometry) throw new Error('Cannot batch wheat '+material.name);
      const mesh=new THREE.Mesh(geometry,material);
      mesh.name=root.name+'_'+material.name.replaceAll(' ','_');
      root.add(mesh);
    }
    Object.values(meshes).forEach((mesh)=>mesh.geometry.dispose());
  }else{
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{footprint:socket},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,new THREE.Box3().setFromObject(node,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,[node]])),
    }});
  }
  return root;
}

