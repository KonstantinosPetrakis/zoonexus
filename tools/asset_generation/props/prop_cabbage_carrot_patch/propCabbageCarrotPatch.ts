import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface CabbageCarrotPatchOptions {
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


const TAU=2*Math.PI;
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

function frond(origin:THREE.Vector3,direction:THREE.Vector3,length:number,hue:string,seed:number,branch=false) {
  const sideways=new THREE.Vector3(direction.z,0,-direction.x);
  if(sideways.lengthSq()<.001) sideways.set(1,0,0);
  sideways.normalize();
  const head=origin.clone().addScaledVector(direction,length);
  const scales=branch?[.06,1,.20]:[.06,.84,1,.16];
  const rows=scales.map((scale,row)=>{
    const t=row/(scales.length-1);
    const center=origin.clone().lerp(head,t);
    center.y+=length*.24*Math.sin(t*Math.PI);
    return [-1,0,1].map(side=>{
      const point=center.clone().addScaledVector(sideways,side*length*.365*scale);
      point.y-=Math.abs(side)*length*.067;
      return [point.x,point.y,point.z,.17+.33*(side+1),t] as PatchVertex;
    });
  });
  return foliageSheet(rows,hue,'#9eae51',seed);
}

function carrotRoot(radius:number,length:number,hue:string,seed:number) {
  const geometry=octagon([[0,0],[.074*length,radius*.24],[.290*length,radius*.58],
    [.325*length,radius*.55],[.49*length,radius*.79],[.524*length,radius*.76],
    [.65*length,radius*.93],[.69*length,radius*.89],[.82*length,radius],
    [length,radius*.68],[length,0]],hue,seed,6);
  return geometry.rotateZ(-.48).rotateX(-.21);
}

export function createCabbageCarrotPatchModel(options:CabbageCarrotPatchOptions={}) {
  const largeCarrots=options.variant==='carrot_heavy';
  const root=new THREE.Group();root.name='Prop_cabbage_carrot_patch';
  const frame=new THREE.Group();root.add(frame);
  const texture=grainTexture();texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  const opaque=new THREE.MeshStandardMaterial({name:'Oiled oak fertile soil and carrots',map:texture,
    vertexColors:true,roughness:.95,wireframe:options.wireframe??false});
  const leaves=new THREE.MeshStandardMaterial({name:'Veined cabbage leaves and carrot fronds',map:foliageTexture(),
    vertexColors:true,roughness:.91,side:THREE.DoubleSide,wireframe:options.wireframe??false});
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,material=opaque) {
    if(material===opaque) {
      const uv=geometry.getAttribute('uv');
      for(let i=0;i<uv.count;i++) {
        const u=uv.getX(i)-Math.floor(uv.getX(i)),v=uv.getY(i)-Math.floor(uv.getY(i));
        if(node===long||node===short) uv.setXY(i,.03+.447*v,.04+.91*u);
        else if(node===posts) uv.setX(i,.027+.445*u);
        else if(node===soil) {
          const coordinates=geometry.getAttribute('position');
          uv.setXY(i,.55+.39*(coordinates.getX(i)*.355+.50),.51+.55*coordinates.getZ(i));
        }
        else uv.setXY(i,.982,.50);
      }
    }
    const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }

  const long=group('long-planter-planks'),short=group('end-planter-planks'),posts=group('planter-corner-pegs');
  const nails=group('dark-iron-fasteners'),soil=group('sloped-bed-soil');
  const hearts=group('leafy-cabbage-hearts'),cups=group('curling-cabbage-leaf-cups');
  const carrots=group('tapered-exposed-carrots'),greens=group('feathered-carrot-crowns');

  for(const side of [-1,1]) {
    for(const [y,seed] of [[.075,80],[.208,91]]) {
      add(long,'Peeled long oak course',block(2.646,.130,.095,.011,'#764b2d',seed+side).translate(0,y,side*.810));
      add(short,'Peeled end cap timber',block(1.620,.130,.095,.012,'#764f31',seed+side*3).rotateY(Math.PI/2).translate(side*1.298,y,0));
      for(const x of [-1,1]) {
        const front=paint(new THREE.OctahedronGeometry(.019).scale(1,1,.50),'#453d37',221+x);
        add(nails,'Small recessed nail head',front.translate(x*1.152,y,side*.860));
      }
    }
    for(const z of [-1,1]) {
      add(posts,'Square stout oak corner peg',
        block(.128,.350,.128,.012,'#68452d',137+side*z).translate(side*1.335,.175,z*.833));
    }
  }
  add(soil,'Low dark loam filling the box',block(2.556,.246,1.546,.040,'#463022',203).translate(0,.156,0));
  for(let i=0;i<6;i++) {
    const x=[.205,.279,.723,.829,-.904,-.220][i];
    const z=[.180,-.031,.532,.442,.223,.448][i];
    const dirt=paint(new THREE.OctahedronGeometry(.091).scale(1.46,.59,1.21),i%2?'#482f21':'#381f18',250+i);
    add(soil,'Compressed soil clod',dirt.translate(x,.279,z));
  }

  for(const [i,x,z,nominal] of [[0,-.869,.056,.460],[1,-.302,.366,.382]] as const) {
    const size=nominal*(largeCarrots?.875:1);
    const heart=paint(new THREE.IcosahedronGeometry(size*.60,0).scale(1,.84,1.08)
      .rotateY(.28+i*.81).translate(x,.285+size*.49,z),'#8ea93c',275+i);
    add(hearts,'Faceted pale cabbage heart',heart);
    for(let leaf=0;leaf<6;leaf++) {
      const angle=TAU*(leaf+i*.21)/6;
      const form=cabbageLeaf(angle,size*(.86+.15*noise(i*32+leaf)),.280,301+i*41+leaf,false);
      add(cups,'Outer flared veined cabbage leaf',form.translate(x,0,z),leaves);
    }
    for(let leaf=0;leaf<3;leaf++) {
      const angle=TAU*(leaf+.26+i*.21)/3;
      const form=cabbageLeaf(angle,size*.85,.348+size*.13,337+i*21+leaf,true);
      add(cups,'Cupped young cabbage heart leaf',form.translate(x,0,z),leaves);
    }
  }

  for(const [index,x,z,length,radius] of [[0,.225,.080,.456,.179],[1,.752,.423,.395,.158]] as const) {
    const scale=largeCarrots?1.105:1;
    const size=length*scale,thickness=radius*scale;
    add(carrots,'Tapered ridged orange carrot in the soil',
      carrotRoot(thickness,size,'#b34305',460+index).translate(x,.244,z));
    const top=new THREE.Vector3(0,size,0).applyEuler(new THREE.Euler(-.21,0,-.48,'XYZ'));
    top.add(new THREE.Vector3(x,.244,z));
    for(let blade=0;blade<5;blade++) {
      const angle=TAU*(blade+.08+index*.17)/5;
      const direction=new THREE.Vector3(Math.sin(angle)*.78,1.08+(.27*noise(412+blade)),Math.cos(angle)*.57).normalize();
      const frondLength=(.387+.157*noise(434+blade*11+index))*scale;
      add(greens,'Broad angled carrot feather',frond(top,direction,frondLength,'#405d22',470+blade+index),leaves);
      for(const side of (blade<3?[-1,1]:[])) {
        const takeoff=top.clone().addScaledVector(direction,frondLength*.47);
        takeoff.y+=frondLength*.173;
        const spread=new THREE.Vector3(direction.x+side*.32,direction.y*.65,direction.z-side*.33).normalize();
        add(greens,'Short branching carrot leaflet',frond(takeoff,spread,frondLength*.55,'#446323',510+blade+side,true),leaves);
      }
    }
  }

  for(const part of [long,short,posts,nails]) {
    for(const child of part.children) (child as THREE.Mesh<THREE.BufferGeometry>).geometry.scale(1,1.165,1);
  }
  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(2.8,1,1.8).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const mesh of Object.values(meshes)) mesh.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const mount=new THREE.Object3D();mount.name='GardenBedGround';root.add(mount);
  root.updateMatrixWorld(true);
  if(options.mergeForExport) {
    for(const material of [opaque,leaves]) {
      const batch=Object.values(meshes).filter(mesh=>mesh.material===material)
        .map(mesh=>mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const geometry=mergeGeometries(batch);
      batch.forEach(piece=>piece.dispose());
      if(!geometry) throw new Error('Could not merge garden bed '+material.name);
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
