import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface ScarecrowDecoyOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

function seeded(seed: number): number {
  const value = Math.sin(seed * 723.928) * 14234.728;
  return value - Math.floor(value);
}

function tint(geometry: THREE.BufferGeometry, color: string, seed: number, variation = .16) {
  const buffer = geometry.index ? geometry.toNonIndexed() : geometry;
  if (buffer !== geometry) geometry.dispose();
  const positions = buffer.getAttribute('position');
  const rgb = new Float32Array(positions.count * 3);
  const pigment = new THREE.Color(color);
  for (let i = 0; i < positions.count; i++) {
    const brightness = 1 - variation * .5 + seeded(seed + Math.floor(i / 3) * 29) * variation;
    rgb.set([pigment.r * brightness, pigment.g * brightness, pigment.b * brightness], i * 3);
  }
  buffer.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  buffer.clearGroups();
  return buffer;
}

function bake(
  name: string,
  style: (x: number, y: number, unit: number) => number,
) {
  const canvas = document.createElement('canvas');
  const resolution = 128;
  canvas.width = canvas.height = resolution;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not paint procedural map');
  const image = ctx.createImageData(resolution, resolution);
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      const tone = style(x, y, seeded(x * 224 + y * 769));
      const i = (y * resolution + x) * 4;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = tone;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = name;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

type XYZ = [number, number, number];
const vec = (xyz: XYZ) => new THREE.Vector3(...xyz);
const UP = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;

function rod(from: XYZ, to: XYZ, start: number, end: number, sides = 6) {
  const a = vec(from), b = vec(to);
  const axis = b.clone().sub(a);
  return new THREE.CylinderGeometry(end, start, axis.length(), sides)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, axis.normalize()))
    .translate(...a.lerp(b, .5).toArray());
}

type ClothRing = [number, number, number, number?, number?];

