import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface WateringHoleOptions {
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

function ashlarTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const size = 256;
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not build ashlar surface');
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const seed = x + y * size;
      const ridge = Math.sin(x * 0.13 + Math.sin(y * 0.25) * 1.2) * Math.sin(y * 0.11);
      const grain = 204 + 12 * ridge + 22 * noise(seed * 3);
      const field = Math.cos(x * 0.065 + y * 0.10) + Math.sin(y * 0.09) * 0.7 + noise(seed);
      const moss = Math.max(0, Math.min((field - 1.46) * 1.05, 1));
      const offset = seed * 4;
      image.data[offset] = grain - moss * 55;
      image.data[offset + 1] = grain - moss * 34;
      image.data[offset + 2] = grain - moss * 114;
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'Moss and rock grain';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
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

function plate(outline: ReadonlyArray<readonly [number, number]>, depth: number,
  bevel: number, color: string, seed: number) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel,
    bevelThickness: bevel, bevelSegments: 1, curveSegments: 1, steps: 1 });
  geometry.clearGroups();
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

const TAU = 2 * Math.PI;
function ringStone(inner: number, outer: number, start: number, end: number, base: number, height: number, color: string, seed: number) {
  const rim = (radius: number, angle: number) => [radius*Math.sin(angle),radius*Math.cos(angle)] as const;
  const outline = [rim(inner,start),rim(outer,start),rim(outer,(start+end)/2),
    rim(outer,end),rim(inner,end)];
  return plate(outline,height,.018,color,seed).rotateX(Math.PI/2).translate(0,base+height,0);
}


const EDGE = 2.2;

function horizontalUV(geometry: THREE.BufferGeometry, span: number) {
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  for (let i=0;i<uv.count;i++) uv.setXY(i,position.getX(i)/span+.5,position.getZ(i)/span+.5);
  return geometry;
}

function waterTexture() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=256;
  const context=canvas.getContext('2d');
  if(!context) throw new Error('Could not create the spring inlay texture');
  const image=context.createImageData(canvas.width,canvas.height);
  for(let y=0;y<canvas.height;y++) {
    for(let x=0;x<canvas.width;x++) {
      const u=x/13,v=y/13;
      let near=Infinity, after=Infinity;
      for(let i=Math.floor(u)-1;i<=Math.floor(u)+1;i++) {
        for(let j=Math.floor(v)-1;j<=Math.floor(v)+1;j++) {
          const id=i*241+j*1399;
          const distance=Math.hypot(u-i-noise(id),v-j-noise(id+213));
          if(distance<near) {after=near;near=distance;}
          else after=Math.min(after,distance);
        }
      }
      const caustic=Math.exp(-12*(after-near));
      const cloud=Math.sin(u*.5+Math.sin(v*.53))*.57+Math.cos(v*.67+Math.sin(u*.44))*.43;
      const tint=.79+.125*cloud+.095*caustic+.03*noise(x+256*y);
      const i=(x+y*canvas.width)*4;
      image.data.set([243*tint,253*tint,255*tint,255],i);
    }
  }
  context.putImageData(image,0,0);
  const tex=new THREE.CanvasTexture(canvas);
  tex.colorSpace=THREE.SRGBColorSpace;
  tex.name='Quiet shallow spring caustics';
  return tex;
}

