import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface SunflowerClumpOptions {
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
  texture.name='Baked broad sunflower veins';
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}



const TAU=Math.PI*2;

function seedAtlas() {
  const c=document.createElement('canvas');c.width=c.height=128;
  const ctx=c.getContext('2d');
  if(!ctx) throw new Error('Could not paint the sunflower seed texture');
  ctx.fillStyle='#e9e4d3';ctx.fillRect(0,0,128,128);
  ctx.fillStyle='#ad815c';ctx.fillRect(0,0,91,128);
  for(let i=0;i<260;i++) {
    const angle=TAU*i*.618;
    const radius=Math.sqrt((i+.5)/260)*42;
    const x=45+radius*Math.sin(angle),y=63+radius*Math.cos(angle);
    ctx.beginPath();
    ctx.ellipse(x,y,1.11+1.40*noise(i*11),1.65+1.35*noise(i*29),-angle,.10,TAU);
    ctx.fillStyle=['#835127','#653718','#c69863','#72431e','#a56b36'][i%5];
    ctx.fill();
    if(i%3===0) {
      ctx.beginPath();ctx.arc(x-.6,y-.8,.59,0,TAU);
      ctx.fillStyle='#d1a675';ctx.fill();
    }
  }
  const result=new THREE.CanvasTexture(c);result.name='Hand-painted dappled seed heads';
  result.colorSpace=THREE.SRGBColorSpace;
  return result;
}

function headDisk(radius:number,seed:number) {
  const geom=octagon([[-.055,0],[-.049,radius*.72],[-.021,radius],[.031,radius*.96],
    [.065,radius*.74],[.092,radius*.38],[.098,0]],'#6e421b',seed,9).rotateX(Math.PI/2);
  const pos=geom.getAttribute('position'),uv=geom.getAttribute('uv');
  for(let i=0;i<pos.count;i++) uv.setXY(i,.352+(pos.getX(i)/radius)*.303,.508+(pos.getY(i)/radius)*.339);
  return geom;
}

