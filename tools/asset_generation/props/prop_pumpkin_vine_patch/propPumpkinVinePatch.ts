import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface PumpkinVinePatchOptions {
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
  texture.name='Baked squash leaf veins';
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}


const TAU=Math.PI*2;

function fruit(rx:number,ry:number,rz:number,orange:boolean,seed:number) {
  const hue=orange?'#c35a05':'#879868';
  const sides=orange?16:12;
  const profile:Array<readonly [number,number,number]> = [
    [-ry*.89,0,0],[-ry*.88,.44,0],[-ry*.58,.82,0],[-ry*.07,1,0],
    [ry*.51,.88,0],[ry*.86,.52,0],[ry*.82,0,0],
  ];
  if(seed===110) profile.splice(4,0,[ry*.247,.979,0]);
  return revolve(profile,sides,hue,seed,(y,r,_lean,angle,i)=>{
    const rib=(i%2===0?1.02:orange?.86:.95)*(1+.031*Math.sin(angle*3+seed));
    return [rx*r*rib*Math.sin(angle),y+(orange?.020:.006)*r*Math.sin(angle*3+seed),rz*r*rib*Math.cos(angle)];
  });
}

function stalk(points:Array<[number,number,number]>,r:number,color:string,seed:number,segments:number,sides:number) {
  const curve=new THREE.CatmullRomCurve3(points.map(point=>new THREE.Vector3(...point)));
  return swept(curve,segments,sides,u=>r*(1-.45*u),color,seed);
}

function curly(x:number,y:number,z:number,angle:number,seed:number) {
  const path=Array.from({length:9},(_,i)=>{
    const t=i/8;
    const phase=-.83+t*TAU*.96;
    const radius=.145-.104*t;
    return [Math.cos(phase)*radius,.095*Math.sin(phase)+.085*t,.047*Math.sin(phase)+t*.024] as [number,number,number];
  });
  return stalk(path,.024,'#758439',seed,11,3).rotateY(angle).translate(x,y,z);
}

const leafOutline=[
  [-.03,.00],[-.33,.046],[-.49,.226],[-.340,.306],[-.507,.448],[-.415,.597],[-.195,.575],
  [-.109,.751],[0,.930],[.131,.711],[.252,.626],[.457,.679],[.540,.455],[.333,.284],[.445,.173],[.214,.093],
] as const;