function shapedCloth(rings: ClothRing[], sides: number, warp: number, brimLift = 0) {
  const xyz: number[] = [];
  const uv: number[] = [];
  function put(row: number, side: number) {
    const [y, rx, rz, x = 0, z = 0] = rings[row];
    const angle = TAU * (side % sides) / sides;
    const fold = 1 + warp * .46 * Math.cos(5 * angle + row * .19) + warp * .50 * Math.sin(3 * angle + .5);
    const wave = rx > 0 ? warp * rx * (.7 * Math.cos(angle) + .28 * Math.sin(angle * 5)) : 0;
    const frontLift = brimLift * Math.max(0,-Math.sin(angle)) ** .68 * Math.min(1,rz/.32);
    xyz.push(x + rx * Math.cos(angle) * fold, y + wave + frontLift, z - rz * Math.sin(angle) * fold);
    uv.push(side / sides * 1.1, row / (rings.length - 1));
  }
  for (let j = 1; j < rings.length; j++) {
    for (let i = 0; i < sides; i++) {
      if (rings[j-1][1]) {
        put(j-1,i); put(j-1,i+1); put(j,i+1);
      }
      if (rings[j][1]) {
        put(j-1,i); put(j,i+1); put(j,i);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
  geometry.computeVertexNormals();
  return geometry;
}

function patch(w: number, h: number, point: XYZ, turn: number) {
  const shape = new THREE.Shape();
  shape.moveTo(-w*.53,-h*.46);
  shape.lineTo(w*.46,-h*.50);
  shape.lineTo(w*.53,h*.38);
  shape.lineTo(w*.33,h*.49);
  shape.lineTo(-w*.44,h*.47);
  shape.closePath();
  const mesh = new THREE.ExtrudeGeometry(shape,{depth:.007,steps:1,bevelEnabled:true,bevelSize:.008,bevelThickness:.005,bevelSegments:1});
  return mesh.rotateZ(turn).translate(...point);
}

function loop(x: number, y: number, rx: number, rz: number, mouth = .019) {
  return new THREE.TorusGeometry(1, mouth / rx, 5, 20)
    .rotateX(Math.PI / 2).scale(rx, rx, rz).translate(x,y,0);
}

function cuff(side: number, center: XYZ, length: number) {
  const shell = shapedCloth([
    [-.018,0,0],[-.016,.129,.122],[length*.32,.124,.108],[length*.71,.150,.142],
    [length*.94,.130,.126],[length,.119,.112],[length,.098,.093],[length*.75,.089,.082],
    [length*.53,.082,.071],[length*.52,0,0],
  ],12,.11);
  const angle = side < 0 ? 2.24 : -1.80;
  return shell.rotateZ(angle).translate(...center);
}

function bentCrown() {
  const knots: XYZ[] = [[-.027,2.151,0],[-.011,2.237,0],[.035,2.326,0],[.112,2.425,-.007],
    [.208,2.5,-.009],[.280,2.496,.003],[.336,2.446,.016],[.369,2.396,.036]];
  const radii = [.226,.219,.166,.111,.071,.043,.026,.004];
  const curve = new THREE.CatmullRomCurve3(knots.map(vec));
  const segments = 13;
  const sides = 16;
  const frames = curve.computeFrenetFrames(segments,false);
  const xyz: number[] = [];
  const uv: number[] = [];
  function put(j: number, i: number, cap = false) {
    const u = j/segments;
    const k = u*(knots.length-1);
    const left = Math.min(knots.length-2,Math.floor(k));
    const r = cap ? 0 : THREE.MathUtils.lerp(radii[left],radii[left+1],k-left);
    const angle = TAU*(i%sides)/sides;
    const p = curve.getPoint(u)
      .addScaledVector(frames.normals[j],Math.cos(angle)*r*.88)
      .addScaledVector(frames.binormals[j],Math.sin(angle)*r*(1+.042*Math.cos(3*angle)));
    xyz.push(...p.toArray());uv.push(i/sides,u);
  }
  for (let i=0;i<sides;i++) {
    for (let j=0;j<segments;j++) {
      put(j,i);put(j,i+1);put(j+1,i+1);
      put(j,i);put(j+1,i+1);put(j+1,i);
    }
    put(0,i,true);put(0,i+1);put(0,i);
    put(segments,i,true);put(segments,i);put(segments,i+1);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  return g;
}

function ribbedPumpkin() {
  const g = new THREE.SphereGeometry(1, 30, 12);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i),p.getX(i));
    const makeRib = 1 + .082 * Math.cos(a * 10);
    p.setXYZ(i, p.getX(i) * makeRib, p.getY(i), p.getZ(i) * makeRib);
  }
  g.computeVertexNormals();
  return g.scale(.249,.194,.198).rotateY(.12).translate(-.006,1.979,.021);
}

export function createScarecrowDecoyModel(options: ScarecrowDecoyOptions = {}) {
  const pumpkin = options.variant === 'pumpkin_head';
  const root = new THREE.Group();
  root.name = 'Prop_scarecrow_decoy';
  const frame = new THREE.Group();
  root.add(frame);
  const nodes: Record<string, THREE.Group> = {};
  const meshes: Record<string, THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>> = {};
  function add(id: string, name: string, geometry: THREE.BufferGeometry,
    material: THREE.MeshStandardMaterial, color: string, seed: number, variation?: number) {
    let part = nodes[id];
    if (!part) {
      part = new THREE.Group();
      part.name = id;
      part.userData.componentId = id;
      nodes[id] = part;
      frame.add(part);
    }
    const mesh = new THREE.Mesh(tint(geometry, color, seed, variation), material);
    mesh.name = name;
    mesh.userData.componentId = id;
    mesh.castShadow = options.castShadow ?? false;
    mesh.receiveShadow = options.receiveShadow ?? false;
    meshes[id + '-' + part.children.length] = mesh;
    part.add(mesh);
  }
  function finish(name: string, map?: THREE.Texture, extra: THREE.MeshStandardMaterialParameters = {}) {
    return new THREE.MeshStandardMaterial({ name, vertexColors: true, map, roughness: .94,
      wireframe: options.wireframe ?? false, ...extra });
  }

  const clothMap = bake('Criss-cross burlap threads', (x,y,n) => 207 + 24 * Math.sin(x*1.53)*Math.sin(y*1.61)
    + 17 * Math.cos(x*.42+y*.37)*Math.sin(y*.32-x*.11) + 18*n);
  const woodMap = bake('Oak grain and split straw', (x,y,n) => 202 + 18 * Math.sin(x*.51+Math.sin(y*.071)*1.4)
    + 14 * Math.cos(x*.92+y*.014) + 21*n);
  const cloth = finish('Burlap and mended coat',clothMap);
  const timber = finish('Timber and bundled straw',woodMap);
  const trim = finish('Buttons and colored head');
  const stake = 'crooked-ground-stake';
  const rails = 'crosspiece-and-collar';
  const torso = 'patched-coat';
  const arms = 'rolled-arm-cuffs';
  const straw = 'golden-straw-bundles';
  const ropes = 'waist-and-foot-bindings';
  const stitches = 'mended-patches-and-stitches';
  const head = 'stitched-sack-head';
  const hat = 'bent-straw-hat';
  const face = 'face-details';
  const post = shapedCloth([
    [0,0,0,-.137],[0,.054,.058,-.137],[.13,.067,.063,-.142],[.37,.065,.053,-.121],
    [.56,.067,.059,-.085],[.80,.079,.064,-.021],[1.01,.079,.070,.02],[1.38,.071,.067,.029],
    [1.72,.064,.059,.016],[1.91,.058,.052,.008],[1.92,0,0,.008],
  ],10,.14);
  add(stake,'Leaning split oak stake',post,timber,'#764b2b',12,.33);
  add(stake,'Raised timber knot',new THREE.IcosahedronGeometry(1,0).scale(.043,.058,.025).rotateZ(-.14)
    .translate(-.075,.578,.051),timber,'#664122',25,.22);
  add(rails,'Left crosspiece',rod([-.046,1.611,0],[-.616,1.276,0],.058,.040),timber,'#755133',5);
  add(rails,'Right crosspiece',rod([-.023,1.64,0],[.62,1.480,0],.065,.04),timber,'#795130',7);
  add(rails,'Stuffed and bound burlap collar',shapedCloth([[1.69,0,0],[1.69,.132,.119],[1.805,.148,.11],[1.83,0,0]],12,.1),cloth,'#a57545',12);
  const coat = shapedCloth([
    [.964,0,0,.017],[.931,.341,.165,.012],[1.002,.385,.186,.009],[1.152,.280,.151],
    [1.277,.216,.152,-.012],[1.381,.252,.167,-.009],[1.532,.280,.172,-.019],
    [1.657,.275,.152,-.017],[1.720,.213,.127,-.008],[1.754,.136,.112],[1.750,0,0],
  ],18,.15);
  add(torso,'Flared patchwork coat body',coat,cloth,'#88372f',11,.27);
  add(torso,'Burlap central placket',patch(.067,.674,[-.014,1.335,.182],.042),cloth,'#9e7148',17,.14);
  add(torso,'Left folded lapel',patch(.107,.245,[-.119,1.61,.153],.58),cloth,'#a24732',16);
  add(torso,'Right folded lapel',patch(.102,.253,[.090,1.61,.156],-.54),cloth,'#aa523a',13);
  add(arms,'Drooped left sleeve with rolled hollow rim',cuff(-1,[-.184,1.604,.004],.59),cloth,'#81372e',17,.29);
  add(arms,'Raised right sleeve with rolled hollow rim',cuff(1,[.157,1.665,.006],.54),cloth,'#87372e',21,.26);
  const sacks: [number, number, XYZ, number, string][] = [
    [.106,.120,[-.144,1.345,.169],.11,'#765139'],
    [.106,.137,[.146,1.535,.172],.16,'#ad8050'],
    [.129,.125,[.211,1.087,.167],.27,'#af8052'],
    [.085,.107,[-.258,1.11,-.122],.07,'#815332'],
  ];
  sacks.forEach(([x,y,position,rot,col],i) => {
    const [px,py,pz] = position;
    add(stitches,'Burlap mending patch ' + (i+1),patch(x,y,position,rot),cloth,col,7+i);
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 3; col++) {
        const dx = x * (-.34 + col * .34), dy = (row-.5)*y;
        const at = px + Math.cos(rot)*dx - Math.sin(rot)*dy;
        const height = py + Math.sin(rot)*dx + Math.cos(rot)*dy;
        add(stitches,'Woven crossing patch stitch',rod([at-.006,height-.009,pz+.014],[at+.006,height+.010,pz+.016],.005,.004,4),
          trim,'#bf915d',row*7+col);
      }
    }
  });
  for (let i = 0; i < 8; i++) {
    const y = 1.024 + .087*i;
    add(stitches,'Laced center seam',rod([-.035,y,.194],[.033,y+.014,.196],.006,.006,5),timber,'#6d4c33',21+i);
  }
  for (let row = 0; row < 2; row++) {
    add(ropes,'Double waist rope ' + (row+1),loop(-.001,1.26+row*.027,.236,.191,.017),timber,'#5f422a',20+row);
    add(ropes,'Foot binding ' + (row+1),loop(-.138,.090+row*.019,.086,.079,.015),timber,'#815931',28+row);
  }
  add(ropes,'Rope belt hanging end',rod([.137,1.321,.191],[.161,1.071,.186],.018,.012),timber,'#654830',21);
  add(ropes,'Short belt tail',rod([.161,1.312,.19],[.196,1.143,.183],.017,.010),timber,'#6a482c',22);
  const strawColors = ['#b98339','#c19147','#d4a455','#d9aa61','#a86e32'];
  for (const side of [-1,1]) {
    const x = side===-1?-.658:.668;
    const y = side===-1?1.250:1.542;
    for (let i = 0; i < 23; i++) {
      const a = TAU*i/23;
      const r = .029 + .072*seeded(i+4);
      const activeX = Math.cos(a)*r;
      const z = Math.sin(a)*r;
      const endX = x + side*(.12+.070*seeded(i+1)) + activeX*.79;
      const endY = y - .13 - .10*seeded(i+26) + activeX*.5;
      add(straw,'Straw sliver at arm ' + side,rod([x + activeX,y+.035,z],[endX,endY,z*1.45],.011+.009*seeded(i+7),.0023,4),
        timber,strawColors[i%5],55+i,.3);
    }
  }
  for (let i = 0; i < 18; i++) {
    const a=TAU*i/18+.14, r=.165 + .057*seeded(i*2);
    const x=Math.sin(a), z=Math.cos(a);
    add(straw,'Collar straw star',rod([x*.079,1.793,z*.066],[x*r,1.718+(seeded(i+11)-.35)*.086,z*r],.017,.002,4),
      timber,strawColors[(i+3)%5],62+i);
    add(straw,'Foot straw flare',rod([-.138+x*.057,.111,z*.062],[-.138+x*(r*.92),.002+seeded(i+21)*.027,z*r*.91],.013,.002,4),
      timber,strawColors[(i+1)%5],i+53);
  }
  const plume = bentCrown();
  const brim = shapedCloth([
    [2.159,0,0,-.029],[2.156,.208,.183,-.03],[2.101,.338,.281,-.025],[1.987,.514,.387,-.028],
    [2.004,.531,.396,-.027],[2.028,.511,.381,-.026],[2.139,.329,.270,-.028],[2.180,.205,.182,-.029],[2.183,0,0,-.029],
  ],24,.18,.129).rotateZ(.027).translate(.047,.004,0);
  add(hat,'Drooping asymmetric closed hat brim',brim,cloth,'#a97945',82,.28);
  add(hat,'Crooked pointed straw crown',plume,cloth,'#ac7843',85,.28);
  add(hat,'Faded brown hat band',shapedCloth([
    [2.159,0,0,-.021],[2.164,.237,.200,-.021],[2.185,.248,.203,-.020],
    [2.228,.221,.192,-.013],[2.230,0,0,-.013],
  ],18,.07),cloth,'#594b33',81,.22);
  for (let i=0;i<5;i++) {
    const x=.015+i*.038, y=2.259+i*.027, z=.174-i*.020;
    add(hat,'Crown repair stitches',rod([x-.014,y-.002,z],[x+.010,y+.020,z],.007,.006,4),
      trim,'#d19e68',22+i);
  }
  if (pumpkin) {
    add(head,'Ten-lobed pumpkin head',ribbedPumpkin(),trim,'#b35c25',74,.19);
  } else {
    add(head,'Round stuffed burlap head',new THREE.SphereGeometry(1,22,15).scale(.242,.209,.188)
      .rotateZ(-.080).translate(-.018,1.984,.026),cloth,'#a97b48',19,.17);
  }
  for (const side of [-1,1]) {
    const x=-.012 + side*.089, y=2.014+side*.013, z=.201;
    if (pumpkin) {
      const eye = new THREE.Shape();
      eye.moveTo(-.034,-.027);eye.lineTo(.036,-.021);eye.lineTo(side*.012,.030);eye.closePath();
      add(face,'Pumpkin triangular painted eye',new THREE.ExtrudeGeometry(eye,{depth:.008,bevelEnabled:false})
        .rotateY(side*.31).translate(x,y-.010,z+.014),trim,'#4b291d',27+side);
    } else {
      add(face,'Round black stitched button',new THREE.CylinderGeometry(.033,.036,.018,12).rotateX(Math.PI/2)
        .rotateY(side*.27).translate(x,y,z),trim,'#332c26',21+side);
      for (const diagonal of [-1,1]) {
        add(face,'Button cross thread',rod([x-.011,y-.010*diagonal,z+.010],[x+.011,y+.010*diagonal,z+.010],.0034,.0032,4),
          trim,'#aa8058',21+diagonal);
      }
    }
  }
  function mouth(x: number): XYZ {
    return [x-.006,1.915+2.75*x*x,.216-1.31*x*x];
  }
  for (let i=0;i<9;i++) {
    const x=-.115+i*.027;
    add(face,'Curved joined smile',rod(mouth(x),mouth(x+.026),pumpkin?.009:.0055,pumpkin?.009:.0055,5),
      trim,pumpkin?'#442617':'#483527',44+i);
    if (!pumpkin && i%2===1) {
      const [mx,my,mz]=mouth(x+.013);
      add(face,'Crossed mouth stitch',rod([mx-.007,my-.016,mz],[mx+.009,my+.016,mz],.0048,.0048,4),
        trim,'#51382a',57+i);
    }
  }
  const bounds = new THREE.Box3().setFromObject(frame, true);
  const scale = vec([1.7, 2.5, 1.0]).divide(bounds.getSize(new THREE.Vector3()));
  const center = bounds.getCenter(new THREE.Vector3());
  for (const mesh of Object.values(meshes)) {
    mesh.geometry.translate(-center.x, -bounds.min.y, -center.z).scale(scale.x, scale.y, scale.z);
  }
  for (const part of Object.values(nodes)) {
    const box = new THREE.Box3().setFromObject(part, true);
    const pivot = box.getCenter(new THREE.Vector3());
    pivot.y = box.min.y;
    part.position.copy(pivot);
    part.children.forEach((child) => child.position.sub(pivot));
  }
  const mount = new THREE.Object3D();
  mount.name = 'ScarecrowGroundPivot';
  root.add(mount);
  root.updateMatrixWorld(true);
  if (options.mergeForExport) {
    for (const material of new Set(Object.values(meshes).map((mesh) => mesh.material))) {
      const pieces = Object.values(meshes).filter((mesh) => mesh.material === material)
        .map((mesh) => mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const packed = mergeGeometries(pieces);
      pieces.forEach((piece) => piece.dispose());
      if (!packed) throw new Error('Could not batch the scarecrow decoy');
      const batch = new THREE.Mesh(packed, material);
      batch.name = material.name.replaceAll(' ', '_');
      batch.castShadow = options.castShadow ?? false;
      batch.receiveShadow = options.receiveShadow ?? false;
      root.add(batch);
    }
    frame.removeFromParent();
    Object.values(meshes).forEach((mesh) => mesh.geometry.dispose());
  } else {
    Object.defineProperty(root.userData, 'sculptRuntime', { value: {
      nodes, meshes, sockets: { mount },
      colliders: Object.fromEntries(Object.entries(nodes).map(([id, part]) => [id, new THREE.Box3().setFromObject(part, true)])),
      destructionGroups: Object.fromEntries(Object.entries(nodes).map(([id, part]) => [id, [part]])),
    } });
  }
  return root;
}

