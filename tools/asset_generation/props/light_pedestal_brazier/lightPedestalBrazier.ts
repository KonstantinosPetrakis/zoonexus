import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface StonePedestalBrazierOptions {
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

function surfaceTexture(): THREE.CanvasTexture {
  const panel = document.createElement('canvas');
  const size = 128;
  panel.width = panel.height = size;
  const context = panel.getContext('2d');
  if (!context) throw new Error('Could not build stone surface texture');
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const seam = Math.sin(x*.213+Math.cos(y*.134)*1.8)*Math.cos(y*.271+Math.sin(x*.193)*2.2);
      const fleck = Math.sin(x*.592+y*.841)*Math.cos(x*.891-y*.692);
      const tone = 201 + 24*seam + 9*fleck + 19*noise(x+y*size);
      const offset = (y * size + x) * 4;
      image.data[offset] = tone;
      image.data[offset + 1] = tone;
      image.data[offset + 2] = tone;
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(panel);
  texture.name = 'Procedural mottled slate and iron';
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


type Vertex = readonly [number, number];

const FLAME_ANCHOR = 1.242;

function loop(xy: ReadonlyArray<Vertex>, opening = false): THREE.Shape | THREE.Path {
  const path = opening ? new THREE.Path() : new THREE.Shape();
  path.moveTo(xy[0][0], xy[0][1]);
  for (const [x, y] of xy.slice(1)) path.lineTo(x, y);
  path.closePath();
  return path;
}

function carvedFace(seed: number) {
  const outline = loop([[-.142,.225],[.142,.225],[.094,.618],[.154,.895],[-.154,.895],[-.094,.618]]) as THREE.Shape;
  for (const center of [-.045,.045]) {
    outline.holes.push(loop([
      [center-.009,.283],[center-.010,.626],[center+.003,.649],[center+.013,.626],[center+.009,.283],
    ],true));
    for (const side of [-1,1]) {
      for (let i=0;i<3;i++) {
        const y=.646+i*.048;
        outline.holes.push(loop([[center+side*.010,y],[center+side*.032,y+.024],
          [center+side*.036,y+.058],[center+side*.016,y+.040]],true));
      }
    }
    outline.holes.push(loop([[center,.792],[center+.013,.818],[center,.865],[center-.013,.818]],true));
  }
  const shape = new THREE.ExtrudeGeometry(outline,{depth:.032,steps:1,curveSegments:1,
    bevelEnabled:true,bevelThickness:.0035,bevelSize:.0035,bevelSegments:1});
  shape.clearGroups();
  const points=shape.getAttribute('position');
  const thickness=Array.from({length:points.count},(_,i)=>points.getZ(i));
  for(let i=0;i<points.count;i++) {
    const y=points.getY(i);
    const wall=y<.618?.460-(y-.225)*.209:.378+(y-.618)*.387;
    points.setZ(i,points.getZ(i)+wall+.008);
  }
  shape.computeVertexNormals();
  const painted=paint(shape,'#555850',seed);
  const tint=painted.getAttribute('color');
  for(let i=0;i<tint.count;i++) {
    const shadedWall=(thickness[i]<.031&&Math.abs(points.getX(i))<.098)?.35:1;
    tint.setXYZ(i,tint.getX(i)*shadedWall,tint.getY(i)*shadedWall,tint.getZ(i)*shadedWall);
  }
  return painted;
}

function mossPatch(angle: number, radius: number, y: number, length: number, seed: number) {
  const contour: Vertex[]=[];
  const width=.055+noise(seed+31)*.047;
  for(let i=0;i<7;i++) {
    const theta=Math.PI*2*i/7;
    const ragged=.78+noise(seed+i*17)*.36;
    contour.push([Math.cos(theta)*length*ragged,Math.sin(theta)*width*ragged]);
  }
  const shape=new THREE.ExtrudeGeometry(loop(contour) as THREE.Shape,{depth:.008,steps:1,curveSegments:1,
    bevelEnabled:true,bevelThickness:.006,bevelSize:.012,bevelSegments:1});
  shape.clearGroups();
  shape.rotateX(-Math.PI/2).translate(0,y,radius).rotateY(angle);
  return paint(shape,['#56602b','#555d2c','#606b33','#464f29'][seed%4],seed);
}

function flameShape(colors: readonly string[]) {
  const bands=[
    {y:0,x:-.031,z:0,rx:.134,rz:.101,phase:.13},
    {y:.096,x:-.054,z:-.011,rx:.202,rz:.131,phase:.13},
    {y:.248,x:.003,z:.004,rx:.171,rz:.133,phase:.13},
    {y:.382,x:.025,z:.012,rx:.118,rz:.079,phase:.13},
  ];
  const marks = [0,.021,-.016,.006,-.011,.017];
  const xyz:number[]=[],uv:number[]=[],color:number[]=[];
  const points=bands.map((band,row)=>marks.map((mark,i)=>{
    const angle=i*Math.PI/3+band.phase;
    const star=1+mark*5;
    return new THREE.Vector3(band.x+Math.sin(angle)*band.rx*star*1.21,
      band.y+(row===0?0:mark*(1+row*.37)),band.z+Math.cos(angle)*band.rz*star);
  }));
  const tip=new THREE.Vector3(.282,1.8-FLAME_ANCHOR,-.045);
  const floor=new THREE.Vector3(-.031,0,0);
  function triangle(a:THREE.Vector3,b:THREE.Vector3,c:THREE.Vector3,hue:number) {
    const tint=new THREE.Color(colors[hue%colors.length]);
    for(const point of [a,b,c]) {
      xyz.push(point.x,point.y,point.z);uv.push(point.x*1.6+.5,point.y*1.5);
      const value=.77+.23*Math.sin(Math.PI*Math.min(1,point.y*1.68));
      color.push(tint.r*value,tint.g*value,tint.b*value);
    }
  }
  for(let i=0;i<6;i++) {
    const j=(i+1)%6;
    triangle(floor,points[0][j],points[0][i],0);
    for(let layer=0;layer<3;layer++) {
      const a=points[layer][i],b=points[layer][j],c=points[layer+1][j],d=points[layer+1][i];
      triangle(a,b,c,i+layer);
      triangle(a,c,d,i+layer+1);
    }
    triangle(points[3][i],points[3][j],tip,i+2);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.computeVertexNormals();
  return geometry;
}

function idleFlame(name:string) {
  const times=[0,1.2,2.4,3.6,4.8];
  const offset=[0,.033,.059,.029,0];
  const scale=[1,1.028,1.062,1.023,1];
  const position=new THREE.VectorKeyframeTrack(name+'.position',times,offset.flatMap(y=>[0,FLAME_ANCHOR+y,0]));
  const pulse=new THREE.VectorKeyframeTrack(name+'.scale',times,scale.flatMap(value=>[2-value,value,2-value]));
  return new THREE.AnimationClip('idle',4.8,[position,pulse]);
}

export function createStonePedestalBrazierModel(options:StonePedestalBrazierOptions={}) {
  const palettes={
    neutral:{color:'#ffd132',emissive:'#de6a03',facets:['#d97a08','#f18f0c','#e6860a','#ffc628','#a53e07','#c75908']},
    blue:{color:'#92faff',emissive:'#03b5bf',facets:['#26bac4','#63eff2','#22c9e7','#a5f9fa','#239bbe','#2bd5e1']},
    red:{color:'#ff9be2',emissive:'#ba28b0',facets:['#d45abd','#fb8ed6','#e154bf','#ffb5e4','#a83fbc','#ed6fcc']},
  };
  const theme=palettes[options.variant as keyof typeof palettes]??palettes.neutral;
  const root=new THREE.Group();root.name='Light_pedestal_brazier';
  const frame=new THREE.Group();root.add(frame);
  const roughness=surfaceTexture();
  roughness.wrapS=roughness.wrapT=THREE.RepeatWrapping;
  const stone=new THREE.MeshStandardMaterial({name:'Slate and moss',map:roughness,vertexColors:true,roughness:.95});
  const metal=new THREE.MeshStandardMaterial({name:'Hammered iron and bronze',map:roughness,vertexColors:true,metalness:.24,roughness:.76});
  const gem=new THREE.MeshStandardMaterial({name:'Living crystal flame',color:theme.color,emissive:theme.emissive,emissiveIntensity:.36,
    vertexColors:true,roughness:.94,metalness:0});
  stone.wireframe=metal.wireframe=gem.wireframe=options.wireframe??false;
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,label:string,geometry:THREE.BufferGeometry,material=stone) {
    if(material!==gem) {
      const uv=geometry.getAttribute('uv'),pos=geometry.getAttribute('position'),normal=geometry.getAttribute('normal');
      for(let i=0;i<uv.count;i++) {
        const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
        const u=Math.abs(normal.getX(i))>.6?z:x;
        const v=Math.abs(normal.getY(i))>.6?z:y;
        uv.setXY(i,u*.72+.56,v*.83+.37);
      }
    }
    const mesh=new THREE.Mesh(geometry,material);mesh.name=label;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);return mesh;
  }

  const plinth=group('octagonal-slate-plinth'),shaft=group('hipped-stone-pedestal'),
    collar=group('upper-stone-seat'),glyph=group('pierced-wheat-carving'),moss=group('green-moss-clumps');
  const bowl=group('hollow-iron-bowl'),rim=group('bronze-bowl-lip'),crucible=group('basin-floor-stone'),
    flame=group('faceted-hovering-flame');

  add(plinth,'Octagonal slate base with chamfered sides',octagon([[0,0],[0,.670],[.052,.742],
    [.163,.750],[.213,.669],[.213,0]],'#50514d',82));
  add(shaft,'Sculpted flared stone pedestal',octagon([[.196,0],[.196,.483],[.239,.466],
    [.617,.383],[.871,.480],[.925,.551],[.958,.517],[.980,0]],'#4e514a',101));
  add(collar,'Shallow upper stone seat',octagon([[.914,0],[.914,.532],[.951,.537],
    [1.011,.527],[1.024,.485],[1.024,0]],'#50514b',112));
  for(const [turn,seed] of [[0,117],[Math.PI,119]]) {
    add(glyph,'Inset wheat pattern in carved slate stone',carvedFace(seed).rotateY(turn));
  }

  for(let i=0;i<12;i++) {
    const angle=Math.PI*(i+noise(i*19)*.85)/6;
    const radius=.461+noise(132+i)*.077;
    add(moss,'Broken shallow moss mat on base',
      mossPatch(angle,radius,.211,.059+noise(i+22)*.058,143+i));
  }
  for(let i=0;i<8;i++) {
    if(i===1||i===2||i===5||i===6) continue;
    const angle=Math.PI*(i+.37)/4;
    add(moss,'Small moss mat trapped under bowl',
      mossPatch(angle,.499,.972,.042+noise(i+391)*.034,334+i));
  }

  add(bowl,'Dish-shaped iron shell with deep interior',
    octagon([[.984,0],[.984,.492],[1.023,.536],[1.091,.622],[1.198,.683],[1.275,.729],
      [1.297,.721],[1.297,.676],[1.259,.659],[1.176,.582],[1.129,.470],
      [1.104,.288],[1.101,0]],'#39332e',188,24).translate(0,-.034,0),metal);
  add(rim,'Cast bronze ring around the open basin',
    octagon([[1.246,.688],[1.253,.733],[1.281,.750],[1.327,.731],[1.338,.704],[1.321,.671],
      [1.281,.666],[1.246,.688]],'#976130',211,24).translate(0,-.034,0),metal);
  add(crucible,'Low dark heat-stained stone in the iron basin',
    octagon([[1.085,0],[1.085,.212],[1.105,.219],[1.139,.174],[1.152,.157],[1.152,0]],'#47403a',224,16).translate(0,-.034,0),metal);

  const crystal=add(flame,'BrazierFlame',flameShape(theme.facets),gem);
  crystal.position.y=FLAME_ANCHOR;
  root.animations=[idleFlame(crystal.name)];
  const origin=new THREE.Object3D();origin.name='BrazierFlameOrigin';origin.position.y=FLAME_ANCHOR;
  root.add(origin);

  for(const node of Object.values(nodes)) {
    if(node===flame) continue;
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  root.updateMatrixWorld(true);

  if(options.mergeForExport) {
    crystal.removeFromParent();root.add(crystal);
    const sets=new Map<THREE.MeshStandardMaterial,THREE.BufferGeometry[]>();
    for(const mesh of Object.values(meshes)) {
      if(mesh===crystal) continue;
      const batch=sets.get(mesh.material)??[];
      batch.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));sets.set(mesh.material,batch);
    }
    frame.removeFromParent();
    for(const [material,batch] of sets) {
      const geometry=mergeGeometries(batch);batch.forEach(b=>b.dispose());
      if(!geometry) throw new Error('Could not assemble the pedestal brazier '+material.name);
      const mesh=new THREE.Mesh(geometry,material);mesh.name=material.name.replaceAll(' ','_');root.add(mesh);
    }
    for(const mesh of Object.values(meshes)) if(mesh!==crystal) mesh.geometry.dispose();
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{flameOrigin:origin},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,new THREE.Box3().setFromObject(p,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,[p]])),
    }});
  }
  return root;
}
