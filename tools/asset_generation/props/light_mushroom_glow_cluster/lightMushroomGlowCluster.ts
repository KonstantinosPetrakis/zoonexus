import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface GlowMushroomClusterOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

type Profile = ReadonlyArray<readonly [height:number, radius:number, lean:number]>;
type SurfaceVertex = readonly [x:number,y:number,z:number];

const TAU=2*Math.PI;
const caps=[
  {x:.017,z:-.115,stemY:.126,edgeY:.824,rad:.395,height:.256,lean:.099,slant:.335,zRatio:.765,seed:123},
  {x:-.485,z:-.065,stemY:.036,edgeY:.571,rad:.243,height:.138,lean:.077,slant:.314,zRatio:.816,seed:156},
  {x:.483,z:-.142,stemY:.078,edgeY:.633,rad:.250,height:.147,lean:.076,slant:.342,zRatio:.817,seed:183},
  {x:-.273,z:.329,stemY:.153,edgeY:.413,rad:.180,height:.096,lean:-.017,slant:.266,zRatio:.836,seed:217},
  {x:.282,z:.268,stemY:.140,edgeY:.495,rad:.166,height:.114,lean:.059,slant:.294,zRatio:.833,seed:243},
] as const;

function random(seed:number) {
  let value=Math.imul(seed^(seed>>>16),0x45d9f3b);
  value=Math.imul(value^(value>>>16),0x45d9f3b);
  return ((value^(value>>>16))>>>0)/4294967296;
}

function paintFreckles(ctx:CanvasRenderingContext2D,fill:string) {
  for(let i=0;i<13;i++) {
    const angle=TAU*(i*.618+.22);
    const radius=6+30*(.15+random(i*65)*.85);
    const x=49+Math.cos(angle)*radius,z=67+Math.sin(angle)*radius;
    const size=1.7+4.2*random(i*29+51);
    ctx.fillStyle=fill;
    ctx.beginPath();
    for(let side=0;side<6;side++) {
      const t=side*TAU/6;
      const r=size*(.81+.39*random(i*31+side));
      const px=x+Math.cos(t)*r,pz=z+Math.sin(t)*r*.81;
      if(side===0) ctx.moveTo(px,pz);
      else ctx.lineTo(px,pz);
    }
    ctx.closePath();ctx.fill();
  }
}

function lightMap(rim:string,spots:string) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d');
  if(!ctx) throw new Error('Could not render the mushroom light map');
  ctx.fillStyle='#000000';ctx.fillRect(0,0,128,128);
  ctx.fillStyle=rim;ctx.fillRect(102,7,23,23);
  paintFreckles(ctx,spots);
  const texture=new THREE.CanvasTexture(canvas);
  texture.name='Mushroom rim and freckle emission atlas';
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}


function surfaceMap() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d');
  if(!ctx) throw new Error('Could not build mushroom surface patterns');
  const image=ctx.createImageData(128,128);
  for(let y=0;y<128;y++) {
    for(let x=0;x<128;x++) {
      const swirl=Math.sin(x*.14+Math.sin(y*.24)*.83);
      const wide=Math.sin(x*.46+y*.24+swirl)*Math.cos(y*.29-x*.37);
      const narrow=Math.max(0,Math.cos(x*.18+y*.41+swirl*.65))**10;
      const tone=x<100?238+13*wide+3*random(x+y*128):220+21*wide-29*narrow+15*random(x+y*128);
      const offset=(x+y*128)*4;
      for(let channel=0;channel<3;channel++) image.data[offset+channel]=tone;
      image.data[offset+3]=255;
    }
  }
  ctx.putImageData(image,0,0);
  paintFreckles(ctx,'#272727');
  const texture=new THREE.CanvasTexture(canvas);texture.name='Hand-painted bark and mushroom mottling';
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}

function revolve(profile:Profile,sides:number,hue:string,seed:number,
  shape:(height:number,radius:number,lean:number,angle:number,side:number)=>SurfaceVertex) {
  const vertices:number[]=[],uv:number[]=[],colors:number[]=[];
  const base=new THREE.Color(hue);
  function vertex(row:number,index:number,shade:number) {
    const [h,r,lean]=profile[row];
    const side=index%sides;
    const point=shape(h,r,lean,TAU*side/sides,side);
    vertices.push(...point);uv.push(.90,.10);
    colors.push(base.r*shade,base.g*shade,base.b*shade);
  }
  for(let row=1;row<profile.length;row++) {
    for(let side=0;side<sides;side++) {
      const shade=.79+.27*random(seed+side*11+row*23);
      if(profile[row-1][1]>0) {
        vertex(row-1,side,shade);vertex(row-1,side+1,shade);vertex(row,side+1,shade);
      }
      if(profile[row][1]>0) {
        vertex(row-1,side,shade);vertex(row,side+1,shade);vertex(row,side,shade);
      }
    }
  }
  const geom=new THREE.BufferGeometry();
  geom.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  geom.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geom.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geom.computeVertexNormals();
  return geom;
}

