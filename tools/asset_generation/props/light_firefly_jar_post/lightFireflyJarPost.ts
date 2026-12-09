import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface FireflyJarPostOptions {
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
  if (!context) throw new Error('Could not build gray slate');
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const stone = 185 + 27 * Math.cos(x*.29 + Math.sin(y*.23))*Math.sin(y*.31) + 28*noise(x+y*size);
      const tone = x < size/2 ? 233 : x < size*.96 ? stone : 227;
      const offset = (y * size + x) * 4;
      image.data[offset] = tone;
      image.data[offset + 1] = tone;
      image.data[offset + 2] = tone;
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(panel);
  texture.name = 'Procedural gray slate';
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




class HookSweep extends THREE.Curve<THREE.Vector3> {
  constructor(private readonly path: THREE.CatmullRomCurve3) { super(); }
  override getPoint(t: number, target = new THREE.Vector3()) {
    const progress=t<.30?t*1.9:t<.75?.57+(t-.30)*.744:.9048+(t-.75)*.3808;
    return this.path.getPointAt(Math.min(1,progress),target);
  }
  override getPointAt(u: number, target?: THREE.Vector3) { return this.getPoint(u,target); }
  override getTangentAt(u: number, target?: THREE.Vector3) { return this.getTangent(u,target); }
}

const TAU=Math.PI*2;
const JAR_X=.261;
const ORB_RADIUS=.018;
const ORB_REST=[
  [-.080,1.100,.028],[.063,1.168,.035],[.018,1.237,-.035],
  [.077,1.033,-.049],[-.021,.981,.031],
] as const;

function torus(radius:number,tube:number,startX:number,y:number,z:number,color:string,seed:number) {
  const indexed=new THREE.TorusGeometry(radius,tube,4,9);
  const geometry=indexed.toNonIndexed().rotateY(.35).translate(startX,y,z);
  indexed.dispose();
  return paint(geometry,color,seed);
}

function glassWall(hue:string) {
  const outer=[[.902,.131],[.922,.157],[.973,.180],[1.201,.180],[1.260,.159],[1.282,.114],[1.304,.108]];
  const inner=outer.map(([y,r])=>[y,r-.017]);
  const positions:number[]=[],uv:number[]=[],colors:number[]=[];
  const corners=(profile:number[][],row:number,index:number) => {
    const [height,flatRadius]=profile[row];
    const angle=TAU*(index+.5)/8;
    const radius=flatRadius/Math.cos(Math.PI/8);
    return [Math.sin(angle)*radius+JAR_X,height,Math.cos(angle)*radius];
  };
  const tint=new THREE.Color(hue);
  function face(a:number[],b:number[],c:number[],d:number[],factor:number) {
    for(const [x,y,z] of [a,b,c,a,c,d]) {
      positions.push(x,y,z);uv.push(x,y);
      const lighten=.93+.15*Math.max(0,1-Math.abs(y-1.124)/.18);
      colors.push(tint.r*factor*lighten,tint.g*factor*lighten,tint.b*factor*lighten);
    }
  }
  const last=outer.length-1;
  for(let side=0;side<8;side++) {
    const next=side+1;
    for(let row=0;row<last;row++) {
      const visible=(side!==6&&side!==7&&side!==0)||row<2||row>4;
      const outside=[corners(outer,row,side),corners(outer,row,next),corners(outer,row+1,next),corners(outer,row+1,side)];
      const inside=[corners(inner,row,side),corners(inner,row,next),corners(inner,row+1,next),corners(inner,row+1,side)];
      if(visible) {
        face(outside[0],outside[1],outside[2],outside[3],.91+noise(side*21+row)*.28);
        face(inside[3],inside[2],inside[1],inside[0],.51);
      } else {
        if(row===2) face(outside[0],outside[1],inside[1],inside[0],.70);
        if(row===4) face(outside[3],inside[3],inside[2],outside[2],.70);
        if(side===6) face(outside[0],inside[0],inside[3],outside[3],.74);
        if(side===0) face(outside[1],outside[2],inside[2],inside[1],.74);
      }
      if(row===0) face(outside[0],inside[0],inside[1],outside[1],.77);
      if(row===last-1) face(outside[3],outside[2],inside[2],inside[3],.83);
    }
  }
  const glass=new THREE.BufferGeometry();
  glass.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  glass.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  glass.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  glass.computeVertexNormals();
  return glass;
}

function fireflyIdle(pieces:ReadonlyArray<THREE.Object3D>,xScale:number,yScale:number,zScale:number) {
  const duration=5.6;
  const times=Array.from({length:9},(_,i)=>duration*i/8);
  const tracks=pieces.map((piece,index)=>{
    const phase=index*TAU/5;
    const samples=times.flatMap((_,i)=>{
      const t=TAU*i/8;
      return [
        piece.position.x+(.009*(Math.cos(t+phase)-Math.cos(phase)))*xScale,
        piece.position.y+(.018*(Math.sin(t+phase)-Math.sin(phase)))*yScale,
        piece.position.z+(.011*(Math.sin(t+phase*.7)-Math.sin(phase*.7)))*zScale,
      ];
    });
    return new THREE.VectorKeyframeTrack(piece.name+'.position',times,samples);
  });
  return new THREE.AnimationClip('idle',duration,tracks);
}

export function createFireflyJarPostModel(options:FireflyJarPostOptions={}) {
  const themes={
    warm_gold:{orbColor:'#141307',orbEmission:'#fffd2f',orbIntensity:.95,glass:'#a76021',heel:'#754421',emissive:'#f69f06'},
    cyan:{orbColor:'#70fafa',orbEmission:'#15d5d9',orbIntensity:1.10,glass:'#2d8c8d',heel:'#205457',emissive:'#15d5d9'},
    pink:{orbColor:'#ffa3d8',orbEmission:'#e453b3',orbIntensity:1.10,glass:'#a24779',heel:'#602a53',emissive:'#e453b3'},
  };
  const theme=themes[options.variant as keyof typeof themes]??themes.warm_gold;
  const root=new THREE.Group();root.name='Light_firefly_jar_post';
  const frame=new THREE.Group();root.add(frame);
  const texture=grainTexture();texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  const matte=new THREE.MeshStandardMaterial({name:'Hammered bronze and slate iron',map:texture,
    roughness:.86,vertexColors:true});
  const glassMat=new THREE.MeshStandardMaterial({name:'Tinted jar glazing',color:0xffffff,
    emissive:theme.emissive,emissiveIntensity:.45,roughness:.58,metalness:.16,vertexColors:true});
  const glow=new THREE.MeshStandardMaterial({name:'Glowing firefly orbs',color:theme.orbColor,
    emissive:theme.orbEmission,emissiveIntensity:theme.orbIntensity,roughness:.94,toneMapped:false,vertexColors:true});
  matte.wireframe=glassMat.wireframe=glow.wireframe=options.wireframe??false;
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,label:string,geometry:THREE.BufferGeometry,material=matte) {
    if (material===matte) {
      const uv=geometry.getAttribute('uv');
      for(let i=0;i<uv.count;i++) {
        if(node===footing) uv.setX(i,.55+.37*((uv.getX(i)%1+1)%1));
        else uv.setXY(i,.982,.5);
      }
    }
    const mesh=new THREE.Mesh(geometry,material);mesh.name=label;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);return mesh;
  }
  const footing=group('slate-ground-socket'),iron=group('shepherd-iron-frame'),cuff=group('tip-bronze-cuff');
  const link=group('closed-hanging-ring'),bail=group('swinging-bail-handle'),lid=group('ribbed-bronze-top');
  const jar=group('chamfered-glass-jar'),heel=group('thick-glass-bottom'),flies=group('floating-firefly-orbs');

  add(footing,'Rough gray footing',octagon([[0,0],[0,.116],[.027,.145],[.086,.118],[.108,.090],[.108,0]],
    '#605e60',91).scale(1,1,2.45).translate(-.309,0,0));
  const shaft=new THREE.CatmullRomCurve3([
    [-.329,.088,0],[-.329,.53,0],[-.329,.97,0],[-.328,1.398,0],[-.295,1.621,0],
    [-.187,1.793,0],[-.008,1.877,0],[.138,1.84,0],[.211,1.750,0],[.276,1.644,0],
    [.339,1.622,0],[.378,1.657,0],[.371,1.702,0],[.337,1.708,0],[.318,1.681,0],
  ].map(xyz=>new THREE.Vector3(...xyz)));
  add(iron,'Single curled shepherd iron shaft',
    swept(new HookSweep(shaft),28,5,(u,j)=>(.028-.016*u**2.5)*(1+.07*Math.sin(j*2+u*2)),'#3c3735',127));
  add(cuff,'Hammered bronze band before heel of hook',block(.052,.056,.047,.006,'#896239',140)
    .rotateZ(.45).translate(.214,1.749,0));
  add(link,'Turned ring on the hook',torus(.036,.007,.276,1.607,.005,'#8a6637',148));
  const suspension=new THREE.CatmullRomCurve3([
    [-.123,1.331,0],[-.121,1.402,0],[-.087,1.487,0],[-.030,1.547,0],[.008,1.581,0],
    [.086,1.549,0],[.119,1.494,0],[.123,1.328,0],
  ].map(([x,y,z])=>new THREE.Vector3(x+JAR_X,y,z)));
  add(bail,'Rounded brass bail',swept(suspension,12,4,()=>.0073,'#967044',171));
  for(const side of [-1,1]) {
    add(bail,'Brass side bail rivet',paint(new THREE.IcosahedronGeometry(.015,0).translate(JAR_X+side*.123,1.346,.002),'#a68044',174));
  }
  add(lid,'Solid lathed ribbed bronze lid',octagon([
    [1.285,0],[1.285,.108],[1.296,.128],[1.376,.132],[1.400,.112],[1.400,0],
  ],'#624b38',192,10).translate(JAR_X,0,0));
  for(let i=0;i<12;i++) {
    const angle=TAU*i/12;
    const tooth=paint(new THREE.BoxGeometry(.011,.063,.013).toNonIndexed(),'#615043',204+i);
    add(lid,'Narrow cast screw-top ridge',tooth.translate(0,1.332,.129).rotateY(angle).translate(JAR_X,0,0));
  }
  add(jar,'Deep tinted chamber with wide viewing aperture',glassWall(theme.glass),glassMat);
  add(heel,'Weighted rolled base of the mason jar',octagon([
    [.883,0],[.883,.106],[.896,.127],[.922,.143],[.947,.130],[.947,0],
  ],theme.heel,228).translate(JAR_X,0,0),glassMat);

  const stretchY=1.18;
  const lidHeight=1.388;
  for(const node of [jar,heel]) {
    for(const piece of node.children) {
      const mesh=piece as THREE.Mesh<THREE.BufferGeometry>;
      mesh.geometry.translate(0,-lidHeight,0).scale(1,stretchY,1).translate(0,lidHeight,0);
    }
  }

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(.85,1.9,.85).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const mesh of Object.values(meshes)) mesh.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    if(node===flies) continue;
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const fireflies=ORB_REST.map(([x,y,z],index)=>{
    const sphere=paint(new THREE.IcosahedronGeometry(ORB_RADIUS,0).scale(size.x,size.y,size.z),'#fff3bd',300+index);
    const piece=add(flies,'JarFirefly'+(index+1),sphere,glow);
    piece.position.set((JAR_X+x-center.x)*size.x,(lidHeight+(y-lidHeight)*stretchY-bounds.min.y)*size.y,(z-center.z)*size.z);
    return piece;
  });
  const mount=new THREE.Object3D();
  mount.name='JarSuspension';
  mount.position.set((.276-center.x)*size.x,(1.607-bounds.min.y)*size.y,-center.z*size.z);
  root.add(mount);root.updateMatrixWorld(true);

  if(options.mergeForExport) {
    const staticMaterials=[['Iron_shepherd_hook_and_jar',matte],['Tinted_jar_glazing',glassMat]] as const;
    for(const [meshName,material] of staticMaterials) {
      const materialBatch:THREE.BufferGeometry[]=[];
      Object.values(meshes).forEach(mesh=>{
        if(mesh.material===material) materialBatch.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      });
      const packed=mergeGeometries(materialBatch);
      materialBatch.forEach(geometry=>geometry.dispose());
      if(!packed) throw new Error(`Could not batch static jar components for ${meshName}`);
      const mesh=new THREE.Mesh(packed,material);mesh.name=meshName;root.add(mesh);
    }
    const bundle=new THREE.Bone();bundle.name='FireflyJointRoot';
    const bones=fireflies.map(piece=>{
      const joint=new THREE.Bone();joint.name=piece.name;joint.position.copy(piece.position);return joint;
    });
    const skinnedParts=fireflies.map((piece,index)=>{
      const geometry=piece.geometry.clone().translate(piece.position.x,piece.position.y,piece.position.z);
      const count=geometry.getAttribute('position').count;
      const ids=new Uint16Array(count*4),weights=new Float32Array(count*4);
      for(let i=0;i<count;i++) {ids[i*4]=index+1;weights[i*4]=1;}
      geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(ids,4));
      geometry.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
      return geometry;
    });
    const glowMesh=mergeGeometries(skinnedParts);
    skinnedParts.forEach(part=>part.dispose());
    if(!glowMesh) throw new Error('Could not batch fireflies');
    const skinned=new THREE.SkinnedMesh(glowMesh,glow);skinned.name='FireflyIllumination';
    bundle.add(...bones);skinned.add(bundle);root.add(skinned);root.updateMatrixWorld(true);
    skinned.bind(new THREE.Skeleton([bundle,...bones]));
    skinned.computeBoundingBox();skinned.computeBoundingSphere();
    root.animations=[fireflyIdle(bones,size.x,size.y,size.z)];
    frame.removeFromParent();
    for(const source of Object.values(meshes)) source.geometry.dispose();
  } else {
    root.animations=[fireflyIdle(fireflies,size.x,size.y,size.z)];
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{mount},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,new THREE.Box3().setFromObject(p,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,[p]])),
    }});
  }
  return root;
}
