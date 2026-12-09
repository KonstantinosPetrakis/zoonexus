import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface WildflowerTuftOptions {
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
  texture.name='Baked meadow foliage veins';
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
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


const TAU=Math.PI*2;

function wideBlade(length:number,width:number,seed:number) {
  const positions:number[]=[],color:number[]=[],uv:number[]=[];
  const green=new THREE.Color(['#4d5015','#464f14','#4b5019','#414913'][seed%4]);
  const steps=[
    [0,.37,0],[.34,1,.24],[.76,.73,.49],[1,.037,.67],
  ];
  function vertex(i:number,j:number) {
    const [t,w,bend]=steps[i];
    const side=(j-1)*width*w;
    const curve=length*bend;
    positions.push(side,length*t*.80+(j===1?.019*length:0),curve+(j===1?.021*length:0));
    uv.push(.19+.31*j,.09+t*.84);
    const shade=j===1?1.10:.88+.10*noise(i+seed+j);
    color.push(green.r*shade,green.g*shade,green.b*shade);
  }
  for(let i=1;i<steps.length;i++) {
    for(let j=0;j<2;j++) {
      vertex(i-1,j);vertex(i,j);vertex(i,j+1);
      vertex(i-1,j);vertex(i,j+1);vertex(i-1,j+1);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
  geometry.computeVertexNormals();
  return geometry;
}

function cloverLeaf(width:number,length:number,seed:number) {
  const outline=[
    [0,0],[-.50,.29],[-.60,.62],[-.41,.87],[-.16,1],[.125,.95],[.438,.91],[.60,.62],[.51,.32],
  ];
  const rgb=new THREE.Color(['#4c6a27','#526d2c','#4c6c29'][seed%3]);
  const position:number[]=[],uv:number[]=[],colors:number[]=[];
  function vertex(x:number,t:number,center:boolean) {
    position.push(x*width,.048*t*length+(center?.20*length:0),length*t);
    uv.push(.51+x*.62,.10+.82*t);
    const tone=center?1.06: .87+.09*noise(seed+Math.round((x+t)*123));
    colors.push(rgb.r*tone,rgb.g*tone,rgb.b*tone);
  }
  for(let i=0;i<outline.length;i++) {
    const j=(i+1)%outline.length;
    vertex(0,.51,true);
    vertex(outline[i][0],outline[i][1],false);
    vertex(outline[j][0],outline[j][1],false);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return geometry;
}

function flowerPetal(rad:number,angle:number,color:string,seed:number) {
  const outline=[
    [0,.10],[-.409,.48],[-.388,.82],[-.142,.979],[.206,.974],[.436,.646],
  ];
  const position:number[]=[],uv:number[]=[];
  function push(x:number,y:number,z:number) {
    position.push(x*rad,y*rad,z*rad);uv.push(.96,.44);
  }
  for(let i=0;i<outline.length;i++) {
    const j=(i+1)%outline.length;
    const a=outline[i],b=outline[j];
    push(0,.653,.159);push(b[0],b[1],.002);push(a[0],a[1],.002);
    push(0,.635,-.106);push(a[0],a[1],.002);push(b[0],b[1],.002);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.computeVertexNormals();
  return paint(geometry.rotateZ(angle),color,seed);
}

function smallStem(points:Array<[number,number,number]>,radius:number,seed:number) {
  const curve=new THREE.CatmullRomCurve3(points.map(point=>new THREE.Vector3(...point)));
  return swept(curve,2,4,u=>radius*(1-.41*u),'#4c5418',seed);
}

export function createWildflowerTuftModel(options:WildflowerTuftOptions={}) {
  const themes={
    gold:{petal:'#e9ab38',center:'#a95908'},
    blue:{petal:'#7b9fc8',center:'#c2b682'},
    red:{petal:'#cf83a3',center:'#b35a67'},
  };
  const theme=themes[options.variant as keyof typeof themes]??themes.gold;
  const root=new THREE.Group();root.name='Prop_wildflower_tuft';
  const frame=new THREE.Group();root.add(frame);
  const grain=grainTexture();grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  const solid=new THREE.MeshStandardMaterial({name:'Brown soil and pigmented meadow blossoms',map:grain,vertexColors:true,
    roughness:.95,wireframe:options.wireframe??false});
  const foliage=new THREE.MeshStandardMaterial({name:'Veined clover and broad meadow grass',map:foliageTexture(),
    vertexColors:true,side:THREE.DoubleSide,roughness:.94,wireframe:options.wireframe??false});
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,material=solid) {
    if(material===solid) {
      const uv=geometry.getAttribute('uv'),points=geometry.getAttribute('position');
      for(let i=0;i<uv.count;i++) {
        if(node===soil||node===moss) uv.setXY(i,.738+.29*points.getX(i),.54+.62*points.getZ(i));
        else uv.setXY(i,.982,.50);
      }
    }
    const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }

  const soil=group('meadow-loam-foot'),moss=group('olive-moss-spots'),grass=group('splayed-grass-blades');
  const clover=group('three-clover-trifoliates'),stems=group('wildflower-stalks'),upper=group('upper-petal-crowns');
  const sides=group('edge-petal-crowns'),short=group('low-petal-crowns'),centers=group('raised-ochre-centers');
  add(soil,'Shallow irregular loam patch',revolve([[0,0,0],[0,.91,0],[.041,1,0],[.092,.92,0],[.128,0,0]],
    14,'#633d25',80,(y,r,_lean,angle,i)=>{
      const noiseFactor=.91+.10*noise(i*45+65);
      return [.657*r*noiseFactor*Math.sin(angle),y+Math.sin(angle*3)*Math.min(y,.017)*r,
        .654*r*noiseFactor*Math.cos(angle)];
    }));
  for(const [x,z,seed] of [[-.441,.231,102],[-.17,.379,108],[.374,.197,113],[.290,-.420,129],[.052,.513,135]]) {
    const pad=paint(new THREE.OctahedronGeometry(.124).scale(1.27,.25,1.23).translate(x,.087,z),
      seed%2?'#525a16':'#555818',seed);
    add(moss,'Olive moss rosette',pad);
  }

  for(let i=0;i<17;i++) {
    const angle=TAU*i*.618;
    const radius=.074+.420*noise(i*81+17);
    const x=Math.sin(angle)*radius,z=Math.cos(angle)*radius;
    const length=.272+.202*noise(i*11+65);
    const width=.051+.043*noise(i*31+179);
    add(grass,'Broad curved meadow blade',wideBlade(length,width,154+i)
      .rotateY(angle+.38*Math.sin(i)).translate(x,.081,z),foliage);
  }

  const clovers=[[-.301,.248,.132,.194,.28],[.316,.218,.191,.187,.47],[.028,.136,.444,.164,-.44]] as const;
  for(const [i,[x,y,z,length,start]] of clovers.entries()) {
    add(stems,'Short rising clover-stalk',smallStem([[x,.083,z-.021],[x-.013,y*.81,z-.01],[x,y,z]],
      .012,224+i));
    for(let blade=0;blade<3;blade++) {
      const angle=TAU*(blade+.21*i)/3;
      add(clover,'Rounded clover leaflet',cloverLeaf(.162,length,222+i*7+blade)
        .rotateX(-.35).rotateY(angle+start).rotateX(.61).translate(x,y,z),foliage);
    }
  }

  const flowers=[
    [-.119,.469,-.166,.156,-.30,.02],[.176,.400,-.218,.143,-.38,-.07],
    [-.432,.320,.035,.111,-.39,-.24],[.453,.275,.116,.108,-.40,.17],
    [-.014,.240,.396,.094,-.41,-.09],[-.389,.182,.418,.100,-.47,.02],[.349,.180,.446,.091,-.48,.16],
  ] as const;
  for(const [i,[x,y,z,r,pitch,yaw]] of flowers.entries()) {
    const orient=(geometry:THREE.BufferGeometry)=>geometry.rotateY(yaw).rotateX(pitch).translate(x,y,z);
    add(stems,'Short bent stalk below flower',smallStem([[x*.84,.079,z*.91],[x-.023,y*.77,z-.024],[x,y,z-.017]],
      .017+.005*noise(i+245),252+i));
    const button=octagon([[0,0],[.017,r*.365],[.038,r*.276],[.043,0]],
      theme.center,380+i,6).rotateX(Math.PI/2);
    add(centers,'Raised warm flower center',orient(button));
    for(let ray=0;ray<5;ray++) {
      const angle=TAU*(ray+.082*i)/5;
      const rest=flowerPetal(r,angle,theme.petal,305+i*13+ray);
      add(i<2?upper:i<4?sides:short,'Softly beveled five-petal lobe',orient(rest));
    }
  }

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(1.4,.55,1.4).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const mesh of Object.values(meshes)) mesh.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const mount=new THREE.Object3D();mount.name='WildflowerTuftGround';root.add(mount);
  root.updateMatrixWorld(true);
  if(options.mergeForExport) {
    for(const material of [solid,foliage]) {
      const batch=Object.values(meshes).filter(mesh=>mesh.material===material)
        .map(mesh=>mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const geometry=mergeGeometries(batch);
      batch.forEach(piece=>piece.dispose());
      if(!geometry) throw new Error('Could not merge wildflower meadow tuft '+material.name);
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