function openSlice(geometry:THREE.BufferGeometry,from:number,to:number) {
  const part=new THREE.BufferGeometry();
  for(const key of ['position','uv','color','normal']) {
    const attr=geometry.getAttribute(key);
    part.setAttribute(key,new THREE.Float32BufferAttribute(attr.array.slice(from*3*attr.itemSize,to*3*attr.itemSize),attr.itemSize));
  }
  return part;
}

function mossPatch(x:number,y:number,z:number,rx:number,rz:number,seed:number) {
  return revolve([[-.01,0,0],[-.007,1,0],[.025,.48,0],[.028,0,0]],6,'#515819',seed,
    (h,r,_,angle,side)=>{
      const rough=.84+.25*random(seed+side*37);
      return [x+Math.sin(angle)*r*rx*rough,y+h+Math.cos(angle)*r*.012,z+Math.cos(angle)*r*rz*rough];
    });
}

export function createGlowMushroomClusterModel(options:GlowMushroomClusterOptions={}) {
  const themes={
    aqua_emerald:{cap:'#155155',under:'#344321',rim:'#186653',emit:'#096447',dots:'#c4f339'},
    cyan_blue:{cap:'#1a406c',under:'#2d3d55',rim:'#4293b8',emit:'#225c80',dots:'#73d0f2'},
    violet_pink:{cap:'#49265d',under:'#392948',rim:'#a25cba',emit:'#78398b',dots:'#f3adcc'},
  };
  const theme=themes[options.variant as keyof typeof themes]??themes.aqua_emerald;
  const root=new THREE.Group();root.name='Light_mushroom_glow_cluster';
  const frame=new THREE.Group();root.add(frame);
  const finish=new THREE.MeshStandardMaterial({name:'Opaque mossy bark and glowing mushroom caps',
    map:surfaceMap(),vertexColors:true,roughness:.92,wireframe:options.wireframe??false,
    emissive:'#ffffff',emissiveMap:lightMap(theme.emit,theme.dots),emissiveIntensity:.98});
  const capFinish=finish.clone();capFinish.name='Glowing mushroom crowns';capFinish.toneMapped=false;
  capFinish.emissiveIntensity=.86;
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,name:string,geom:THREE.BufferGeometry) {
    if(node===bark||node===moss) {
      const coords=geom.getAttribute('position');
      const uv=geom.getAttribute('uv');
      for(let i=0;i<coords.count;i++) {
        const s=coords.getX(i)*1.93+coords.getY(i)*.61+2;
        const t=coords.getZ(i)*1.79-coords.getX(i)*.31+2;
        uv.setXY(i,.811+.171*(s%1),.018+.698*(t%1));
      }
    }
    const mat=node===hero||node===smaller||node===spots?capFinish:finish;
    const mesh=new THREE.Mesh(geom,mat);mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }
  const bark=group('broken-bark-mound'),moss=group('olive-moss-mats');
  const central=group('hero-central-stem'),outer=group('sibling-stalks');
  const hero=group('hero-dome'),smaller=group('outer-domes'),gills=group('dark-radial-gills');
  const rims=group('glowing-teal-rims'),spots=group('green-glow-freckles');

  add(bark,'Shallow radially fractured bark mound',revolve([
    [0,0,0],[0,.90,0],[.024,1,0],[.113,.851,0],[.168,.620,0],[.182,.315,0],[.183,0,0],
  ],12,'#46301f',25,(h,r,_,angle,side)=>{
    const scallop=.78+.26*random(side*37+17);
    return [Math.sin(angle)*.779*r*scallop,h+Math.sin(angle*2)*Math.min(.052,h*.32)*r,zMound(angle,r*scallop)];
  }));
  function zMound(angle:number,r:number) { return Math.cos(angle)*.69*r; }

  for(const [x,y,z,rx,rz,seed] of [[0,.174,.10,.35,.37,30],[-.343,.131,.266,.273,.241,37],
    [.30,.130,.302,.262,.253,45],[.05,.103,.481,.24,.163,58],[-.345,.151,-.151,.271,.292,66],
    [.338,.110,-.191,.231,.24,89],[.018,.139,-.31,.24,.199,98]] as const) {
    add(moss,'Carved polygon mat of green moss',mossPatch(x,y,z,rx,rz,seed));
  }

  for(const [index,cap] of caps.entries()) {
    const {x,z,rad,height,edgeY,stemY,lean,slant,zRatio,seed}=cap;
    const stemHeight=edgeY-stemY;
    const stemWidth=rad*(index===0?.364:.409);
    const stalk=revolve([[stemY,0,0],[stemY,stemWidth,-lean*.42],[stemY+stemHeight*.30,stemWidth*.77,-lean],
      [stemY+stemHeight*.58,stemWidth*.68,-lean*.73],
      [edgeY-.076,stemWidth*.68,.007+lean*.14],[edgeY-.031,stemWidth*.82,lean*.48],[edgeY-.031,0,lean*.48]],
    6,'#9d8a6d',seed,(h,r,bend,angle,side)=>{
      const span=1+.12*random(seed+side*41);
      return [x+bend+Math.sin(angle)*r*span,h,z+Math.cos(angle)*r*span];
    });
    add(index===0?central:outer,'Root-to-cap stalk '+(index+1),stalk);

    const pointsFrom=(h:number,r:number,_lean:number,angle:number,side:number):SurfaceVertex=>{
      const wobble=.92+.136*random(seed+side*15);
      const rx=r*Math.sin(angle)*wobble,rz=r*Math.cos(angle)*zRatio*wobble;
      return [x+lean*.48+rx,edgeY+h+slant*rz+.052*rx*Math.sin(seed)+(.019*Math.sin(angle*3))*r/rad,z+rz];
    };
    const sides=10;
    const contour:Profile=[[-.050,0,0],[-.052,rad*.30,0],[-.035,rad*.96,0],[-.006,rad,0],
      [.028,rad*.98,0],[height*.60,rad*.69,0],[height*.91,rad*.31,0],[height,0,0]];
    const solid=revolve(contour,sides,theme.cap,seed,pointsFrom);
    const underside=openSlice(solid,0,sides*5);
    const undersideColor=underside.getAttribute('color'),underColor=new THREE.Color(theme.under);
    for(let i=0;i<undersideColor.count;i++) {
      const dark=(Math.floor(i/3)%4<2?.60:.94);
      undersideColor.setXYZ(i,underColor.r*dark,underColor.g*dark,underColor.b*dark);
    }
    add(gills,'Carved gill fan '+(index+1),underside);
    const collar=openSlice(solid,sides*5,sides*7);
    const rimColor=collar.getAttribute('color'),rimShade=new THREE.Color(theme.rim),rimUV=collar.getAttribute('uv');
    for(let i=0;i<rimColor.count;i++) {
      const shift=.84+.20*random(seed+Math.floor(i/6));
      rimColor.setXYZ(i,rimShade.r*shift,rimShade.g*shift,rimShade.b*shift);rimUV.setXY(i,.88,.86);
    }
    add(rims,'Glowing lip '+(index+1),collar);
    const crown=openSlice(solid,sides*7,sides*10);

    const dotted=openSlice(solid,sides*10,sides*12);
    for(const part of [crown,dotted]) {
      const uv=part.getAttribute('uv'),positions=part.getAttribute('position');
      for(let i=0;i<uv.count;i++) {
        const px=(positions.getX(i)-x-lean*.48)/rad,pz=(positions.getZ(i)-z)/(rad*zRatio);
        const angle=index*.86;
        uv.setXY(i,.385+.335*(px*Math.cos(angle)+pz*Math.sin(angle)),
          .484+.333*(pz*Math.cos(angle)-px*Math.sin(angle)));
      }
    }
    add(index===0?hero:smaller,'Sculpted domed facet '+(index+1),crown);
    add(spots,'Glowing speckled cap face '+(index+1),dotted);
    solid.dispose();
  }
  const bounds=new THREE.Box3().setFromObject(frame,true);
  const center=bounds.getCenter(new THREE.Vector3());
  const size=new THREE.Vector3(1.5,1.1,1.4).divide(bounds.getSize(new THREE.Vector3()));
  for(const piece of Object.values(meshes)) piece.geometry
    .translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);
    node.children.forEach(child=>child.position.sub(pivot));
  }
  const origin=new THREE.Object3D();origin.name='MushroomClusterOrigin';root.add(origin);
  root.updateMatrixWorld(true);
  if(options.mergeForExport) {
    for(const material of [finish,capFinish]) {
      const batch=Object.values(meshes).filter(mesh=>mesh.material===material)
        .map(mesh=>mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const packed=mergeGeometries(batch);
      batch.forEach(geometry=>geometry.dispose());
      if(!packed) throw new Error('Could not merge mushroom material '+material.name);
      const mesh=new THREE.Mesh(packed,material);mesh.name=material.name.replaceAll(' ','_');root.add(mesh);
    }
    frame.removeFromParent();
    for(const source of Object.values(meshes)) source.geometry.dispose();
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{origin},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,new THREE.Box3().setFromObject(p,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,[p]])),
    }});
  }
  return root;
}
