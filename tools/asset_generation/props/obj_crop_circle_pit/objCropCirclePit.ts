import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface CropPitGatewayOptions {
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


const TAU=2*Math.PI;
const ARCH_WIDTH=5.02;
const ARCH_RISE=4.37;

function archPoint(t:number,radial=0,z=0) {
  const angle=t*Math.PI;
  return new THREE.Vector3((ARCH_WIDTH+radial)*Math.cos(angle),.40+(ARCH_RISE+radial)*Math.sin(angle),z);
}

function vinePoint(t:number,side:number) {
  const angle=t*Math.PI;
  const twist=side*1.14+t*TAU*5.3;
  const radius=.42+.29*Math.sin(twist);
  const x=(ARCH_WIDTH+radius)*Math.cos(angle);
  const y=.35+(ARCH_RISE+radius)*Math.sin(angle);
  return new THREE.Vector3(x,y,side*(1.02+.40*Math.cos(twist)));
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

function materialRust() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=256;
  const ctx=canvas.getContext('2d');
  if(!ctx) throw new Error('Could not build patina texture');
  const image=ctx.createImageData(256,256);
  for(let y=0;y<256;y++) {
    for(let x=0;x<256;x++) {
      const n=noise(x+y*256),u=x/256,v=y/256;
      const cloud=.58+.23*Math.sin(33*u+6*Math.sin(13*v))+.22*Math.cos(30*v-10*u)+.14*n;
      const dust=.45*Math.max(0,Math.min(1,(cloud-.40)*2.8));
      const value=197+27*n;
      const index=4*(x+y*256);
      image.data.set([value+38*dust,value-36*dust,value-68*dust,255],index);
    }
  }
  ctx.putImageData(image,0,0);
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.name='Mottled oxidation and rubbed steel';
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  return texture;
}

function modelPlow(width:number, angle:number, center:THREE.Vector3, seed:number, front:number) {
  const w=width*.5;
  const outline=[[-w,-.54],[w*.01,-.82],[w*.80,-.56],[w,.13],[w*.73,.49],
    [w*.23,.645],[-w*.38,.64],[-w*.87,.38],[-w*.98,.06]] as const;
  const colors=['#6b493b','#744635','#815240','#644639','#754a3e'];
  const result=plate(outline,.152,.046,colors[seed%5],seed);
  const position=result.getAttribute('position');
  const uv=result.getAttribute('uv');
  for(let i=0;i<position.count;i++) {
    const x=position.getX(i), y=position.getY(i);
    const bend=.124*Math.max(0,1-(x/w)**2)-y*.127;
    position.setZ(i,position.getZ(i)+bend);
    uv.setXY(i,.42+x/2.35+noise(seed*13),.52+y/1.68+noise(seed*39));
  }
  result.computeVertexNormals();
  if(front<0) result.rotateY(Math.PI);
  return result.rotateZ(angle-Math.PI/2).translate(...center.toArray());
}

function thorn(origin:THREE.Vector3,dir:THREE.Vector3, radius:number,height:number,seed:number) {
  const indexed=new THREE.ConeGeometry(radius,height,5,1);
  const geometry=indexed.toNonIndexed();
  indexed.dispose();
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir));
  const center=origin.clone().addScaledVector(dir,height*.46);
  return paint(geometry.translate(...center.toArray()),seed%2?'#775244':'#664536',seed);
}