function petal(radius:number,angle:number,seed:number) {
  const scale=radius/.325;
  const raw=[
    [0,.123,-.002],[-.097,.222,-.018],[0,.331,.021],[.091,.224,-.016],
    [0,.228,.057],[0,.217,-.037],
  ];
  const triangles=[0,4,1,1,4,2,2,4,3,3,4,0,1,5,0,2,5,1,3,5,2,0,5,3];
  const positions:number[]=[],uv:number[]=[];
  for(const index of triangles) {
    const [x,y,z]=raw[index];
    const twist=.91+noise(seed)*.18;
    positions.push(x*scale,y*scale*twist,z*scale);
    uv.push(.963,.38);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.computeVertexNormals();
  return paint(geo.rotateZ(angle),'#e69805',seed);
}

function sepals(rad:number,seed:number) {
  const geo=octagon([[-.070,0],[-.070,rad*.36],[-.039,rad*.67],[-.014,rad*.745],[-.01,0]],'#68802d',seed,8)
    .rotateX(Math.PI/2);
  return geo;
}

function leafVein(width:number,length:number,seed:number) {
  const nodes=[
    [0,0,0],[length*.10,-.016,-width*.50],[length*.52,.051,-width],
    [length*.91,-.009,-width*.34],[length,.009,0],[length*.79,-.013,width*.54],
    [length*.37,.008,width],[length*.10,-.018,width*.45],[length*.43,.069,0],
  ];
  const coords:number[]=[],uv:number[]=[],colors:number[]=[];
  const base=new THREE.Color(['#557129','#5b7528','#5d7f2d'][seed%3]),vein=new THREE.Color('#9aa650');
  for(let i=0;i<8;i++) {
    for(const j of [8,i,(i+1)%8]) {
      const [x,y,z]=nodes[j];
      const tint=j===8?base.clone().lerp(vein,.38):base;
      coords.push(x,y,z);uv.push(.5+.39*z/width,.069+.84*x/length);
      colors.push(tint.r,tint.g,tint.b);
    }
  }
  const mesh=new THREE.BufferGeometry();
  mesh.setAttribute('position',new THREE.Float32BufferAttribute(coords,3));
  mesh.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  mesh.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  mesh.computeVertexNormals();
  return mesh;
}

function grow(points:Array<[number,number,number]>,radius:number,seed:number,steps=7) {
  const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
  return swept(curve,steps,5,u=>radius*(1-.42*u),'#5d762c',seed);
}

export function createSunflowerClumpModel(options:SunflowerClumpOptions={}) {
  const root=new THREE.Group();root.name='Prop_sunflower_clump';
  const frame=new THREE.Group();root.add(frame);
  const solid=new THREE.MeshStandardMaterial({name:'Sunflower seeds golden petals and thick stalks',
    map:seedAtlas(),vertexColors:true,roughness:.93,wireframe:options.wireframe??false});
  const foliage=new THREE.MeshStandardMaterial({name:'Broad veined sunflower leaves',map:foliageTexture(),
    vertexColors:true,roughness:.95,side:THREE.DoubleSide,wireframe:options.wireframe??false});
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,material=solid) {
    if(material===solid&&node!==disks) {
      const uv=geometry.getAttribute('uv');
      for(let i=0;i<uv.count;i++) uv.setXY(i,.964,.39);
    }
    const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }

  const soil=group('small-sunflower-soil'),tall=group('tall-curved-sunflower-stem'),stalks=group('two-branching-stems');
  const petioles=group('sunflower-leaf-stalks'),leaves=group('large-olive-leaves'),disks=group('brown-seed-heads');
  const calyx=group('sepals-behind-crowns'),top=group('top-bloom-petal-fan'),twolower=group('two-lower-petal-fans');
  const heads=[
    {x:.126,y:2.206,z:-.139,r:.329,pitch:-.17,yaw:.07,seed:125},
    {x:-.423,y:1.573,z:.111,r:.298,pitch:-.16,yaw:-.08,seed:196},
    {x:.454,y:1.050,z:.296,r:.282,pitch:-.19,yaw:.11,seed:231},
  ];
  add(soil,'Shallow chipped root mound',octagon([[0,0],[0,.370],[.036,.409],[.121,.312],[.170,0]],
    '#6a472a',112,10).scale(1,1,1.87));
  for(const [x,z,seed] of [[-.22,.163,139],[.212,-.141,145],[-.201,-.234,153],[.167,.346,158]]) {
    const moss=paint(new THREE.OctahedronGeometry(.110).scale(1.25,.38,1.43).translate(x,.114,z),'#6a732e',seed);
    add(soil,'Moss on shallow soil root edge',moss);
  }
  add(tall,'Tall gently curved core stem',grow([[-.047,.105,-.235],[-.095,.62,-.205],
    [.011,1.02,-.192],[.048,1.591,-.175],[.099,1.987,-.218],[.126,2.213,-.204]],.064,159));
  add(stalks,'Bowed left flowering stem',grow([[-.218,.103,.045],[-.280,.453,.066],[-.333,.77,.062],
    [-.387,1.143,.083],[-.423,1.580,.054]],.054,165));
  add(stalks,'Bowed right flowering stem',grow([[.215,.099,.172],[.289,.394,.208],[.432,.660,.196],
    [.456,.877,.237],[.454,1.048,.239]],.057,175,7));

  for(const [index,head] of heads.entries()) {
    const {x,y,z,r,pitch,yaw,seed}=head;
    const set=(geometry:THREE.BufferGeometry)=>geometry.scale(1,1.10,1).rotateY(yaw).rotateX(pitch).translate(x,y,z);
    add(disks,'Dark seeded disk of head '+(index+1),set(headDisk(r*.505,seed)));
    add(calyx,'Pale green calyx under head '+(index+1),set(sepals(r,seed+17)));
    for(let i=0;i<9;i++) {
      const angle=TAU*(i+.147*index)/9;
      const back=new THREE.BufferGeometry();
      const spikeRad=r*(.83+.10*noise(seed+i));
      const points=[
        [Math.cos(angle+.08)*.159,Math.sin(angle+.08)*.159,-.061],
        [Math.cos(angle+.31)*spikeRad,Math.sin(angle+.31)*spikeRad,-.052],
        [Math.cos(angle+.52)*.162,Math.sin(angle+.52)*.162,-.063],
      ];
      back.setAttribute('position',new THREE.Float32BufferAttribute(points.flat(),3));
      back.setAttribute('uv',new THREE.Float32BufferAttribute([.45,.08,.5,.92,.58,.12],2));
      back.computeVertexNormals();
      add(calyx,'Small pointed sepal spur',set(paint(back,'#60762b',seed+i)),foliage);
      add(index===0?top:twolower,'Folded golden petal',set(petal(r,angle,seed+i)));
    }
  }

  for(const [x,y,z,dx,dy,dz,length,width,seed] of [
    [.050,1.440,-.185,.208,.160,.036,.392,.127,261],
    [.009,1.141,-.187,-.192,.031,.118,.300,.121,268],
    [-.342,.821,.066,-.184,.065,.102,.283,.123,284],
    [-.277,.524,.069,.139,.087,.201,.326,.130,295],
    [.342,.501,.203,.171,.095,.092,.295,.129,311],
    [.406,.620,.19,-.131,.151,.062,.277,.112,317],
  ] as const) {
    const end=new THREE.Vector3(x+dx,y+dy,z+dz);
    add(petioles,'Stem joint below leaf',grow([[x,y,z],[x+dx*.68,y+dy*.68,z+dz*.68],[end.x,end.y,end.z]],.024,seed,2));
    const angle=Math.atan2(-dz,dx);
    const geometry=leafVein(width*1.09,length,seed).rotateX(dx<0?-.94:.94).rotateZ(dy>.13?.10:-.21).rotateY(angle).translate(end.x,end.y,end.z);
    add(leaves,'Bullate veined leaf',geometry,foliage);
  }

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(1.5,2.5,1.5).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const mesh of Object.values(meshes)) mesh.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const mount=new THREE.Object3D();mount.name='SunflowerClumpGround';root.add(mount);
  root.updateMatrixWorld(true);
  if(options.mergeForExport) {
    for(const material of [solid,foliage]) {
      const batch=Object.values(meshes).filter(mesh=>mesh.material===material)
        .map(mesh=>mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const geometry=mergeGeometries(batch);
      batch.forEach(piece=>piece.dispose());
      if(!geometry) throw new Error('Could not merge sunflower clump '+material.name);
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