function strip(radius: (angle: number) => number, width: (angle: number) => number,
  start: number, end: number, y: number, samples: number, color: string, seed: number) {
  const positions: number[]=[];
  const uv: number[]=[];
  function point(a: number, offset: number) {
    const r=radius(a)+offset*width(a)*.5;
    return [Math.sin(a)*r,y,Math.cos(a)*r] as const;
  }
  for(let i=0;i<samples;i++) {
    const a=THREE.MathUtils.lerp(start,end,i/samples),b=THREE.MathUtils.lerp(start,end,(i+1)/samples);
    const inner=point(a,-1),outer=point(a,1),nextInner=point(b,-1),nextOuter=point(b,1);
    positions.push(...inner,...outer,...nextOuter,...inner,...nextOuter,...nextInner);
    uv.push(0,0,1,0,1,1,0,0,1,1,0,1);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.computeVertexNormals();
  return paint(geometry,color,seed);
}

export function createWateringHoleModel(options: WateringHoleOptions = {}): THREE.Group {
  const root=new THREE.Group();
  root.name='Obj_watering_hole';
  const frame=new THREE.Group();
  root.add(frame);
  const rock=ashlarTexture();
  rock.repeat.set(2.8,2.8);
  const stone=new THREE.MeshStandardMaterial({name:'Damp blue river slate',map:rock,color:'#b6c3d0',vertexColors:true,roughness:.86});
  const spring=new THREE.MeshStandardMaterial({name:'Flush green-blue spring stone',map:waterTexture(),vertexColors:true,
    roughness:.74,metalness:.14,emissive:'#043d43',emissiveIntensity:.16});
  const glow=new THREE.MeshStandardMaterial({name:'Fine luminous ripple inlay',vertexColors:true,roughness:.66,
    emissive:'#00827d',emissiveIntensity:.19,metalness:.38,side:THREE.DoubleSide});
  const fern=new THREE.MeshStandardMaterial({name:'Dull green ferns',color:'#9fb35e',vertexColors:true,roughness:.91});
  for(const material of [stone,spring,glow,fern]) material.wireframe=options.wireframe??false;
  const nodes: Record<string,THREE.Group>={};
  const meshes: Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};

  function group(id:string) {
    const part=new THREE.Group();
    part.name=id;
    part.userData.componentId=id;
    frame.add(part);
    nodes[id]=part;
    return part;
  }

  function add(part:THREE.Group,name:string,geometry:THREE.BufferGeometry,material:THREE.MeshStandardMaterial) {
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name=name;
    mesh.userData.componentId=part.name;
    mesh.castShadow=options.castShadow??false;
    mesh.receiveShadow=options.receiveShadow??false;
    meshes[part.name+'-'+part.children.length]=mesh;
    part.add(mesh);
  }

  const footing=group('flush-footing'), ring=group('slate-flagstones'), moss=group('moss-joints');
  const basin=group('spring-center'), border=group('inner-rim'), rings=group('ripple-circles');
  const arcs=group('ripple-crescents'), stems=group('fern-spines'), blades=group('fern-leaflets');

  add(footing,'Completely filled flat beveled spring pad',
    horizontalUV(octagon([[0,0],[0,EDGE-.033],[.026,EDGE],[.151,EDGE],[.211,2.14],[.211,0]],'#343c43',10,64),4.4),stone);
  const tints=['#485057','#40464d','#50555c','#3b4750','#454852','#4a5058','#4b535c','#4b4e52','#424952','#505964'];
  let begin=0;
  const angles=[.59,.70,.71,.65,.62,.53,.69,.62,.65,TAU-5.76];
  for(let i=0;i<angles.length;i++) {
    const a=begin+.011,b=begin+angles[i]-.011;
    const tile=ringStone(1.456,2.167,a,b,.136,.074,tints[i],102+i);
    add(ring,'Chiseled slate wedge '+i,horizontalUV(tile,4.4),stone);
    const green=block(.022,.027,.649,.004,i%2?'#566238':'#465538',172+i).translate(0,.198,1.792).rotateY(begin);
    add(moss,'Moss between slate wedges',horizontalUV(green,4.4),stone);
    begin+=angles[i];
  }

  add(basin,'Flat continuous aquamarine inlay',
    horizontalUV(octagon([[.183,0],[.183,1.437],[.227,1.451],[.232,1.43],[.232,0]],'#09404c',218,64),3.05),spring);
  add(border,'Protective ring at the slate interface',
    horizontalUV(octagon([[.190,1.438],[.190,1.479],[.222,1.477],[.226,1.453],[.226,1.438],[.190,1.438]],'#254d4f',226,64),4.4),stone);

  const ripple=[{r:.357,w:.010,tint:'#50c0b6'}, {r:.617,w:.009,tint:'#47c1b7'},
    {r:.884,w:.014,tint:'#439e78'},{r:1.407,w:.010,tint:'#67cbc7'}];
  for(let i=0;i<ripple.length;i++) {
    const {r,w,tint}=ripple[i];
    add(rings,'Continuous engraved ripple '+i,
      strip(theta=>r+.008*Math.sin(theta*3+i),()=>w,0,TAU,.233,64,tint,270+i),glow);
  }

  for(let i=0;i<4;i++) {
    const center=i*TAU/4+.14;
    const start=center-.55,end=center+.55;
    const shape=(theta:number)=>.96+.28*Math.cos((theta-center)*2.72);
    const filled=(theta:number)=>.023+.086*Math.cos((theta-center)*2.72)**2;
    add(arcs,'Flattened stylized tidal crescent',
      strip(shape,filled,start,end,.2335,25,i%2?'#156454':'#196c65',300+i),glow);
    add(arcs,'Fine pale engraved crescent rim',
      strip(theta=>shape(theta)+filled(theta)*.48,()=>.006,start,end,.234,25,'#319f97',310+i),glow);
  }

  for(const [cluster,angle] of [1.06,3.25,5.50].entries()) {
    const x=Math.sin(angle)*1.94,z=Math.cos(angle)*1.94;
    const foot=new THREE.Vector3(x,.236768,z);
    for(let stem=0;stem<3;stem++) {
      const turn=angle+(stem-1)*1.12;
      const direction=new THREE.Vector3(Math.sin(turn),0,Math.cos(turn));
      const edge=new THREE.Vector3(direction.z,0,-direction.x);
      const size=stem===1?.165:.11;
      const tip=foot.clone().addScaledVector(direction,size);
      add(stems,'Small flattened fern stem',
        line(foot,tip,.0028,'#63723e',333+cluster),fern);
      for(let row=1;row<=5;row++) {
        const t=row/6,thickness=.014*(1-.4*t);
        for(const side of [-1,1]) {
          const pos=foot.clone().addScaledVector(direction,t*size).addScaledVector(edge,side*thickness*.86);
          const geometry=new THREE.IcosahedronGeometry(1,0).scale(thickness*.7,.0038,thickness*1.75)
            .rotateY(turn+side*.79).translate(...pos.toArray());
          add(blades,'Flat tiny fern leaflet',paint(geometry, row%2?'#647641':'#70814b',row+stem*7),fern);
        }
      }
    }
  }

  for(const node of Object.values(nodes)) {
    const bounds=new THREE.Box3().setFromObject(node,true);
    const pivot=bounds.getCenter(new THREE.Vector3());
    node.position.copy(pivot);
    node.children.forEach(child=>child.position.sub(pivot));
  }
  const pickup=new THREE.Object3D();
  pickup.name='RelicPadCenter';
  pickup.position.y=.232;
  root.add(pickup);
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
      if(!packed) throw new Error('Could not batch spring material ' + material.name);
      const mesh=new THREE.Mesh(packed,material);
      mesh.name=material.name.replaceAll(' ','_');
      root.add(mesh);
    }
    for(const mesh of Object.values(meshes)) mesh.geometry.dispose();
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{pickup},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,new THREE.Box3().setFromObject(node,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,[node]])),
    }});
  }
  return root;
}
