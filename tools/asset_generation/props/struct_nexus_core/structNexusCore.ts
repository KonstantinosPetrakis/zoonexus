import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface NexusCoreOptions {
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

function face(geometry: THREE.BufferGeometry, yaw: number, x: number, y: number, z: number) {
  return geometry.translate(x, y, z).rotateY(yaw);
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

function crystalShape(red: boolean) {
  const position: number[] = [];
  const uv: number[] = [];
  const colors: number[] = [];
  const hues = (red ? ['#ff7eb6', '#e93e89', '#ffadc8', '#dc266c', '#ed4e9e', '#b91b62'] :
    ['#4edbdf', '#1295b5', '#87ecdf', '#16a1bd', '#4bd5e1', '#05678a']).map(color => new THREE.Color(color));
  const points = Array.from({ length: 6 }, (_, i) => {
    const angle = Math.PI * (i / 3 + 1 / 12);
    return new THREE.Vector3(Math.sin(angle) * .59, 0, Math.cos(angle) * .59);
  });
  const rails = points.map((vector, index) => new THREE.Vector3(vector.x * .85, index % 2 ? .16 : .23, vector.z * .85));
  const tip = new THREE.Vector3(0, .7, 0);
  const tail = new THREE.Vector3(0, -.7, 0);
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, hue: THREE.Color, shade: number) => {
    position.push(...a.toArray(), ...b.toArray(), ...c.toArray());
    uv.push(0, 0, 1, 0, .5, 1);
    colors.push(...hue.clone().multiplyScalar(shade).toArray(), ...hue.toArray(), ...hue.clone().multiplyScalar(.78).toArray());
  };
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    tri(points[i], points[j], rails[i], hues[i], .77);
    tri(points[j], rails[j], rails[i], hues[i], .92);
    tri(rails[i], rails[j], tip, hues[i], 1.19);
    tri(points[j], points[i], tail, hues[(i + 2) % 6], .85);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}


const TAU = Math.PI * 2;
const APEX_CENTER = 4.40;
const CURVE_RADIUS = 3.85;

function armFrame(t: number) {
  const start = -7 * Math.PI / 180;
  const angle = start + (63 * Math.PI / 180) * t;
  const radial = 2.69 + CURVE_RADIUS * (Math.cos(angle) - Math.cos(start));
  const y = .88 + CURVE_RADIUS * (Math.sin(angle) - Math.sin(start));
  const outward = new THREE.Vector3(0, Math.sin(angle), Math.cos(angle));
  return { center: new THREE.Vector3(0, y, radial), outward };
}

function joist(t0: number, t1: number, rows: number, padding: number, color: string, seed: number) {
  const crossSection = [[-.85,-1],[.85,-1],[1,-.68],[1,.68],[.85,1],[-.85,1],[-1,.68],[-1,-.68]];
  const vertices: THREE.Vector3[][] = [];
  for (let i = 0; i <= rows; i++) {
    const t = THREE.MathUtils.lerp(t0,t1,i/rows);
    const {center,outward} = armFrame(t);
    const roundTip = THREE.MathUtils.lerp(1, .23, THREE.MathUtils.smoothstep(t,.925,1));
    const halfWidth = (.367 - .116 * t) * roundTip + padding;
    const depth = (.263 - .149 * t) * roundTip + padding;
    vertices.push(crossSection.map(([x,d]) => center.clone().addScaledVector(outward,d*depth).add(new THREE.Vector3(x*halfWidth,0,0))));
  }
  const positions: number[] = [];
  const uv: number[] = [];
  function triangle(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, ua: number, ub: number, va: number, vb: number, upper: boolean) {
    positions.push(...a.toArray(),...b.toArray(),...c.toArray());
    if(upper) uv.push(ua,va,ua,vb,ub,vb);
    else uv.push(ua,va,ub,vb,ub,va);
  }
  for(let i=0;i<rows;i++) {
    const base = t0+(t1-t0)*i/rows, next = t0+(t1-t0)*(i+1)/rows;
    for(let j=0;j<8;j++) {
      const k=(j+1)%8;
      const a=vertices[i][j], b=vertices[i][k], c=vertices[i+1][k], d=vertices[i+1][j];
      triangle(a,c,b,j/8,(j+1)/8,base,next,false);
      triangle(a,d,c,j/8,(j+1)/8,base,next,true);
    }
  }
  for(let j=1;j<7;j++) {
    triangle(vertices[0][0],vertices[0][j],vertices[0][j+1],0,1,0,1,false);
    triangle(vertices[rows][0],vertices[rows][j+1],vertices[rows][j],0,1,0,1,true);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.computeVertexNormals();
  return paint(geometry,color,seed);
}

function ringStone(inner: number, outer: number, start: number, end: number, base: number, height: number, color: string, seed: number) {
  const rim = (radius: number, angle: number) => [radius*Math.sin(angle),radius*Math.cos(angle)] as const;
  const outline = [rim(inner,start),rim(outer,start),rim(outer,(start+end)/2),
    rim(outer,end),rim(inner,end),rim(inner,(start+end)/2)];
  return plate(outline,height,.018,color,seed).rotateX(Math.PI/2).translate(0,base+height,0);
}

function nexusIdle() {
  const q=new THREE.Vector3(0,1,0);
  const times=[0,2.5,5,7.5,10];
  const spin=new THREE.QuaternionKeyframeTrack('NexusCrystal.quaternion',times,times.flatMap((_,i)=>
    new THREE.Quaternion().setFromAxisAngle(q,i*Math.PI/2).toArray()));
  const hover=new THREE.VectorKeyframeTrack('NexusCrystal.position',times,[0,APEX_CENTER,0,0,APEX_CENTER+.095,0,
    0,APEX_CENTER+.05,0,0,APEX_CENTER+.117,0,0,APEX_CENTER,0]);
  return new THREE.AnimationClip('idle',10,[spin,hover]);
}

export function createNexusCoreModel(options: NexusCoreOptions = {}): THREE.Group {
  const red=options.variant==='red';
  const root=new THREE.Group();
  root.name='Struct_nexus_core';
  const frame=new THREE.Group();
  root.add(frame);
  const colors=['#4d4744','#574d47','#625349','#534d48','#494544'];
  const grain=grainTexture();
  grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  const stone=new THREE.MeshStandardMaterial({name:'Weathered warm slate',map:ashlarTexture(),vertexColors:true,color:'#d0c2b8',roughness:.87});
  const oak=new THREE.MeshStandardMaterial({name:'Bent laminated oak',map:grain,vertexColors:true,color:'#ffd59a',roughness:.77});
  const iron=new THREE.MeshStandardMaterial({name:'Forged iron and bronze carving',vertexColors:true,roughness:.64,metalness:.32});
  const rune=new THREE.MeshStandardMaterial({name:'Nexus ring inset',color:red?'#ff8bb6':'#30d1d0',vertexColors:true,
    roughness:.63,emissive:red?'#b7195b':'#008786',emissiveIntensity:.31});
  const gem=new THREE.MeshStandardMaterial({name:red?'Ruby nexus crystal':'Cyan nexus crystal',color:red?'#ff9cd2':'#04dbee',
    vertexColors:true,emissive:red?'#c02566':'#00b6be',emissiveIntensity:.43,roughness:.51,metalness:.25});
  for(const material of [stone,oak,iron,rune,gem]) material.wireframe=options.wireframe??false;

  const nodes: Record<string,THREE.Group>={};
  const meshes: Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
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
    return mesh;
  }

  const base=group('outer-dais'), steps=group('inner-step'), paving=group('ring-paving');
  const altar=group('inner-altar'), detail=group('harvest-panel'), arch=group('oak-buttresses');
  const shoes=group('root-shoes'), bands=group('arch-bands'), fasteners=group('arm-fasteners');
  const inlay=group('team-inlay'), core=group('nexus-crystal');

  add(base,'Solid outer circular foundation',
    octagon([[0,0],[0,3.20],[.048,3.242],[.328,3.23],[.365,3.19],[.365,0]],'#4c4a44',17,36),stone);
  add(steps,'Broad inner circular step',
    octagon([[.31,0],[.31,2.96],[.359,3.002],[.807,2.978],[.878,2.92],[.878,0]],'#514743',24,36),stone);
  for(const [index,radius,y,height,inner] of [[0,3.226,.02,.285,2.96],[1,2.975,.363,.424,2.689]]) {
    for(let i=0;i<28;i++) {
      const start=(i+.005+index*.25)*TAU/28,end=start+TAU/28-.007;
      const tile=ringStone(inner,radius,start,end,y,height,colors[(i+index*2)%5],60+i);
      add(index===0?base:steps,'Chiseled curved edge block',tile,stone);
    }
  }
  for(let ring=0;ring<3;ring++) {
    const inner=1.05+ring*.62,outer=inner+.611;
    const count=16+ring*4;
    for(let i=0;i<count;i++) {
      const start=(i+ring*.37)*TAU/count+.005,end=start+TAU/count-.009;
      add(paving,'Radial slab in the courtyard',ringStone(inner,outer,start,end,.838,.043,colors[(i*7+ring)%5],100+ring*32+i),stone);
    }
  }
  add(altar,'Central low carved altar skirt',
    octagon([[.84,0],[.84,1.09],[.89,1.145],[.999,1.145],[1.024,1.09],[1.024,0]],'#504746',200,28),stone);
  add(altar,'Raised altar drum',
    octagon([[.99,0],[.99,1.08],[1.02,1.082],[1.452,1.082],[1.452,0]],'#554f48',211,28),stone);
  add(altar,'Independent bevel cap on altar drum',
    octagon([[1.385,0],[1.385,1.077],[1.45,1.137],[1.53,1.133],[1.567,1.091],[1.567,0]],'#5a514c',212,28),stone);
  for(let i=0;i<16;i++) {
    const start=i*TAU/16+.01,end=start+TAU/16-.014;
    add(altar,'Beveled edging under the glowing inlay',ringStone(.92,1.11,start,end,1.415,.12,colors[i%5],230+i),stone);
  }
  add(inlay,'Thin glowing stonework ring',
    octagon([[1.554,.775],[1.554,.814],[1.577,.814],[1.577,.775],[1.554,.775]],'#a5eeeb',251,48),rune);

  const plaque=[[-1.17,-.17],[1.17,-.17],[1.05,.15],[.87,.28],[-.87,.28],[-1.05,.15]] as const;
  const rear= [0,Math.PI];
  for(const yaw of rear) {
    add(detail,'Carved stepped harvest plaque',face(plate(plaque,.065,.043,'#4e4540',260),
      yaw,0,.34,3.16),stone);
    for(const [x,sign] of [[-.29,-1],[0,0],[.29,1]]) {
      const from=new THREE.Vector3(x*.52,.24,3.28);
      const to=new THREE.Vector3(x,.58,3.282);
      add(detail,'Stem of harvest relief',line(from,to,.016,'#bb8b49',273).rotateY(yaw),iron);
      for(let i=0;i<3;i++) {
        for(const side of [-1,1]) {
          const section=from.clone().lerp(to,.34+i*.18);
          const spot=[[0,0],[side*.052,.020],[side*.077,.105],[side*.040,.104],[side*.013,.063]] as const;
          const seed=plate(spot,.012,.005,'#bc8c4d',284+i).rotateZ(-sign*.36).translate(...section.toArray());
          add(detail,'Carved copper wheat grain',seed.rotateY(yaw),iron);
        }
      }
    }
  }

  for(let quadrant=0;quadrant<4;quadrant++) {
    const yaw=Math.PI/4+quadrant*TAU/4;
    add(shoes,'Chamfered boot on the dais',face(block(.87,.31,.67,.072,'#443f3d',333+quadrant),yaw,0,.99,2.69),iron);
    const arm=joist(0,1,24,0,'#a8733a',350+quadrant);
    add(arch,'Oak buttress '+(quadrant+1),arm.rotateY(yaw),oak);
    add(bands,'Iron reinforcement strap',joist(.435,.499,3,.052,'#504744',365+quadrant).rotateY(yaw),iron);
    const {center,outward}=armFrame(.466);
    center.addScaledVector(outward,.277);
    for(const x of [-.218,0,.218]) {
      const rivet=paint(new THREE.IcosahedronGeometry(.047,0),'#857259',364+quadrant);
      add(fasteners,'Forged mid-arch fastener',face(rivet,yaw,x,center.y,center.z),iron);
      const toe=paint(new THREE.IcosahedronGeometry(.053,0),'#766c5d',381+quadrant);
      add(fasteners,'Iron anchor boot fastener',face(toe,yaw,x,1.02,3.022),iron);
    }
  }

  const nearBounds=new THREE.Box3().setFromObject(frame,true);
  const footprintSize=nearBounds.getSize(new THREE.Vector3());
  const footprintCenter=nearBounds.getCenter(new THREE.Vector3());
  for(const mesh of Object.values(meshes)) {
    mesh.geometry.translate(-footprintCenter.x,0,-footprintCenter.z).scale(6.5/footprintSize.x,1,6.5/footprintSize.z);
  }
  const jewel=add(core,'NexusCrystal',crystalShape(red).scale(1.37,1.20/.7,1.37),gem);
  jewel.position.y=APEX_CENTER;
  const anchor=new THREE.Object3D();
  anchor.name='NexusEffectOrigin'; anchor.position.y=APEX_CENTER;
  root.add(anchor);
  root.animations=[nexusIdle()];

  for(const node of Object.values(nodes)) {
    if(node===core) continue;
    const bounds=new THREE.Box3().setFromObject(node,true);
    const pivot=bounds.getCenter(new THREE.Vector3());
    pivot.y=bounds.min.y;
    node.position.copy(pivot);
    node.children.forEach(child=>child.position.sub(pivot));
  }
  root.updateMatrixWorld(true);
  if(options.mergeForExport) {
    const batches=new Map<THREE.MeshStandardMaterial,THREE.BufferGeometry[]>();
    jewel.removeFromParent(); root.add(jewel);
    for(const mesh of Object.values(meshes)) {
      if(mesh===jewel) continue;
      const batch=batches.get(mesh.material)??[];
      batch.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      batches.set(mesh.material,batch);
    }
    frame.removeFromParent();
    for(const [material,batch] of batches) {
      const packed=mergeGeometries(batch);
      batch.forEach(geometry=>geometry.dispose());
      if(!packed) throw new Error('Could not batch nexus core material '+material.name);
      const mesh=new THREE.Mesh(packed,material);
      mesh.name=material.name.replaceAll(' ','_');
      root.add(mesh);
    }
    for(const mesh of Object.values(meshes)) if(mesh!==jewel) mesh.geometry.dispose();
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{effectOrigin:anchor},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,new THREE.Box3().setFromObject(node,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,[node]])),
    }});
  }
  return root;
}