function leafBlade(scale:number,hue:string,seed:number) {
  const positions:number[]=[],uv:number[]=[],colors:number[]=[];
  const tint=new THREE.Color(hue);
  const center:[number,number]=[0,.327];
  function vertex(x:number,z:number,i:number) {
    const y=(Math.sin(z*5.1)*.113+noise(seed+i)*.057-.17*Math.abs(x))*scale;
    positions.push(x*scale,y,z*scale);
    uv.push(.5+x*.89,.06+z*.90);
    const shade=.79+.24*noise(seed+i*41);
    colors.push(tint.r*shade,tint.g*shade,tint.b*shade);
  }
  for(let i=0;i<leafOutline.length;i++) {
    const j=(i+1)%leafOutline.length;
    vertex(center[0],center[1],35);
    vertex(leafOutline[i][0],leafOutline[i][1],i);
    vertex(leafOutline[j][0],leafOutline[j][1],j);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return geometry;
}

export function createPumpkinVinePatchModel(options:PumpkinVinePatchOptions={}) {
  const root=new THREE.Group();root.name='Prop_pumpkin_vine_patch';
  const frame=new THREE.Group();root.add(frame);
  const grain=grainTexture();grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  const solid=new THREE.MeshStandardMaterial({name:'Ochre soil pumpkin rind and stems',map:grain,vertexColors:true,
    roughness:.94,wireframe:options.wireframe??false});
  const foliage=new THREE.MeshStandardMaterial({name:'Veined silhouette squash leaves',map:foliageTexture(),vertexColors:true,
    roughness:.93,side:THREE.DoubleSide,wireframe:options.wireframe??false});
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,material=solid) {
    if(material===solid) {
      const uv=geometry.getAttribute('uv'),p=geometry.getAttribute('position');
      for(let i=0;i<uv.count;i++) {
        if(node===soil) uv.setXY(i,.53+.40*(.5+p.getX(i)*.341),.49+p.getZ(i)*.33);
        else if(node===stems) uv.setXY(i,.028+.439*uv.getX(i),uv.getY(i)*1.34);
        else uv.setXY(i,.982,.50);
      }
    }
    const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }

  const soil=group('soil-rim-and-mound'),big=group('large-orange-pumpkin'),small=group('small-orange-pumpkin');
  const squash=group('pale-green-winter-squash'),stems=group('two-cured-pumpkin-stems'),tip=group('sage-squash-tip');
  const vines=group('ground-creeping-vines'),tendrils=group('curling-vine-tendrils'),leaf=group('broad-veined-squash-leaves');

  add(soil,'Low irregular plough furrow mound',revolve([[0,0,0],[0,.94,0],[.044,1,0],[.103,.82,0],[.133,0,0]],
    12,'#764725',79,(y,r,_lean,angle,i)=>{
      const edge=.92+.112*noise(i*22+27);
      return [Math.sin(angle)*1.28*r*edge,y+Math.min(y,.035)*Math.sin(angle*3)*r,Math.cos(angle)*1.175*r*edge];
    }));

  add(big,'Orange ribbed back pumpkin',fruit(.548,.369,.505,true,110).rotateY(.17).translate(-.498,.437,-.242));
  add(small,'Orange ribbed right pumpkin',fruit(.407,.299,.401,true,135).rotateY(.41).translate(.533,.380,-.283));
  const turn=.57;
  const squashBody=fruit(.281,.472,.289,false,154).rotateZ(Math.PI*.49).rotateY(turn).translate(.347,.298,.602);
  add(squash,'Dusty striped sage squash',squashBody);
  add(stems,'Curved stem on large pumpkin',stalk([[-.498,.718,-.242],[-.492,.818,-.242],
    [-.457,.887,-.223],[-.390,.915,-.224]],.072,'#805137',172,3,5));
  add(stems,'Curved stem on small pumpkin',stalk([[.533,.606,-.283],[.540,.695,-.281],
    [.573,.749,-.262],[.623,.760,-.259]],.053,'#764a31',173,3,5));
  add(tip,'Sage squash short stalk',stalk([[-.009,.287,.837],[-.049,.272,.856],[-.094,.273,.879]],
    .060,'#7b7739',188,2,4));

  add(vines,'Foreground ground-sweeping vine',stalk([[-1.12,.155,.19],[-.69,.147,.51],[-.38,.140,.79],
    [.25,.141,.984],[.74,.150,.787],[1.009,.161,.487]],.044,'#526224',198,6,4));
  add(vines,'Left vine around pumpkin foot',stalk([[-1.16,.188,-.408],[-.848,.151,-.502],[-.59,.146,-.647],
    [-.195,.150,-.747],[.240,.259,-.602],[.244,.511,-.595]],.045,'#606e29',210,6,4));
  add(vines,'Right curling surface vine',stalk([[-.11,.106,.123],[.18,.137,.12],[.519,.158,.10],
    [.884,.175,-.028],[1.141,.204,-.426]],.043,'#536625',217,5,4));

  add(tendrils,'Left climbing open tendril',curly(-1.130,.397,-.195,1.14,228));
  add(tendrils,'Curl between the fruits',curly(.017,.311,.008,-.63,231));
  add(tendrils,'Front rolled tendril',curly(-.300,.166,.565,-.38,239));

  const leafSites=[
    [-1.024,.200,.282,.58,-1.61,0.25],
    [-.619,.181,.645,.53,-.61,-.06],[-.158,.153,.874,.46,-.36,.18],
    [.720,.215,.720,.57,.28,-.12],[.965,.204,.200,.52,1.21,-.18],
    [.855,.434,-.294,.45,1.50,.27],[.222,.620,-.582,.49,3.33,.21],
    [-.059,.364,.156,.51,-.42,.19],
  ] as const;
  leafSites.forEach(([x,y,z,size,angle,tilt],i)=>{
    add(leaf,'Broad pointed squash leaf '+(i+1),leafBlade(size,['#44692a','#55732a','#537630'][i%3],300+i)
      .rotateY(angle).rotateX(.35+tilt*.46).translate(x,y+.034,z),foliage);
    if(i===5||i===6||i===7||i===0) {
      add(vines,'Raised leaf petiole',stalk([[x*.84,.145,z*.86],[x-.033,y*.81,z-.024],[x-.011,y+.056,z+.015]],.031,'#637333',280+i,2,4));
    }
  });

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(2.6,.9,2.4).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const mesh of Object.values(meshes)) mesh.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const mount=new THREE.Object3D();mount.name='PumpkinVineGround';root.add(mount);
  root.updateMatrixWorld(true);
  if(options.mergeForExport) {
    for(const material of [solid,foliage]) {
      const batch=Object.values(meshes).filter(mesh=>mesh.material===material)
        .map(mesh=>mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const geometry=mergeGeometries(batch);
      batch.forEach(piece=>piece.dispose());
      if(!geometry) throw new Error('Could not merge pumpkin vine patch '+material.name);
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
