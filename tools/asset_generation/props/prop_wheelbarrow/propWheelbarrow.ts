import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface HarvestWheelbarrowOptions {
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
      const stone = 185 + 27 * Math.cos(x*.29 + Math.sin(y*.23))*Math.sin(y*.31) + 28*noise(x+y*size);
      const tone = x < size/2 ? grain : x < size*.96 ? stone : 227;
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



type Profile = ReadonlyArray<readonly [height:number, radius:number, lean:number]>;
type SurfaceVertex = readonly [x:number,y:number,z:number];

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
      const shade=.79+.27*noise(seed+side*11+row*23);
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

type PatchVertex=readonly [number,number,number,number,number];

function foliageSheet(rows:ReadonlyArray<ReadonlyArray<PatchVertex>>,hue:string,vein:string,seed:number) {
  const p:number[]=[],uv:number[]=[],color:number[]=[];
  const tint=new THREE.Color(hue),ridge=new THREE.Color(vein);
  function add(row: number,col: number) {
    const [x,y,z,u,v]=rows[row][col];
    const bend=.82+.21*noise(seed+row*11+col*17);
    const c=col===1?tint.clone().lerp(ridge,.41):tint;
    p.push(x,y,z);uv.push(u,v);color.push(c.r*bend,c.g*bend,c.b*bend);
  }
  for(let row=1;row<rows.length;row++) {
    for(let col=0;col<2;col++) {
      add(row-1,col);add(row-1,col+1);add(row,col+1);
      add(row-1,col);add(row,col+1);add(row,col);
    }
  }
  const mesh=new THREE.BufferGeometry();
  mesh.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
  mesh.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  mesh.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
  mesh.computeVertexNormals();
  return mesh;
}

function foliageTexture() {
  const panel=document.createElement('canvas');
  panel.width=panel.height=128;
  const ctx=panel.getContext('2d');
  if(!ctx) throw new Error('Could not paint cabbage and carrot foliage');
  const image=ctx.createImageData(128,128);
  for(let y=0;y<128;y++) {
    for(let x=0;x<128;x++) {
      const u=x/127,v=y/127;
      const rib=Math.exp(-(((u-.50)/.022)**2));
      const reach=Math.abs(u-.5);
      const side=Math.exp(-((Math.sin((v+reach*.83)*31)/.115)**2))*.64;
      const ripple=10*Math.sin(x*.31+y*.23)*Math.cos(y*.22-x*.16);
      const tone=Math.min(255,188+29*rib+29*side+ripple+23*noise(x*123+y));
      const index=(x+y*128)*4;
      image.data[index]=image.data[index+1]=image.data[index+2]=tone;
      image.data[index+3]=255;
    }
  }
  ctx.putImageData(image,0,0);
  const texture=new THREE.CanvasTexture(panel);
  texture.name='Baked veining for leafy vegetables';
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}

function cabbageLeaf(angle:number,size:number,y:number,seed:number,inner:boolean) {
  const rows:PatchVertex[][]=[];
  const lengths=[.077,.50,.94,1.0];
  const widths=[.055,.38,.49,.249];
  const heights=[.009,.14,.49,.76];
  for(let i=0;i<lengths.length;i++) {
    const row:PatchVertex[]=[];
    for(let side=-1;side<=1;side++) {
      const thickness=side*widths[i]*size;
      const curve=lengths[i]*size*(inner?.76:1);
      const s=side===0?0:.025+.07*noise(seed+i*7+side);
      const height=y+(heights[i]+s)*size*(inner?.72:1);
      row.push([curve*Math.sin(angle)+thickness*Math.cos(angle),height,
        curve*Math.cos(angle)-thickness*Math.sin(angle),.16+.34*(side+1),i/3]);
    }
    rows.push(row);
  }
  return foliageSheet(rows,inner?'#759a2d':['#386125','#4b6d26','#456e28'][seed%3],'#a3b555',seed);
}


const TAU=2*Math.PI;
const AXLE_X=-.792;
const AXLE_Y=.33561;

function taperedBoard(outline:ReadonlyArray<readonly [number,number]>,thickness:number,hue:string,seed:number) {
  const shape=new THREE.Shape();
  shape.moveTo(outline[0][0],outline[0][1]);
  for(const [x,y] of outline.slice(1)) shape.lineTo(x,y);
  shape.closePath();
  const result=new THREE.ExtrudeGeometry(shape,{depth:thickness,steps:1,curveSegments:1,bevelEnabled:true,
    bevelThickness:.009,bevelSize:.010,bevelSegments:1});
  result.clearGroups();
  return paint(result,hue,seed);
}

function beam(a:THREE.Vector3,b:THREE.Vector3,wide:number,deep:number,hue:string,seed:number,bevel=true) {
  const delta=b.clone().sub(a);
  const length=delta.length();
  const profile=bevel?block(wide,length,deep,.014,hue,seed):
    paint(new THREE.BoxGeometry(wide,length,deep).toNonIndexed(),hue,seed);
  const align=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());
  return profile.applyQuaternion(align).translate(...a.clone().lerp(b,.5).toArray());
}

