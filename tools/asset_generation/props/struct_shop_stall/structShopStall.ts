import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface MarketStallOptions {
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
  const size = 256;
  panel.width = panel.height = size;
  const context = panel.getContext('2d');
  if (!context) throw new Error('Could not build cedar grain');
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const wave = u + 0.012 * Math.sin(v * 10 + u * 25) + 0.004 * Math.sin(v * 26 + u * 90);
      const scar = Math.max(0, Math.sin(wave * 85)) ** 18;
      const knotDistance = Math.hypot((u - 0.39) * 16, (v - 0.56) * 8);
      const grain = 218 + 15 * Math.sin(wave * 134) + 8 * Math.sin(wave * 305)
        - 23 * scar - Math.exp(-knotDistance * knotDistance) * (24 - 11 * Math.sin(knotDistance * 34))
        + noise(x + y * size) * 9;
      const offset = (y * size + x) * 4;
      image.data[offset] = grain;
      image.data[offset + 1] = grain;
      image.data[offset + 2] = grain;
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(panel);
  texture.name = 'Procedural end-to-end cedar grain';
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

function block(width: number, height: number, depth: number, desiredBevel: number, hue: string, seed: number): THREE.BufferGeometry {
  const bevel = Math.min(desiredBevel, width * 0.20, height * 0.20, depth * 0.20);
  const halfWidth = width / 2 - bevel;
  const halfHeight = height / 2 - bevel;
  const profile = new THREE.Shape();
  profile.moveTo(-halfWidth, -halfHeight);
  profile.lineTo(halfWidth, -halfHeight);
  profile.lineTo(halfWidth, halfHeight);
  profile.lineTo(-halfWidth, halfHeight);
  profile.closePath();
  const thickness = depth - bevel * 2;
  const geometry = new THREE.ExtrudeGeometry(profile, {
    depth: thickness, bevelEnabled: true, bevelThickness: bevel,
    bevelSize: bevel, bevelSegments: 1, steps: 1, curveSegments: 1,
  });
  geometry.translate(0, 0, -thickness / 2);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.75 + noise(seed * 19), uv.getY(i) * 0.75 + noise(seed * 11));
  geometry.clearGroups();
  return paint(geometry, hue, seed);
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

function line(from: THREE.Vector3, to: THREE.Vector3, radius: number, color: string, seed: number) {
  const axis = to.clone().sub(from);
  const center = from.clone().lerp(to, .5);
  const indexed = new THREE.CylinderGeometry(radius, radius, axis.length(), 5, 1);
  const shape = indexed.toNonIndexed();
  indexed.dispose();
  const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize());
  shape.applyQuaternion(rotation).translate(center.x, center.y, center.z);
  return paint(shape, color, seed);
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


const TAU = 2*Math.PI;

function canopyHeight(t:number) {
  return 3.26+.85*Math.sin(t*Math.PI)**.70;
}

function linenTexture() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=128;
  const context=canvas.getContext('2d');
  if(!context) throw new Error('Could not build shop canvas weave');
  const image=context.createImageData(128,128);
  for(let y=0;y<128;y++) {
    for(let x=0;x<128;x++) {
      const shade=223+10*Math.sin(x*2.29)+11*Math.sin(y*2.08)+9*noise(x+y*128);
      const index=(x+y*128)*4;
      image.data.set([shade,shade,shade,255],index);
    }
  }
  context.putImageData(image,0,0);
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.name='Heavy woven camp canvas';
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  return texture;
}

