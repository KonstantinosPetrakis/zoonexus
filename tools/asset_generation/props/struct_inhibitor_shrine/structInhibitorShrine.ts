import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface InhibitorShrineOptions {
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


const DEG = Math.PI / 180;
const HEX = Math.PI / 3;
const CORE_Y = 3.70;
const GEAR_Y = 2.13;

function pedestal(profile: ReadonlyArray<readonly [number, number]>, color: string, seed: number) {
  return octagon(profile, color, seed, 6);
}

function markedRing(inner: number, outer: number, y: number, color: string, seed: number) {
  return octagon([[y-.025,inner],[y-.025,outer],[y,outer],[y,inner],[y-.025,inner]],
    color,seed,36);
}

function shrineClips() {
  const up = new THREE.Vector3(0,1,0);
  const times = [0,2,4,6,8];
  const spin = (target: string, sign: number) => new THREE.QuaternionKeyframeTrack(
    target + '.quaternion', times, times.flatMap((_, index) =>
      new THREE.Quaternion().setFromAxisAngle(up, sign * index * Math.PI/2).toArray()));
  const float = new THREE.VectorKeyframeTrack('ShrineCrystal.position', times,
    [0,CORE_Y,0, 0,CORE_Y+.10,0, 0,CORE_Y+.03,0, 0,CORE_Y+.075,0, 0,CORE_Y,0]);
  return [new THREE.AnimationClip('idle', 8, [spin('ShrineCrystal',1),spin('ShrineMillstone',-1),float])];
}

export function createInhibitorShrineModel(options: InhibitorShrineOptions = {}): THREE.Group {
  const red = options.variant === 'red';
  const root = new THREE.Group();
  root.name = 'Struct_inhibitor_shrine';
  const stone = new THREE.MeshStandardMaterial({name:'Moss-flecked sandstone',color:'#d2c6b3',map:ashlarTexture(),vertexColors:true,roughness:.88});
  const iron = new THREE.MeshStandardMaterial({name:'Mottled iron and brass armour',vertexColors:true,roughness:.69,metalness:.28});
  const brass = new THREE.MeshStandardMaterial({name:'Harvest gold millstone brass',color:'#dcba85',vertexColors:true,roughness:.56,metalness:.36});
  const slate = new THREE.MeshStandardMaterial({name:'Slate rotary milling plate',color:'#c5ccc6',vertexColors:true,roughness:.86});
  const gem = new THREE.MeshStandardMaterial({name:red?'Rose inhibitor crystal':'Cyan inhibitor crystal',
    color:red?'#ffaacd':'#03e4f2',vertexColors:true,emissive:red?'#c9246a':'#00bfcc',emissiveIntensity:.42,roughness:.53,metalness:.18});
  for (const material of [stone,iron,brass,slate,gem]) material.wireframe=options.wireframe??false;

  const frame = new THREE.Group(), wheel = new THREE.Group(), crystalHolder = new THREE.Group();
  wheel.name = 'ShrineMillstone';
  wheel.position.y = GEAR_Y;
  root.add(frame,wheel,crystalHolder);
  const nodes: Record<string, THREE.Group> = {};
  const meshes: Record<string, THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>> = {};
  function group(id: string, parent: THREE.Object3D = frame) {
    const node = new THREE.Group();
    node.name = id;
    node.userData.componentId = id;
    nodes[id] = node;
    parent.add(node);
    return node;
  }
  function add(node: THREE.Group, name: string, geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial) {
    const mesh = new THREE.Mesh(geometry,material);
    mesh.name = name;
    mesh.userData.componentId = node.name;
    mesh.castShadow = options.castShadow ?? false;
    mesh.receiveShadow = options.receiveShadow ?? false;
    meshes[node.name+'-'+node.children.length] = mesh;
    node.add(mesh);
    return mesh;
  }

  const foot = group('ground-step'), middle = group('hexagonal-wall'), top = group('stone-lip');
  const guards = group('corner-guards'), panels = group('wheat-plaques'), shaft = group('static-bearing');
  const ring = group('millstone-rim',wheel), teeth = group('brass-teeth',wheel);
  const facePlate = group('slate-disk',wheel), inlay = group('harvest-inlays',wheel);
  const core = group('levitating-core',crystalHolder);
  const r = 1.9 * Math.cos(Math.PI/6);
  add(foot,'Broad chiseled hexagonal footing',pedestal([[0,0],[0,r-.027],[.045,r],[.365,r-.082],[.425,r-.143],[.425,0]],'#797064',4),stone);
  add(middle,'Heavy tapered pedestal courses',pedestal([[.36,0],[.36,1.48],[.50,1.48],[.615,1.43],[1.51,1.28],[1.66,1.25],[1.66,0]],'#7d7568',8),stone);
  add(top,'Beveled upper load-bearing ledge',pedestal([[1.49,0],[1.49,1.28],[1.535,1.33],[1.738,1.33],[1.8,1.267],[1.8,0]],'#948576',13),stone);
  add(shaft,'Machined dark gear seat',octagon([[1.74,0],[1.74,.94],[1.8,.96],[1.91,.96],[1.93,.93],[1.93,0]],'#42464a',15,24),iron);
  add(shaft,'Lower gold axle collar',octagon([[1.92,0],[1.92,.19],[1.97,.23],[2.23,.23],
    [2.28,.21],[2.28,0]],'#9f6f39',16,12),iron);
  add(shaft,'Straight bronze axle',octagon([[2.23,0],[2.23,.176],[2.72,.176],[2.76,.157],[2.76,0]],
    '#a9763c',19,12),iron);
  add(shaft,'Chamfered upper bronze bearing button',octagon([[2.69,0],[2.69,.17],[2.72,.18],[2.78,.18],
    [2.82,.145],[2.82,0]],'#ae7f48',21,12),iron);
  const footTints = ['#756959','#867564','#837665','#72695d'];
  for (let i=0;i<6;i++) {
    const yaw=HEX*i;
    for (const [y,z,width,depth] of [[.236,1.505,1.80,.20],[1.64,1.251,1.45,.14]]) {
      for (let j=0;j<3;j++) {
        const w=width/3, x=w*(j-1);
        add(y<1?foot:top,'Outer edge ashlar course',face(block(w-.026,.20,depth,.031,footTints[(i+j)%4],61+i*7+j),
          yaw,x,y,z),stone);
      }
    }

    const panel = [[-.57,.54],[.57,.54],[.50,1.40],[-.50,1.40]] as const;
    const inset = [[-.48,.61],[.48,.61],[.425,1.33],[-.425,1.33]] as const;
    function onWall(geometry: THREE.BufferGeometry, lift: number) {
      const pos=geometry.getAttribute('position');
      for(let j=0;j<pos.count;j++) pos.setZ(j,pos.getZ(j)+1.41-.155*(pos.getY(j)-.62)+lift);
      geometry.computeVertexNormals();
      return geometry.rotateY(yaw);
    }
    add(panels,'Chamfered shrine plaque',onWall(plate(panel,.050,.030,'#8b7d6b',i+110),-.045),stone);
    add(panels,'Inset shade within stone frame',onWall(plate(inset,.043,.016,'#675e52',i+124),.005),stone);
    add(panels,'Upright wheat relief stem',
      onWall(line(new THREE.Vector3(0,.68,0),new THREE.Vector3(0,1.24,0),.025,'#a59277',i+141),.066),stone);
    for(const sign of [-1,1]) {
      const main = [[0,0],[sign*.12,.03],[sign*.25,.18],[sign*.37,.258],[sign*.18,.229],[sign*.07,.126]] as const;
      add(panels,'Curled wheat relief blade',onWall(plate(main,.029,.006,'#9d8c72',i+152).translate(0,.67,0),.043),stone);
      const seed=[[0,0],[sign*.083,.029],[sign*.125,.080],[sign*.133,.144],[sign*.051,.107],[sign*.018,.064]] as const;
      for(let j=0;j<3;j++) add(panels,'Rising wheat kernel in plaque',
        onWall(plate(seed,.032,.006,'#a29176',i*9+j+160).translate(0,.82+.12*j,0),.054),stone);
    }

    const guardYaw=yaw+Math.PI/6;
    for(const [y,z,h] of [[.21,1.755,.39],[1.63,1.443,.42]]) {
      const guard=block(.28,h,.27,.038,'#465361',300+i);
      add(guards,'Iron heel cap on masonry corner',face(guard,guardYaw,0,y,z),iron);
      const badge=[[-.067,.136],[.067,.136],[.067,-.075],[0,-.153],[-.067,-.075]] as const;
      add(guards,'Shield-shaped brass tab',face(plate(badge,.021,.010,'#be9251',315+i),guardYaw,0,y,z+.133),iron);
    }
  }
  const bounds = new THREE.Box3().setFromObject(frame,true);
  const center = bounds.getCenter(new THREE.Vector3());
  const measured = bounds.getSize(new THREE.Vector3());
  const scaleX = 3.8 / measured.x, scaleZ = 3.8 / measured.z;
  for(const mesh of Object.values(meshes)) {
    if (mesh.parent?.parent !== frame) continue;
    mesh.geometry.translate(-center.x,0,-center.z).scale(scaleX,1,scaleZ);
  }

  add(ring,'Thirty-six facet mill ring',octagon([[-.21,0],[-.21,1.04],[-.16,1.13],[.16,1.13],
    [.21,1.08],[.21,0]],'#b9863d',381,36),brass);
  add(facePlate,'Inset engraved slate disk',octagon([[.16,0],[.16,1.026],[.217,1.026],[.217,0]],'#5b5d57',404,36),slate);
  for(let i=0;i<12;i++) {
    const xz=.106*Math.sin(i*4);
    add(teeth,'Beveled millwheel tooth',face(block(.233,.31,.310,.040,i%2?'#c79546':'#d2a057',420+i),
      i*Math.PI/6,0,-.014+xz*.05,1.085),brass);
  }

  add(inlay,'Outer gold hairline in the slate',markedRing(.949,.970,.222,'#cda459',432),brass);
  add(inlay,'Inner gold line framing the axle',markedRing(.396,.414,.224,'#bd9454',433),brass);
  for(let i=0;i<6;i++) {
    const yaw=HEX*i;
    const stalk=line(new THREE.Vector3(0,.222,.48),new THREE.Vector3(0,.222,.88),.013,'#d6aa5b',438+i);
    add(inlay,'Slate inlaid wheat stem',stalk.rotateY(yaw),brass);
    for(const side of [-1,1]) {
      const kernel=[[0,0],[side*.053,.028],[side*.082,.100],[side*.025,.099]] as const;
      for(let j=0;j<3;j++) {
        const leaf=plate(kernel,.008,.004,'#d0a35d',448+i*13+j).rotateX(-90*DEG)
          .translate(0,.218,.53+j*.097).rotateY(yaw);
        add(inlay,'Brass kernel set into the slate',leaf,brass);
      }
    }
  }

  const jewel=add(core,'ShrineCrystal',crystalShape(red).scale(.80,.8/.7,.80),gem);
  jewel.position.y=CORE_Y;
  const anchor=new THREE.Object3D();
  anchor.name='InhibitorEffectOrigin';
  anchor.position.y=CORE_Y;
  root.add(anchor);
  root.animations=shrineClips();
  root.updateMatrixWorld(true);

  for(const node of Object.values(nodes)) {
    if (node===core) continue;
    const pivot=new THREE.Box3().setFromObject(node,true).getCenter(new THREE.Vector3());
    node.parent!.worldToLocal(pivot);
    node.position.copy(pivot);
    node.children.forEach(child=>child.position.sub(pivot));
  }
  root.updateMatrixWorld(true);
  if (options.mergeForExport) {
    const batches=new Map<THREE.MeshStandardMaterial, THREE.BufferGeometry[]>();
    const inverseWheel=wheel.matrixWorld.clone().invert();
    jewel.removeFromParent();
    root.add(jewel);
    for(const mesh of Object.values(meshes)) {
      if(mesh===jewel) continue;
      const transform=mesh.matrixWorld.clone();
      if(mesh.material===brass||mesh.material===slate) transform.premultiply(inverseWheel);
      const batch=batches.get(mesh.material)??[];
      batch.push(mesh.geometry.clone().applyMatrix4(transform));
      batches.set(mesh.material,batch);
    }
    frame.removeFromParent();
    for (const entry of Object.values(nodes)) if(entry.parent===wheel) entry.removeFromParent();
    crystalHolder.removeFromParent();
    for(const [material,batch] of batches) {
      const packed=mergeGeometries(batch);
      batch.forEach(geometry=>geometry.dispose());
      if(!packed) throw new Error('Could not batch inhibitor material ' + material.name);
      const mesh=new THREE.Mesh(packed,material);
      mesh.name=material.name.replaceAll(' ','_');
      if(material===brass||material===slate) wheel.add(mesh);
      else root.add(mesh);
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
