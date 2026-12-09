import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface MossyBoulderClusterOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

type StoneShape = {
  x:number;z:number; rx:number;rz:number;height:number;turn:number;lean:number;seed:number;
};

const TAU=Math.PI*2;
const SIDES=20;
const rocks:StoneShape[]=[
  {x:-.570,z:-.266,rx:.840,rz:.825,height:1.5,turn:.07,lean:.133,seed:92},
  {x:.703,z:-.394,rx:.680,rz:.734,height:1.06,turn:.25,lean:-.051,seed:123},
  {x:.350,z:.575,rx:.655,rz:.655,height:.665,turn:.37,lean:.051,seed:157},
];

function noise(seed:number) {
  let mixed=Math.imul(seed^(seed>>>16),0x45d9f3b);
  mixed=Math.imul(mixed^(mixed>>>16),0x45d9f3b);
  return ((mixed^(mixed>>>16))>>>0)/4294967296;
}

function stoneMap(moss:boolean) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d');
  if(!ctx) throw new Error('Could not paint field boulder surface');
  const image=ctx.createImageData(128,128);
  for(let y=0;y<128;y++) {
    for(let x=0;x<128;x++) {
      const blotch=Math.sin(x*.17+2.4*Math.sin(y*.107))*Math.cos(y*.20+1.4*Math.sin(x*.14));
      const grain=Math.cos(x*.67+y*.39)*Math.sin(y*.57-x*.34);
      const stone=Math.abs(Math.sin(x*.24-y*.16+1.36*Math.cos(y*.13)));
      const random=noise(x*29+y*117);
      const lichen=Math.max(0,Math.sin(x*.33+y*.21)*Math.sin(y*.39-x*.62)+.55*blotch-.66);
      const brightness=moss?180+47*blotch+18*grain+28*random:174+25*blotch+11*grain+19*stone+23*random+112*lichen;
      const offset=(y*128+x)*4;
      image.data[offset]=image.data[offset+1]=image.data[offset+2]=brightness;
      image.data[offset+3]=255;
    }
  }
  ctx.putImageData(image,0,0);
  const texture=new THREE.CanvasTexture(canvas);
  texture.name=moss?'Baked olive moss mottling':'Baked weathered granite grain';
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  return texture;
}

function stoneSurface(shape:StoneShape,low:number,high:number,color:string) {
  const rings=[
    [0,0],[0,.754],[.112,.947],[.266,1.018],[.449,.984],
    [.680,.880],[.823,.713],[.954,.417],[1.0,0],
  ];
  const xyz:number[]=[],uv:number[]=[],rgb:number[]=[];
  const tint=new THREE.Color(color);
  function point(row:number,i:number) {
    const [height,radius]=rings[row];
    const side=i%SIDES;
    const angle=TAU*(side+.38*(noise(shape.seed+row*83+side*17)-.5))/SIDES+shape.turn;
    const bump=noise(shape.seed+side*31)*.19+.914;
    const ripple=Math.sin(side*1.84+shape.seed)*.44+.56*Math.sin(angle*3.1+shape.seed);
    const lip=row===5?.154*ripple:row===6?.037*ripple:.049*Math.sin(angle*2.8+row*.29+shape.seed);
    const moundY=height===0||radius===0?height:height+lip;
    return [
      shape.x+Math.sin(angle)*radius*shape.rx*bump+height*height*shape.lean,
      moundY*shape.height,
      shape.z+Math.cos(angle)*radius*shape.rz*bump-height*.084,
    ];
  }
  function put(row:number,index:number,shade:number) {
    const vertex=point(row,index);
    xyz.push(...vertex);uv.push(.503+vertex[0]*.57+.167*vertex[2],.38+vertex[2]*.36+vertex[1]*.51);
    rgb.push(tint.r*shade,tint.g*shade,tint.b*shade);
  }
  for(let row=low;row<=high;row++) {
    for(let i=0;i<SIDES;i++) {
      const shade=.61+.55*noise(shape.seed+row*37+i*169);
      if(rings[row-1][1]>0) {
        put(row-1,i,shade);put(row-1,i+1,shade);put(row,i+1,shade);
      }
      if(rings[row][1]>0) {
        put(row-1,i,shade+.05);put(row,i+1,shade+.05);put(row,i,shade+.05);
      }
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
  geometry.computeVertexNormals();
  return geometry;
}

export function createMossyBoulderClusterModel(options:MossyBoulderClusterOptions={}) {
  const palettes={
    mossy_green:{rock:'#61625f',base:'#545655',moss:'#596020'},
    slate_blue:{rock:'#526473',base:'#43525e',moss:'#416249'},
    dusk_warm:{rock:'#756058',base:'#5f4a42',moss:'#605e2c'},
  };
  const theme=palettes[options.variant as keyof typeof palettes]??palettes.mossy_green;
  const root=new THREE.Group();root.name='Prop_mossy_boulders';
  const frame=new THREE.Group();root.add(frame);
  const stone=new THREE.MeshStandardMaterial({name:'Mottled beveled natural granite',map:stoneMap(false),vertexColors:true,
    roughness:.95,wireframe:options.wireframe??false});
  const moss=new THREE.MeshStandardMaterial({name:'Broad draped moss growth',map:stoneMap(true),vertexColors:true,
    roughness:.97,wireframe:options.wireframe??false});
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function add(id:string,label:string,geometry:THREE.BufferGeometry,material:THREE.MeshStandardMaterial) {
    const node=new THREE.Group();node.name=id;node.userData.componentId=id;nodes[id]=node;frame.add(node);
    const mesh=new THREE.Mesh(geometry,material);mesh.name=label;mesh.userData.componentId=id;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[id]=mesh;node.add(mesh);
  }
  const heights=['high','medium','small'];
  for(const [index,rock] of rocks.entries()) {
    const key=heights[index],name='Boulder '+(index+1);
    add(key+'-basal-facets',name+' closed foot surface segment',stoneSurface(rock,1,2,theme.base),stone);
    add(key+'-granite-face',name+' granite shoulder surface segment',stoneSurface(rock,3,5,theme.rock),stone);
    add(key+'-draped-moss',name+' moss cap surface segment',stoneSurface(rock,6,8,theme.moss),moss);
  }

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(2.8,1.5,2.4).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const mesh of Object.values(meshes)) mesh.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const mount=new THREE.Object3D();mount.name='BoulderGroundPivot';root.add(mount);
  root.updateMatrixWorld(true);
  if(options.mergeForExport) {
    for(const material of [stone,moss]) {
      const pieces=Object.values(meshes).filter(part=>part.material===material)
        .map(mesh=>mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const packed=mergeGeometries(pieces);
      pieces.forEach(geometry=>geometry.dispose());
      if(!packed) throw new Error('Could not batch the boulder group');
      const mesh=new THREE.Mesh(packed,material);mesh.name=material.name.replaceAll(' ','_');root.add(mesh);
    }
    frame.removeFromParent();
    for(const source of Object.values(meshes)) source.geometry.dispose();
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{mount},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,new THREE.Box3().setFromObject(p,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,[p]])),
    }});
  }
  return root;
}