function canopyStrip(x0:number,x1:number,color:string,seed:number) {
  const across=3, depth=12;
  const points:number[]=[],uv:number[]=[];
  function sample(xStep:number,zStep:number,bottom:boolean) {
    const fx=xStep/across, fz=zStep/depth;
    const x=THREE.MathUtils.lerp(x0,x1,fx);
    const z=THREE.MathUtils.lerp(-1.99,1.99,fz);
    const fringe=.133*Math.sin(fx*Math.PI)*Math.abs(2*fz-1)**16;
    const height=canopyHeight(fz)-fringe-(bottom?.042:0);
    points.push(x,height,z);
    uv.push(x*.8,fz*3);
  }
  for(let u=0;u<across;u++) {
    for(let v=0;v<depth;v++) {
      sample(u,v,false); sample(u,v+1,false); sample(u+1,v,false);
      sample(u+1,v,false); sample(u,v+1,false); sample(u+1,v+1,false);
      sample(u,v,true); sample(u+1,v,true); sample(u,v+1,true);
      sample(u+1,v,true); sample(u+1,v+1,true); sample(u,v+1,true);
    }
  }
  for(let v=0;v<depth;v++) {
    sample(0,v,false); sample(0,v,true); sample(0,v+1,false);
    sample(0,v+1,false); sample(0,v,true); sample(0,v+1,true);
    sample(across,v,false); sample(across,v+1,false); sample(across,v,true);
    sample(across,v+1,false); sample(across,v+1,true); sample(across,v,true);
  }
  for(let u=0;u<across;u++) {
    sample(u,0,false); sample(u+1,0,false); sample(u,0,true);
    sample(u+1,0,false); sample(u+1,0,true); sample(u,0,true);
    sample(u,depth,false); sample(u,depth,true); sample(u+1,depth,false);
    sample(u+1,depth,false); sample(u,depth,true); sample(u+1,depth,true);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.computeVertexNormals();
  return paint(geo,color,seed);
}

export function createMarketStallModel(options: MarketStallOptions = {}): THREE.Group {
  const red=options.variant==='red';
  const root=new THREE.Group(); root.name='Struct_shop_stall';
  const frame=new THREE.Group(); root.add(frame);
  const grain=grainTexture();
  grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  const oak=new THREE.MeshStandardMaterial({name:'Weathered reddish oak',map:grain,vertexColors:true,color:'#d6a884',roughness:.83});
  const metal=new THREE.MeshStandardMaterial({name:'Iron and hammered brass',vertexColors:true,roughness:.57,metalness:.39});
  const cloth=new THREE.MeshStandardMaterial({name:red?'Crimson and ivory woven canopy':'Blue and ivory woven canopy',
    map:linenTexture(),vertexColors:true,roughness:.93});
  const bottles=new THREE.MeshStandardMaterial({name:'Pigmented glazed potion glass',vertexColors:true,roughness:.31,metalness:.16});
  const lamp=new THREE.MeshStandardMaterial({name:'Honey lantern mantle',color:'#ff822f',vertexColors:true,roughness:.61,
    emissive:'#d55b04',emissiveIntensity:.56});
  for(const material of [oak,metal,cloth,bottles,lamp]) material.wireframe=options.wireframe??false;

  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const node=new THREE.Group();
    node.name=id; node.userData.componentId=id;
    frame.add(node); nodes[id]=node;
    return node;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,material:THREE.MeshStandardMaterial) {
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name=name; mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false; mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;
    node.add(mesh);
  }
  function plank(node:THREE.Group,name:string,x:number,y:number,z:number,w:number,h:number,d:number,color:string,seed:number) {
    add(node,name,block(w,h,d,.026,color,seed).translate(x,y,z),oak);
  }

  const deck=group('wagon-deck'), wheels=group('wagon-wheels'), running=group('iron-running-gear');
  const uprights=group('long-uprights'), hull=group('front-counter'), shelves=group('back-shelves');
  const crate=group('side-crates'), roof=group('striped-roof'), ribs=group('canopy-ribs');
  const stock=group('market-stock'), pendant=group('hanging-lantern');

  for(let i=0;i<10;i++) plank(deck,'Wagon platform board',(i-4.5)*.495,1.055,0,.479,.19,2.78,i%2?'#75472e':'#714228',17+i);
  for(const sign of [-1,1]) {
    plank(deck,'Straight deep wagon rail',0,.945,sign*1.40,5.06,.28,.20,'#6f442c',24+sign);
    plank(deck,'Cross rail under the wagon front',sign*2.37,.93,0,.28,.26,2.77,'#633b24',26+sign);
  }
  for(const x of [-1.62,1.62]) {
    const axle=new THREE.CylinderGeometry(.117,.117,3.12,10,1);
    const axleGeometry=paint(axle.toNonIndexed().rotateX(Math.PI/2).translate(x,.65,0),'#47434a',34);
    axle.dispose();
    add(running,'Dark wagon axle',axleGeometry,metal);
    for(const side of [-1,1]) {
      const z=side*1.45;
      add(wheels,'Segmented oak wheel tire',octagon([[-.081,.48],[-.081,.596],[-.052,.622],[.058,.622],
        [.086,.596],[.086,.48],[-.081,.48]],'#71432b',42,16).rotateX(Math.PI/2).translate(x,.64,z),oak);
      add(running,'Dark forged hoop on the wagon wheel',
        octagon([[-.091,.572],[-.091,.618],[-.060,.641],[.072,.641],[.097,.616],[.097,.572],[-.091,.572]],'#514441',55,16)
          .rotateX(Math.PI/2).translate(x,.64,z),metal);
      add(wheels,'Wooden wheel nave',octagon([[-.11,0],[-.11,.144],[-.064,.174],[.075,.174],[.12,.145],[.12,0]],
        '#87512a',62,12).rotateX(Math.PI/2).translate(x,.64,z),oak);
      const gold=octagon([[-.10,0],[-.10,.08],[-.061,.103],[.052,.101],[.085,.081],[.085,0]],
        '#b28242',75,10).rotateX(Math.PI/2).translate(x,.64,z+side*.108);
      add(running,'Brass wheel pin and dome',gold,metal);
      for(let i=0;i<8;i++) {
        const a=TAU*i/8;
        const spoke=block(.115,.439,.104,.024,i%2?'#8d542c':'#77482b',90+i)
          .translate(0,.321,0).rotateZ(a).translate(x,.64,z);
        add(wheels,'Strong hewn radial wheel spoke',spoke,oak);
        const rivetCenter=new THREE.Vector3(x-.595*Math.sin(a),.64+.595*Math.cos(a),z+side*.102);
        add(running,'Rim rivet',paint(new THREE.IcosahedronGeometry(.024,0),'#947f6d',104+i)
          .translate(...rivetCenter.toArray()),metal);
      }
    }
  }

  for(const x of [-1.83,1.83]) {
    for(const side of [-1,1]) {
      plank(uprights,'Structural canopy post',x,2.14,side*1.20,.19,2.26,.21,'#9a5f37',123+side);
      for(const y of [1.22,2.87]) {
        const joint=block(.258,.234,.257,.018,'#84633b',141).translate(x,y,side*1.20);
        add(running,'Hammered bronze post collar',joint,metal);
      }
    }
  }
  for(const z of [-1.21,1.21]) plank(uprights,'Continuous top wooden shade rail',0,3.25,z,4.03,.157,.18,'#7e4a29',149);
  for(const x of [-1.82,1.82]) {
    const y=3.252;
    const brace=block(.142,.692,.179,.025,'#80502d',155)
      .rotateZ(x<0?-.72:.72).translate(x*.90,y-.27,1.23);
    add(uprights,'Corner gusset under canopy',brace,oak);
  }
  for(let i=0;i<14;i++) {
    const x=(i-6.5)*.257;
    plank(hull,'Slat on counter face',x,1.43,1.256,.24,.575,.137,i%2?'#8a502d':'#784328',173+i);
    plank(shelves,'Display backboard',x,2.15,-.985,.249,2.13,.125,i%2?'#624025':'#51321e',186+i);
  }
  plank(hull,'Market serving counter board',0,1.755,1.323,3.66,.16,.552,'#a46739',205);
  plank(hull,'Dark lower counter sill',0,1.135,1.335,3.65,.158,.14,'#77472c',219);
  for(const y of [2.04,2.66]) plank(shelves,'Aged two-tier display shelf',0,y,-.606,3.49,.12,.77,'#885437',221+Math.round(y*13));
  for(const side of [-1,1]) {
    const x=side*2.17;
    plank(crate,'End box shelf foot',x,1.205,.45,.72,.16,1.02,'#7e5033',245);
    plank(crate,'Thick box body',x,1.498,.448,.68,.54,.72,'#805333',262);
    plank(crate,'Fitted lid on crate',x,1.795,.448,.75,.095,.77,'#9b6440',268);
    for(const z of [.843,.055]) {
      for(const sign of [-1,1]) {
        const brace=block(.083,.654,.074,.016,'#a1673d',274+sign).rotateZ(Math.PI*.24*sign).translate(x,1.48,z);
        add(crate,'Box diagonal brace',brace,oak);
      }
    }
  }

  const shades=red?['#953054','#cdb896']:['#245c88','#d0b895'];
  const strips=8;
  for(let i=0;i<strips;i++) {
    const x0=-2.69+i*5.38/strips, x1=x0+5.38/strips;
    add(roof,'Barrel-shaped alternating cloth stripe '+i,canopyStrip(x0,x1,shades[i%2],311+i),cloth);
    for(const side of [-1,1]) {
      const edge=Array.from({length:6},(_,j)=>{
        const t=j/5;
        return new THREE.Vector3(THREE.MathUtils.lerp(x0,x1,t),3.245-.133*Math.sin(t*Math.PI),side*1.999);
      });
      add(roof,'Hem on the curved front and rear valance',roundSweep(edge,5,.014,4,'#d7c4a2',331+i),cloth);
    }
  }
  for(const x of [-2.00,-.69,.654,1.988]) {
    const path=Array.from({length:17},(_,i)=>{
      const t=i/16;
      return new THREE.Vector3(x,canopyHeight(t)+.052,THREE.MathUtils.lerp(-1.99,1.99,t));
    });
    add(ribs,'Bent external canopy hoop',roundSweep(path,16,.050,5,'#875234',362),oak);
    for(const side of [-1,1]) {
      const plate=block(.14,.171,.068,.015,'#aa7937',370).translate(x,3.208,side*2.001);
      add(running,'Awning hoop brass end cap',plate,metal);
    }
  }

  const hues=['#104f60','#8a4ca2','#ad382b','#688b2d','#c78b2d'];
  for(let i=0;i<5;i++) {
    const x=(i-2)*.602, z=1.33;
    const h=i===1?.49:.333, y=1.837+h*.48;
    if(i===0) {
      add(stock,'Square sapphire potion bottle',block(.431,.391,.348,.075,hues[i],400+i).translate(x,2.024,z),bottles);
    } else {
      const bulb=new THREE.IcosahedronGeometry(1,1);
      bulb.setAttribute('normal',bulb.getAttribute('position').clone());
      add(stock,'Round colored potion vessel',paint(bulb.scale(.215,h*.72,.168).translate(x,y+.094,z),hues[i],408+i),bottles);
    }
    const crown=i===1?2.47:2.24;
    const neck=octagon([[crown-.095,0],[crown-.095,.074],[crown+.090,.074],[crown+.09,0]],hues[i],420+i,10);
    add(stock,'Heavy potion bottle neck',neck.translate(x,0,z),bottles);
    add(stock,'Bright rim at bottle mouth',octagon([[crown+.047,.059],[crown+.047,.092],[crown+.072,.095],
      [crown+.095,.084],[crown+.095,.059],[crown+.047,.059]],'#cba87b',435+i,10).translate(x,0,z),bottles);
    add(stock,'Warm carved cork',octagon([[crown+.075,0],[crown+.075,.060],[crown+.182,.065],[crown+.182,0]],
      '#c19358',445+i,8).translate(x,0,z),bottles);
  }
  for(let i=0;i<6;i++) {
    const x=(i-2.5)*.49,y=i%2?2.83:2.20;
    const prop=paint(new THREE.IcosahedronGeometry(1,0).scale(.156,.154,.114).translate(x,y,-.54),
       i%2?'#aa906b':'#635b43',465+i);
    add(stock,'Small dry goods crock on the shelf',prop,bottles);
  }

  for(const [x,y] of [[-1.13,2.24],[.78,2.85],[1.33,2.82]]) {
    plank(shelves,'Fitted merchant crate on the shelf',x,y,-.543,.405,.25,.35,'#765032',486);
    plank(shelves,'Beveled little storage chest lid',x,y+.136,-.543,.421,.065,.365,'#885939',487);
  }
  const lx=-2.15,lz=1.56;
  add(pendant,'Hanging black lantern hook',line(new THREE.Vector3(lx,3.21,lz),
    new THREE.Vector3(lx,2.88,lz),.027,'#4e4340',494),metal);
  add(pendant,'Glowing amber glass in lantern',octagon([[2.34,0],[2.34,.113],[2.48,.171],[2.695,.154],[2.74,.103],[2.74,0]],
    '#eca53d',500,8).translate(lx,0,lz),lamp);
  add(pendant,'Raised iron bottom lantern cap',octagon([[2.286,0],[2.286,.135],[2.32,.173],[2.371,.172],
    [2.392,.147],[2.392,0]],'#6a5137',522,12).translate(lx,0,lz),metal);
  add(pendant,'Old bronze lantern hood',octagon([[2.70,0],[2.70,.18],[2.744,.18],[2.795,.109],
    [2.858,.053],[2.858,0]],'#6f5940',528,12).translate(lx,0,lz),metal);
  for(let i=0;i<6;i++) {
    const angle=TAU*i/6;
    const from=new THREE.Vector3(lx+.12*Math.sin(angle),2.36,lz+.12*Math.cos(angle));
    const to=new THREE.Vector3(lx+.164*Math.sin(angle+.48),2.71,lz+.164*Math.cos(angle+.48));
    add(pendant,'Wrought lantern side brace',line(from,to,.020,'#7c5f39',536+i),metal);
  }

  const valid=new THREE.Box3().setFromObject(frame,true);
  const center=valid.getCenter(new THREE.Vector3());
  const scale=new THREE.Vector3(5.5,4.2,4.0).divide(valid.getSize(new THREE.Vector3()));
  for(const mesh of Object.values(meshes)) {
    mesh.geometry.translate(-center.x,-valid.min.y,-center.z).scale(scale.x,scale.y,scale.z);
  }
  for(const node of Object.values(nodes)) {
    const box=new THREE.Box3().setFromObject(node,true);
    const pivot=box.getCenter(new THREE.Vector3());
    pivot.y=box.min.y;
    node.position.copy(pivot);
    node.children.forEach(child=>child.position.sub(pivot));
  }
  const counter=new THREE.Object3D(); counter.name='MarketCounterFront';
  counter.position.set(0,1.75,1.62);
  root.add(counter);
  root.updateMatrixWorld(true);
  if(options.mergeForExport) {
    const batches=new Map<THREE.MeshStandardMaterial,THREE.BufferGeometry[]>();
    for(const mesh of Object.values(meshes)) {
      const batch=batches.get(mesh.material)??[];
      batch.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      batches.set(mesh.material,batch);
    }
    frame.removeFromParent();
    for(const [material,batch] of batches) {
      const packed=mergeGeometries(batch);
      batch.forEach(geometry=>geometry.dispose());
      if(!packed) throw new Error('Could not batch shop stall material '+material.name);
      const mesh=new THREE.Mesh(packed,material);
      mesh.name=material.name.replaceAll(' ','_');
      root.add(mesh);
    }
    for(const mesh of Object.values(meshes)) mesh.geometry.dispose();
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{counter},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,new THREE.Box3().setFromObject(node,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,[node]])),
    }});
  }
  return root;
}