export function createCropPitGatewayModel(options: CropPitGatewayOptions = {}): THREE.Group {
  const root=new THREE.Group(); root.name='Obj_crop_circle_pit';
  const frame=new THREE.Group(); root.add(frame);
  const rust=materialRust();
  const iron=new THREE.MeshStandardMaterial({name:'Deeply oxidized plow iron',map:rust,color:'#bca993',vertexColors:true,roughness:.83,metalness:.23});
  const stones=new THREE.MeshStandardMaterial({name:'Grounded split grey slate',map:ashlarTexture(),vertexColors:true,roughness:.92});
  const growth=new THREE.MeshStandardMaterial({name:'Thorns and waxy briar leaves',vertexColors:true,roughness:.88});
  const rune=new THREE.MeshStandardMaterial({name:'Lit crop-circle glyphs',vertexColors:true,
    emissive:'#138669',emissiveIntensity:.29,roughness:.65,metalness:.16});
  for(const material of [iron,stones,growth,rune]) material.wireframe=options.wireframe??false;

  const nodes:Record<string,THREE.Group>={};
  const meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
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

  const web=group('iron-web'), panels=group('plowshare-panels'), fasteners=group('seam-bands');
  const toes=group('footing-stones'), monoliths=group('standing-stones'), sigils=group('glyph-spirals');
  const tendrils=group('briar-vines'), barbs=group('woody-thorns'), leaves=group('briar-leaves');
  const vines = [1,-1];

  const spinePoints=Array.from({length:25},(_,i)=>archPoint(i/24));
  add(web,'Continuous under-arch iron web',roundSweep(spinePoints,48,.69,8,'#5c3c2d',91),iron);
  for(let i=0;i<11;i++) {
    const t=(i+.5)/11, angle=t*Math.PI;
    const next=archPoint((i+1)/11), prev=archPoint(i/11);
    const width=next.distanceTo(prev)*1.26;
    for(const front of [1,-1]) {
      const center=archPoint(t,.039*Math.sin(i*2.1),front*.60);
      add(panels,'Curved plow-panel '+i,modelPlow(width,angle,center,104+i,front),iron);
    }
  }
  for(let i=1;i<11;i++) {
    const t=i/11, angle=t*Math.PI;
    for(const sign of [-1,1]) {
      const center=archPoint(t,0,sign*.862);
      const band=block(.15,1.192,.105,.029,'#554942',205+i).rotateZ(angle-Math.PI/2).translate(...center.toArray());
      add(fasteners,'Cross-arch riveted iron strap',band,iron);
      for(const distance of [-.34,.16,.45]) {
        const rivet=paint(new THREE.IcosahedronGeometry(.060,0).scale(1,1,.66),'#a0846e',223+i);
        const at=center.clone().add(new THREE.Vector3(distance*Math.cos(angle),distance*Math.sin(angle),sign*.075));
        add(fasteners,'Hammered rivet in arch seam',rivet.translate(...at.toArray()),iron);
      }
    }
  }

  for(const side of [-1,1]) {
    const stoneX=side*4.90,stoneZ=1.23;
    const silhouette=[[-.73,0],[.63,0],[.55,.63],[.41,1.80],[.22,2.29],
      [-.11,2.50],[-.30,2.18],[-.51,1.30],[-.69,.53]] as const;
    const stone=plate(silhouette,.79,.093,'#5c5b60',333+side).scale(1.14,1,1).translate(stoneX,.093,stoneZ-.60);
    add(monoliths,'Tapered marked monolith with chipped slate edges',stone,stones);
    const highlight=[[-.55,.23],[-.28,.15],[-.31,1.42],[.08,2.40],[-.11,2.28],[-.43,1.19]] as const;
    add(monoliths,'Narrow exposed fracture facet',
      plate(highlight,.019,.013,'#777273',341+side).translate(stoneX,0,stoneZ+.289),stones);

    const rings=Array.from({length:29},(_,index)=>{
      const t=index/28,angle=t*TAU*1.37-.22,r=.035+.359*t;
      return new THREE.Vector3(stoneX+.04+Math.sin(angle)*r,1.20+Math.cos(angle)*r,stoneZ+.303);
    });
    const arc=Array.from({length:13},(_,index)=>{
      const a=.70-index/12*1.52;
      return new THREE.Vector3(stoneX+.04+Math.sin(a)*.433,1.20+Math.cos(a)*.462,stoneZ+.303);
    });
    add(sigils,'Embossed spiral crop-circle recognition rune',roundSweep(rings,36,.021,5,'#77c4ad',340+side),rune);
    add(sigils,'Thin outer crook of glyph',roundSweep(arc,14,.018,5,'#84b9a7',352+side),rune);
    const marker=new THREE.Vector3(stoneX+.05,.73,stoneZ+.303);
    add(sigils,'Descending glyph bar',line(marker.clone().add(new THREE.Vector3(-.087,0,0)),
      marker.clone().add(new THREE.Vector3(.087,0,0)),.019,'#72b9a7',360+side),rune);
    add(sigils,'Vertical terminal glyph bar',line(marker.clone().add(new THREE.Vector3(0,-.087,0)),
      marker.clone().add(new THREE.Vector3(0,.087,0)),.019,'#72b9a7',367+side),rune);

    for(let i=0;i<7;i++) {
      const angle=TAU*(i/7+.02),radius=.67+noise(side*13+i)*.40;
      const width=.43+noise(i*47+side)*.53;
      const y=.21+.07*noise(i+42);
      const rock=block(width,y*2,.40+noise(37*i+side)*.33,.096,i%3?'#656063':'#514c4e',377+i*13+side)
        .rotateY(1.47*i).translate(stoneX+radius*Math.sin(angle),y,stoneZ+radius*Math.cos(angle)*.92);
      add(toes,'Angular small root footing stone',rock,stones);
    }
    add(toes,'Broad back foot of arch',block(1.44,.36,1.54,.105,'#545053',390+side)
      .rotateY(side*.22).translate(side*5.02,.18,-1.14),stones);
  }

  for(const side of vines) {
    const points=Array.from({length:57},(_,i)=>vinePoint(i/56,side));
    add(tendrils,'Braided continuous briar vine',roundSweep(points,72,.131,7,side===1?'#61603b':'#55563a',401+side),growth);
    const thinner=points.map((point,index)=>point.clone().add(new THREE.Vector3(0,-.08,.10*Math.sin(index*.36))));
    add(tendrils,'Second twisting vine strand',roundSweep(thinner,60,.077,6,'#68613b',409+side),growth);
    for(let i=1;i<18;i++) {
      const t=i/18+.012*Math.sin(i*5), base=vinePoint(t,side);
      const angle=Math.PI*t;
      const dir=new THREE.Vector3(.72*Math.cos(angle),.62*Math.sin(angle)+.09,side*.46).normalize();
      base.addScaledVector(dir,.084);
      add(barbs,'Pointed briar spur',thorn(base,dir,.048+.016*(i%3),.148+.051*(i%3),430+i+side),growth);
    }
    for(const [i,t] of [.035,.148,.267,.435,.61,.79,.918,.98].entries()) {
      const center=vinePoint(t,side);
      const angle=Math.PI*t,out=new THREE.Vector3(Math.cos(angle),Math.sin(angle),0);
      for(let j=0;j<3;j++) {
        const direction=out.clone().multiplyScalar(.74).add(new THREE.Vector3(j*.48-.45,.15-.24*j,side*.28)).normalize();
        const leafCenter=center.clone().addScaledVector(direction,.214+.022*j);
        const size=.279+(i%3)*.037;
        const leaf=new THREE.IcosahedronGeometry(1,0).scale(.135+.010*j,size,.028)
          .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),direction))
          .translate(...leafCenter.toArray());
        add(leaves,'Folded ivy leaf',paint(leaf,['#465039','#546044','#68683a'][(i+j)%3],461+i*7+j),growth);
      }
    }
  }

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const measured=bounds.getSize(new THREE.Vector3());
  const size=new THREE.Vector3(12,5.5,4).divide(measured);
  const center=bounds.getCenter(new THREE.Vector3());
  for(const mesh of Object.values(meshes)) {
    mesh.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  }
  for(const node of Object.values(nodes)) {
    const box=new THREE.Box3().setFromObject(node,true);
    const pivot=box.getCenter(new THREE.Vector3());
    pivot.y=box.min.y;
    node.position.copy(pivot);
    node.children.forEach(child=>child.position.sub(pivot));
  }
  const entry=new THREE.Object3D();
  entry.name='PitGateCenter';
  root.add(entry);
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
      if(!packed) throw new Error('Could not batch pit gateway material '+material.name);
      const mesh=new THREE.Mesh(packed,material);
      mesh.name=material.name.replaceAll(' ','_');
      root.add(mesh);
    }
    for(const mesh of Object.values(meshes)) mesh.geometry.dispose();
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{entry},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,new THREE.Box3().setFromObject(node,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,[node]])),
    }});
  }
  return root;
}
