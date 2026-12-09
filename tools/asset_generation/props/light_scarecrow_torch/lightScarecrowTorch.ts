import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface ScarecrowTorchOptions {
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
type Profile=ReadonlyArray<readonly [number,number]>;

function wedge(seed:number) {
  const shape=new THREE.Shape();
  shape.moveTo(-.298,.337);
  shape.lineTo(-.165,.476);
  shape.lineTo(.165,.476);
  shape.lineTo(.298,.337);
  shape.lineTo(.075,.117);
  shape.lineTo(-.075,.117);
  shape.closePath();
  const geometry=new THREE.ExtrudeGeometry(shape,{depth:.205,steps:1,curveSegments:1,
    bevelEnabled:true,bevelThickness:.026,bevelSize:.024,bevelSegments:1});
  geometry.clearGroups();
  geometry.rotateX(-Math.PI/2).translate(0,.026,0);
  return paint(geometry,seed%2?'#5b595b':'#55545a',seed);
}

function hoop(y:number,radius:number,depth:number,color:string,seed:number) {
  const inner=radius-.034;
  const profile:Profile=[[y,inner],[y,radius-.005],[y+.010,radius],[y+depth-.010,radius],
    [y+depth,radius-.007],[y+depth,inner],[y,inner]];
  return octagon(profile,color,seed,8);
}

function strap() {
  const polygon=new THREE.Shape();
  polygon.moveTo(-.042,2.268);
  polygon.lineTo(.042,2.268);
  polygon.lineTo(.054,2.676);
  polygon.lineTo(-.054,2.676);
  polygon.closePath();
  const geometry=new THREE.ExtrudeGeometry(polygon,{depth:.026,steps:1,curveSegments:1,
    bevelEnabled:true,bevelThickness:.005,bevelSize:.006,bevelSegments:1});
  geometry.clearGroups();
  const p=geometry.getAttribute('position');
  for(let i=0;i<p.count;i++) p.setZ(i,p.getZ(i)+.259+(p.getY(i)-2.268)*.222);
  geometry.computeVertexNormals();
  return geometry;
}

function rivet(x:number,y:number,z:number,angle:number,size:number,seed:number) {
  const geometry=new THREE.OctahedronGeometry(size).scale(.90,1,.41);
  geometry.rotateZ(.27).rotateY(angle).translate(x,y,z);
  return paint(geometry,'#ac7c3d',seed);
}

function crystal(height:number,width:number,zwidth:number,color:string,seed:number) {
  const shape=octagon([[0,0],[.012,width*.67],[height*.40,width],[height*.71,width*.49],[height,0]],
    color,seed,4);
  const xyz=shape.getAttribute('position');
  for(let i=0;i<xyz.count;i++) xyz.setX(i,xyz.getX(i)+xyz.getY(i)*.22);
  shape.scale(1,1,zwidth);
  shape.computeVertexNormals();
  return shape;
}

export function createScarecrowTorchModel(options:ScarecrowTorchOptions={}) {
  const themes={
    amber_ember:{light:'#a74402',dark:'#a73303',mid:'#bb4904',flame:'#e7650a'},
    emerald_flame:{light:'#14cd52',dark:'#126c43',mid:'#159550',flame:'#52c452'},
  };
  const theme=themes[options.variant as keyof typeof themes]??themes.amber_ember;
  const root=new THREE.Group();root.name='Light_scarecrow_torch';
  const frame=new THREE.Group();root.add(frame);
  const grain=grainTexture();grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  const finish=new THREE.MeshStandardMaterial({name:'Coal-black iron split slate and oak',map:grain,vertexColors:true,roughness:.90});
  const coal=new THREE.MeshStandardMaterial({name:'Glowing hot coals',vertexColors:true,emissive:theme.light,emissiveIntensity:.25,roughness:.91,toneMapped:false});
  finish.wireframe=coal.wireframe=options.wireframe??false;
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,material=finish) {
    if(material===finish) {
      const uv=geometry.getAttribute('uv'),p=geometry.getAttribute('position');
      for(let i=0;i<uv.count;i++) {
        if(node===post) uv.setX(i,.026+.438*uv.getX(i));
        else if(node===feet) uv.setXY(i,.685+.225*p.getX(i),.47+.58*p.getZ(i));
        else uv.setXY(i,.982,.5);
      }
    }
    const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }
  const feet=group('slate-socket-wedges'),post=group('rough-hewn-post'),bands=group('two-iron-collars');
  const socket=group('iron-throat-seat'),bottom=group('lower-cage-ring'),top=group('upper-cage-ring');
  const straps=group('raking-cage-bars'),studs=group('brass-stud-pattern'),embers=group('faceted-fire-bed');
  for(let i=0;i<4;i++) add(feet,'Split slate wedge '+(i+1),wedge(125+i).rotateY(TAU*i/4));
  const upright=octagon([[.116,0],[.116,.110],[.511,.106],[1.071,.099],[1.520,.106],[1.721,.093],[2.201,.098],[2.201,0]],'#71472c',146,6);
  const vertices=upright.getAttribute('position');
  for(let i=0;i<vertices.count;i++) {
    const y=vertices.getY(i);
    vertices.setX(i,vertices.getX(i)+.024*Math.sin(y*Math.PI*1.03)-.010*Math.sin(y*Math.PI*2.40));
  }
  upright.computeVertexNormals();
  add(post,'Rough chopped hardwood pole',upright);

  for(const [height,offset,seed] of [[.701,.019,158],[1.951,-.004,163]]) {
    const middle=.105;
    add(bands,'Irregular black timber band',octagon([[height,0],[height,middle],[height+.016,middle+.020],
      [height+.101,middle+.020],[height+.114,middle],[height+.114,0]],'#4b4944',seed,6).translate(offset,0,0));
    for(let i=0;i<4;i++) {
      const angle=TAU*(i+.19)/4;
      add(studs,'Hammered post band rivet',
        rivet(offset+Math.sin(angle)*.135,height+.060,Math.cos(angle)*.135,angle,.019,seed+i));
    }
  }
  add(socket,'Solid conical cage mount',
    octagon([[2.124,0],[2.124,.132],[2.208,.226],[2.254,.270],[2.262,0]],'#383632',186));
  add(bottom,'Octagonal closed lower hoop',hoop(2.233,.291,.098,'#3e3937',195));
  add(top,'Octagonal closed upper hoop',hoop(2.620,.393,.109,'#3d3b3a',197));

  for(let i=0;i<8;i++) {
    const angle=TAU*i/8;
    const blade=paint(strap(),'#413b34',220+i).rotateY(angle);
    add(straps,'Flared forged cage strap',blade);
    for(const [height,radius,count] of [[2.282,.301,239],[2.672,.401,255]]) {
      add(studs,'Rounded brass cage rivet',rivet(Math.sin(angle)*radius,height,Math.cos(angle)*radius,angle,.021,count+i));
    }
  }

  for(let i=0;i<7;i++) {
    const angle=TAU*i/7;
    const height=[.325,.259,.365,.353,.262,.294,.335][i];
    const width=[.095,.108,.083,.087,.102,.090,.103][i];
    const distance=i===2?.071:.135;
    const color=[theme.dark,theme.mid,theme.flame,theme.flame,theme.dark,theme.mid,theme.mid][i];
    add(embers,'Shaped crystal ember shard '+(i+1),
      crystal(height,width,.88,color,307+i).rotateY(angle).translate(Math.sin(angle)*distance,2.302+.036*(i%2),Math.cos(angle)*distance),coal);
  }
  add(embers,'Glowing center peak',crystal(.428,.124,.84,theme.flame,330).rotateY(.18).translate(-.015,2.372,0),coal);

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(1,2.8,1).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const geom of Object.values(meshes)) geom.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const mount=new THREE.Object3D();mount.name='ScarecrowFlameOrigin';
  mount.position.set(-center.x*size.x,(2.45-bounds.min.y)*size.y,-center.z*size.z);
  root.add(mount);root.updateMatrixWorld(true);

  if(options.mergeForExport) {
    const sets=new Map<THREE.MeshStandardMaterial,THREE.BufferGeometry[]>();
    for(const mesh of Object.values(meshes)) {
      const batch=sets.get(mesh.material)??[];
      batch.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));sets.set(mesh.material,batch);
    }
    frame.removeFromParent();
    for(const [material,batch] of sets) {
      const geometry=mergeGeometries(batch);batch.forEach(b=>b.dispose());
      if(!geometry) throw new Error('Could not assemble the scarecrow torch '+material.name);
      const mesh=new THREE.Mesh(geometry,material);mesh.name=material.name.replaceAll(' ','_');root.add(mesh);
    }
    for(const mesh of Object.values(meshes)) mesh.geometry.dispose();
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{mount},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,new THREE.Box3().setFromObject(p,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,[p]])),
    }});
  }
  return root;
}