function planeSlope(geometry:THREE.BufferGeometry,base:number,angle:number) {
  const p=geometry.getAttribute('position');
  for(let i=0;i<p.count;i++) p.setZ(i,p.getZ(i)+base+angle*(p.getY(i)-.401));
  geometry.computeVertexNormals();
  return geometry;
}

function harvestPumpkin(rx:number,ry:number,seed:number) {
  const shape:Array<readonly [number,number,number]> = [[-ry*.91,0,0],[-ry*.70,.70,0],[ry*.08,1,0],
    [ry*.58,.81,0],[ry*.72,.43,0],[ry*.67,0,0]];
  if(seed===280) shape.splice(2,0,[-ry*.465,.89,0]);
  return revolve(shape,seed===280?12:10,'#c45c09',seed,(y,r,_lean,angle,i)=>{
    const rib=i%2===0?1.02:.887;
    return [rx*r*rib*Math.sin(angle),y,rx*.94*r*rib*Math.cos(angle)];
  });
}

export function createHarvestWheelbarrowModel(options:HarvestWheelbarrowOptions={}) {
  const loaded=options.variant!=='empty';
  const root=new THREE.Group();root.name='Prop_wheelbarrow';
  const frame=new THREE.Group();root.add(frame);
  const grain=grainTexture();grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  const solid=new THREE.MeshStandardMaterial({name:'Carved timber iron fittings and harvest produce',map:grain,
    vertexColors:true,roughness:.92,wireframe:options.wireframe??false});
  const leaves=loaded?new THREE.MeshStandardMaterial({name:'Veined cabbage in tray',map:foliageTexture(),
    vertexColors:true,roughness:.95,side:THREE.DoubleSide,wireframe:options.wireframe??false}):null;
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,material=solid) {
    if (material===solid) {
      const uv=geometry.getAttribute('uv'),p=geometry.getAttribute('position');
      for(let i=0;i<uv.count;i++) {
        const u=uv.getX(i)-Math.floor(uv.getX(i)),v=uv.getY(i)-Math.floor(uv.getY(i));
        if(node===rim||node===iron||node===produce) uv.setXY(i,.982,.50);
        else if(node===sides||node===deck) {
          uv.setXY(i,.026+.449*v,.47+.61*(Math.abs(p.getZ(i))>.405?p.getX(i):p.getZ(i)));
        } else uv.setX(i,.028+.442*u);
      }
    }
    const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }

  const rim=group('single-iron-wheel-rim'),spokes=group('broad-wood-wheel-spokes'),iron=group('axle-and-pin-fasteners');
  const rails=group('lengthwise-wooden-rails'),feet=group('two-supporting-legs'),deck=group('weathered-tray-bottom');
  const sides=group('splayed-tray-walls'),handles=group('two-carved-rear-grips'),produce=loaded?group('filled-harvest-produce'):null;

  const tire=octagon([[-.071,.226],[-.077,.276],[-.063,.297],[.063,.297],[.077,.276],[.071,.226],[-.071,.226]],
    '#48423d',100,10);
  const positions=tire.getAttribute('position'), colors=tire.getAttribute('color');
  const oak=new THREE.Color('#513924');
  for(let i=0;i<positions.count;i++) {
    if(Math.hypot(positions.getX(i),positions.getZ(i))<.271) {
      const shade=.88+.15*noise(i*5+20);
      colors.setXYZ(i,oak.r*shade,oak.g*shade,oak.b*shade);
    }
  }
  add(rim,'Continuous beveled iron-shod wheel rim',tire.scale(1.13,1,1.13).rotateX(Math.PI/2).translate(AXLE_X,AXLE_Y,0));
  for(let i=0;i<8;i++) {
    const angle=TAU*i/8+.11;
    const spoke=paint(new THREE.BoxGeometry(.072,.205,.060).toNonIndexed(),'#795133',104+i);
    add(spokes,'Thick wooden wheel spoke',spoke.translate(0,.144,0).rotateZ(angle).scale(1.13,1.13,1).translate(AXLE_X,AXLE_Y,0));
  }
  add(spokes,'Beveled hub around front axle',octagon([[-.091,0],[-.081,.095],[.080,.095],[.094,0]],
    '#805739',119,8).rotateX(Math.PI/2).translate(AXLE_X,AXLE_Y,0));
  add(iron,'Single steel axle pin',octagon([[-.155,0],[-.155,.038],[.155,.038],[.155,0]],
    '#4b4846',137,6).rotateX(Math.PI/2).translate(AXLE_X,AXLE_Y,0));

  for(const sign of [-1,1]) {
    const z=sign*.363;
    add(rails,'Long carved under-tray beam',beam(new THREE.Vector3(AXLE_X,AXLE_Y,sign*.108),
      new THREE.Vector3(.498,.431,z),.077,.083,'#674428',149+sign));
    const heel=beam(new THREE.Vector3(.332,.034,sign*.395),
      new THREE.Vector3(.448,.453,z),.126,.115,'#6f482c',163+sign);
    heel.computeBoundingBox();
    if(!heel.boundingBox) throw new Error('Could not ground the heel');
    add(feet,'Rear standing heel',heel.translate(0,-heel.boundingBox.min.y,0));
    add(handles,'Extended raised wooden handle rail',beam(new THREE.Vector3(.402,.508,z),
      new THREE.Vector3(1.047,1.059,sign*.504),.094,.100,'#72492d',172+sign));
    add(handles,'Stop-cut rounded wooden grip',beam(new THREE.Vector3(.956,.978,sign*.501),
      new THREE.Vector3(1.148,1.068,sign*.525),.112,.118,'#6d462e',182+sign));
    for(const x of [-.455,.379]) {
      add(sides,'Tall broad side bracing cleat',beam(new THREE.Vector3(x,.421,sign*.434),
        new THREE.Vector3(x-.035,.724,sign*.575),.111,.065,'#885d3a',196+sign,false));
    }
    for(const x of [-.480,.385]) {
      for(const y of [.485,.640]) {
        const pin=paint(new THREE.OctahedronGeometry(.021).scale(1.03,.99,.47),'#5e5650',189+sign);
        add(iron,'Weathered tray nail pin',pin.translate(x,y,sign*(.456+.466*(y-.421))));
      }
    }
  }
  for(const z of [-.280,0,.280]) {
    add(deck,'Thick slatted floor plank',paint(new THREE.BoxGeometry(1.097,.075,.267).toNonIndexed(),
      '#664326',211).translate(-.041,.409,z));
  }

  for(const sign of [-1,1]) {
    const angle=sign===1?0:Math.PI;
    const reflect=(x:number)=>x*sign;
    const long1=[[-.600,.405],[.500,.405],[.552,.571],[-.653,.571]].map(([x,y])=>[reflect(x),y] as const);
    const long2=[[-.650,.579],[.553,.579],[.606,.723],[-.717,.723]].map(([x,y])=>[reflect(x),y] as const);
    add(sides,'Long splayed tray course',
      planeSlope(taperedBoard(long1,.034,'#774b2f',214+sign),.379,.53).rotateY(angle));
    add(sides,'Long upper tray course',
      planeSlope(taperedBoard(long2,.035,'#825537',221+sign),.379,.53).rotateY(angle));
    const end1=[[-.380,.405],[.380,.405],[.468,.574],[-.468,.574]] as const;
    const end2=[[-.472,.582],[.472,.582],[.540,.722],[-.540,.722]] as const;
    add(sides,'Short outward-sloping tray board',planeSlope(taperedBoard(end1,.030,'#6d482d',233+sign),
      sign<0?.572:.502,.376).rotateY(sign*Math.PI/2));
    add(sides,'Short top end rim plank',planeSlope(taperedBoard(end2,.034,'#785030',249+sign),
      sign<0?.572:.502,.376).rotateY(sign*Math.PI/2));
  }

  if (produce&&leaves) {
    add(produce,'Large uncarved pumpkin cargo',harvestPumpkin(.322,.362,280).rotateY(.13).translate(-.292,.796,-.136));
    add(produce,'Smaller uncarved pumpkin cargo',harvestPumpkin(.252,.283,291).rotateY(.39).translate(.237,.748,-.051));
    for(const [x,y,z,seed] of [[-.292,1.045,-.136,300],[.237,.925,-.051,309]]) {
      const curve=new THREE.CatmullRomCurve3([new THREE.Vector3(x,y,z),new THREE.Vector3(x+.023,y+.044,z),
        new THREE.Vector3(x+.057,y+.076,z+.012)]);
      add(produce,'Short bent pumpkin stalk',swept(curve,2,4,u=>.048*(1-.47*u),'#764c2f',seed));
    }
    add(produce,'Bright center of the companion cabbage',paint(new THREE.IcosahedronGeometry(.169,0)
      .scale(1,.89,1).translate(.006,.679,.269),'#9ab052',332));
    for(let i=0;i<5;i++) {
      const angle=TAU*(i+.137)/5;
      const leaf=cabbageLeaf(angle,.235,.579,360+i,false).translate(.006,0,.268);
      add(produce,'Open cupped cargo cabbage leaf',leaf,leaves);
    }
  }


  if(produce) {
    produce.removeFromParent();
    const chassisBox=new THREE.Box3().setFromObject(frame,true);
    frame.add(produce);
    const cargoBox=new THREE.Box3().setFromObject(produce,true);
    const floor=.4465;
    if (cargoBox.max.y>chassisBox.max.y) {
      const factor=(chassisBox.max.y-floor)/(cargoBox.max.y-floor);
      for(const item of produce.children) {
        const mesh=item as THREE.Mesh<THREE.BufferGeometry>;
        mesh.geometry.translate(0,-floor,0).scale(1,factor,1).translate(0,floor,0);
      }
    }
  }

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(2.2,1.1,1.2).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const mesh of Object.values(meshes)) mesh.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const mount=new THREE.Object3D();mount.name='WheelbarrowGround';root.add(mount);
  root.updateMatrixWorld(true);
  if(options.mergeForExport) {
    for(const material of (leaves?[solid,leaves]:[solid])) {
      const batch=Object.values(meshes).filter(mesh=>mesh.material===material)
        .map(mesh=>mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const geometry=mergeGeometries(batch);
      batch.forEach(piece=>piece.dispose());
      if(!geometry) throw new Error('Could not merge wheelbarrow '+material.name);
      const mesh=new THREE.Mesh(geometry,material);mesh.name=material.name.replaceAll(' ','_');root.add(mesh);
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
