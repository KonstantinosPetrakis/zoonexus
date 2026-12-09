import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface DuskWindmillOptions {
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

function linenTexture() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=128;
  const context=canvas.getContext('2d');
  if(!context) throw new Error('Could not build shop canvas weave');
  const image=context.createImageData(128,128);
  for(let y=0;y<128;y++) {
    for(let x=0;x<128;x++) {
      const shade=223+10*Math.sin(x*2.29)+11*Math.sin(y*2.08)+9*noise(x+y*128);
      const index=(x+y*128)*4;
      image.data.set([shade,shade,shade,255],index);
    }
  }
  context.putImageData(image,0,0);
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.name='Heavy woven camp canvas';
  texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  return texture;
}


const TAU=Math.PI*2;
const FACE=Math.PI/4;
const ROTOR_Y=8.18;
const ROTOR_Z=4.31;
const ROTOR_ANGLE=Math.PI*.219;

function towerRadius(y:number) {
  return 4.21-.184*(y-.46);
}

function roofRadius(y:number) {
  const t=THREE.MathUtils.clamp((y-8.44)/3.96,0,1);
  return .32+3.08*(1-t)**1.17;
}

function courseStone(inner:number,outer:number,start:number,end:number,y:number,h:number,color:string,seed:number) {
  const v=(r:number,a:number)=>[r*Math.sin(a),r*Math.cos(a)] as const;
  const outline=[v(inner,start),v(outer,start),v(outer,(start+end)/2),v(outer,end),v(inner,end)];
  return plate(outline,h,.036,color,seed).rotateX(Math.PI/2).translate(0,y+h,0);
}

function goodAngle(t:number) {
  return t*2*Math.PI;
}

function roofShingle(a:number,b:number,y0:number,y1:number,color:string,seed:number) {
  const vertices:THREE.Vector3[]=[];
  const r0=roofRadius(y0)+.081,r1=roofRadius(y1)+.036;
  for(const offset of [0,-.112]) {
    for(const [theta,radius,y] of [[a,r0,y0],[b,r0,y0],[b,r1,y1],[a,r1,y1]]) {
      const r=radius+offset;
      vertices.push(new THREE.Vector3(r*Math.sin(theta),y,r*Math.cos(theta)));
    }
  }
  const sides=[[0,1,2,3],[7,6,5,4],[4,5,1,0],[5,6,2,1],[6,7,3,2],[7,4,0,3]];
  const xyz:number[]=[],uv:number[]=[];
  const chart=[[0,0],[1,0],[1,1],[0,1]];
  for(const side of sides) {
    for(const j of [0,1,2,0,2,3]) {
      xyz.push(...vertices[side[j]].toArray());
      uv.push(chart[j][0]*.4,chart[j][1]*.7);
    }
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.computeVertexNormals();
  return paint(geometry,color,seed);
}

function windmillIdle() {
  const times=[0,3.5,7,10.5,14];
  const q=new THREE.Vector3(0,0,1);
  const spins=times.flatMap((_,i)=>new THREE.Quaternion().setFromAxisAngle(q,ROTOR_ANGLE-i*Math.PI/2).toArray());
  return new THREE.AnimationClip('idle',14,[new THREE.QuaternionKeyframeTrack('WindmillRotor.quaternion',times,spins)]);
}

function sailcloth() {
  const xyz:number[]=[],uv:number[]=[];
  const faces=6;
  function point(x:number,row:number,layer:number) {
    const t=row/faces;
    const y=1.39+t*2.98;
    const raised=.06*Math.sin(t*Math.PI)*Math.cos(x*1.3);
    xyz.push(x,y,.061+raised+layer*.043);
    uv.push(x*.75,y*.55);
  }
  for(let i=0;i<faces;i++) {
    for(let j=0;j<3;j++) {
      const x=-.50+j*.465,r=x+.465;
      point(x,i,1);point(r,i,1);point(r,i+1,1);
      point(x,i,1);point(r,i+1,1);point(x,i+1,1);
      point(x,i,0);point(r,i+1,0);point(r,i,0);
      point(x,i,0);point(x,i+1,0);point(r,i+1,0);
    }
    for(const side of [-1,1]) {
      const x=side===1?.895:-.5;
      if(side===1) {
        point(x,i,0);point(x,i+1,0);point(x,i+1,1);
        point(x,i,0);point(x,i+1,1);point(x,i,1);
      } else {
        point(x,i,0);point(x,i+1,1);point(x,i+1,0);
        point(x,i,0);point(x,i,1);point(x,i+1,1);
      }
    }
  }
  for(let j=0;j<3;j++) {
    const x=-.5+j*.465,r=x+.465;
    point(x,0,0);point(r,0,0);point(r,0,1);
    point(x,0,0);point(r,0,1);point(x,0,1);
    point(x,faces,0);point(r,faces,1);point(r,faces,0);
    point(x,faces,0);point(x,faces,1);point(r,faces,1);
  }
  const mesh=new THREE.BufferGeometry();
  mesh.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  mesh.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  mesh.computeVertexNormals();
  return paint(mesh,'#cda269',390);
}

export function createDuskWindmillModel(options:DuskWindmillOptions={}):THREE.Group {
  const root=new THREE.Group(); root.name='BG_red_dusk_windmill';
  const frame=new THREE.Group();
  const rotor=new THREE.Group(); rotor.name='WindmillRotor';
  root.add(frame,rotor);
  const grain=grainTexture(); grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  const oak=new THREE.MeshStandardMaterial({name:'Reddish orchard wood and roof shingles',map:grain,color:'#caa990',vertexColors:true,roughness:.86});
  const stone=new THREE.MeshStandardMaterial({name:'Warm worn orchard stonework',map:ashlarTexture(),color:'#cbb29a',vertexColors:true,roughness:.92});
  const glazing=new THREE.MeshStandardMaterial({name:'Violet-pink glazing at dusk',color:'#fa24a7',vertexColors:true,
    emissive:'#b60080',emissiveIntensity:.54,roughness:.48,metalness:.25});
  const sail=new THREE.MeshStandardMaterial({name:'Woven ochre sailcloth',map:linenTexture(),color:'#e5c79a',vertexColors:true,roughness:.92});
  const spars=new THREE.MeshStandardMaterial({name:'Rotating dark oak spars and brass hub',map:grain,vertexColors:true,roughness:.78});
  for(const material of [oak,stone,glazing,sail,spars]) material.wireframe=options.wireframe??false;

  const nodes:Record<string,THREE.Group>={};
  const meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string,parent:THREE.Object3D=frame) {
    const node=new THREE.Group(); node.name=id; node.userData.componentId=id; parent.add(node); nodes[id]=node; return node;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,material:THREE.MeshStandardMaterial) {
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name=name; mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false; mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh; node.add(mesh);
  }
  const footing=group('round-foundation'), wall=group('lower-masonry'), tower=group('upper-timber-wall');
  const framing=group('timber-braces'), doors=group('farm-door'), windows=group('violet-windows');
  const roof=group('red-shingle-cap'), fixed=group('axle-bearing');
  const axle=group('rotor-hub',rotor), wood=group('sail-spars',rotor), cloth=group('sailcloth-panels',rotor);
  const oakColors=['#805034','#684530','#6e4834','#7a4d35','#8b5b3b'];
  const rockColors=['#857062','#7f6d59','#99846e','#89735e','#96816c'];
  const tileColors=['#813c35','#71302b','#90443a','#7c3b33','#71392c','#a05742'];

  add(footing,'Solid round beveled ground step',
    octagon([[0,0],[0,4.66],[.048,4.75],[.397,4.72],[.495,4.57],[.495,0]],'#786452',100,40),stone);
  for(let i=0;i<22;i++) {
    const start=TAU*i/22+.003,b=TAU*(i+1)/22-.006;
    add(footing,'Cut stone blocks around the round toe',
      courseStone(4.057,4.67,start,b,.07,.304,rockColors[i%5],120+i),stone);
  }
  add(wall,'Solid tapered lower masonry',
    octagon([[.39,0],[.39,4.11],[.53,4.14],[3.28,3.63],[3.44,3.54],[3.44,0]],'#726153',140,8),stone);
  for(let row=0;row<4;row++) {
    const y=.48+row*.689;
    for(let i=0;i<8;i++) {
      const angle=FACE*i;
      const r=towerRadius(y+.32);
      const w=r*.827;
      for(let j=0;j<2;j++) {
        const lip=block(w/2-.020,.637,.166,.046,rockColors[(row*2+j+i)%5],146+i*17+row*11+j)
          .rotateX(-.178).translate((j-.5)*w/2,y+.34,r-.077).rotateY(angle);
        add(wall,'Tapered warm masonry face block',lip,stone);
      }
    }
  }
  add(wall,'Splayed sill cap at stone-to-wood seam',
    octagon([[3.19,0],[3.19,3.68],[3.34,3.69],[3.49,3.67],[3.54,3.60],[3.54,0]],'#97806b',169,8),stone);
  add(tower,'Closed tapered wooden tower',
    octagon([[3.42,0],[3.42,3.63],[8.76,2.71],[8.76,0]],'#654636',187,8),oak);

  for(let side=0;side<8;side++) {
    const yaw=side*FACE;
    const r=(y:number)=>3.64-.174*(y-3.45);
    function fitted(g:THREE.BufferGeometry,offset:number) {
      const pos=g.getAttribute('position');
      for(let i=0;i<pos.count;i++) pos.setZ(i,pos.getZ(i)+r(pos.getY(i))+offset);
      g.computeVertexNormals();
      return g.rotateY(yaw);
    }
    for (let j=0;j<6;j++) {
      const left=(j/6-.5)*2.98+.012,right=((j+1)/6-.5)*2.98-.012;
      const board=[[left,3.45],[right,3.45],[right*.757,8.64],[left*.757,8.64]] as const;
      add(tower,'Tapered vertical upper oak stave',fitted(plate(board,.069,0,oakColors[(j+side)%5],190+side*11+j),-.015),oak);
    }
    for (const x of [-1.405,1.405]) {
      const framePlate=[[x-.088,3.32],[x+.088,3.32],[(x+.083)*.76,8.74],[(x-.083)*.76,8.74]] as const;
      add(framing,'Thick vertical octagonal timber rib',fitted(plate(framePlate,.153,.035,'#9a6339',218+side),.044),oak);
    }
    for(const [lo,hi] of [[3.55,4.96],[5.27,6.79],[7.13,8.49]]) {
      const w0=1.32-(lo-3.40)*.064,w1=1.32-(hi-3.40)*.064;
      for(const sign of [-1,1]) {
        const diagonal=[[sign*w0-.075,lo],[sign*w0+.075,lo],[-sign*w1+.069,hi],[-sign*w1-.069,hi]] as const;
        add(framing,'Timber X-brace in an upper bay',fitted(plate(diagonal,.092,.018,oakColors[(side+1)%5],231+side),.081),oak);
      }
    }
    for (const y of [3.51,5.06,6.96,8.55]) {
      const w=r(y)*.846;
      const rail=block(w,.231,.170,.030,'#8d5c38',247+side).translate(0,y,0);
      add(framing,'Continuous girth beam on the facade',fitted(rail,.111),oak);
    }
  }

  const doorFrame=[[-.98,.22],[.98,.22],[.93,2.51],[.75,2.82],[.05,3.05],[-.69,2.88],[-.96,2.57]] as const;
  const doorInner=[[-.79,.26],[.79,.26],[.77,2.48],[.58,2.67],[.03,2.83],[-.56,2.70],[-.76,2.47]] as const;
  add(doors,'Chamfered timber arch over the entry',plate(doorFrame,.191,.058,'#96603b',260).translate(0,0,4.03),oak);
  add(doors,'Dark boarded farm door',plate(doorInner,.108,.029,'#67412b',272).translate(0,0,4.185),oak);
  for(let i=0;i<6;i++) {
    add(doors,'Tall weathered lower door plank',block(.242,2.22,.091,.023,oakColors[i%5],281+i).translate((i-2.5)*.244,1.38,4.277),oak);
  }
  for(const y of [.69,2.15]) add(doors,'Burnished iron latch band',
    block(1.302,.131,.085,.021,'#54423b',296).translate(0,y,4.331),oak);
  const handle=octagon([[-.019,.080],[-.019,.102],[.029,.102],[.029,.080],[-.019,.080]],'#b08655',304,16)
    .rotateX(Math.PI/2).translate(.322,1.12,4.392);
  add(doors,'Round bronze door pull',handle,oak);

  function window(yaw:number,y:number,w:number,h:number,z:number,seed:number) {
    const transform=(g:THREE.BufferGeometry)=>g.translate(0,y,z).rotateY(yaw);
    add(windows,'Deep warm oak light frame',transform(block(w+.202,h+.223,.166,.037,'#6d4832',seed)),oak);
    for(const x of [-1,1]) for(const j of [-1,1]) {
      const pane=block(w*.455,h*.458,.052,.017,'#e38ccc',seed+7).translate(x*w*.25,j*h*.25,.094);
      add(windows,'Glowing violet window pane',transform(pane),glazing);
    }
  }
  for(const side of [-1,1]) window(side*FACE,1.57,.514,.915,3.98,315+side);
  window(0,5.68,.69,.97,3.34,325);

  const roofProfile=Array.from({length:10},(_,i)=>{
    const y=8.43+i*.438;
    return [y,roofRadius(y)] as const;
  });
  add(roof,'Closed windmill cap with flared shingle profile',
    octagon([[8.43,0],...roofProfile,[roofProfile.at(-1)![0],0]],'#71342c',355,32),oak);
  for(let row=0;row<7;row++) {
    const y0=8.42+.55*row,y1=y0+.59;
    const count=20-row*2;
    for(let i=0;i<count;i++) {
      const start=TAU*(i+(row%2)*.46)/count+.007,end=start+TAU/count-.010;
      add(roof,'Overlapped tapered rust-red shingle',roofShingle(start,end,y0,y1,
        tileColors[(i+row*3)%6],371+i+row*26),oak);
    }
  }
  add(roof,'Rounded bronze finial and tip',
    octagon([[12.28,0],[12.28,.26],[12.37,.30],[12.49,.22],[12.575,.18],[12.64,.15],[12.9,.055],
      [13,.016],[13,0]],'#ad7d43',411,16),oak);

  add(fixed,'Historic stationary front wheel axle shaft',
    octagon([[2.46,0],[2.46,.169],[4.59,.169],[4.59,0]],'#544849',423,12)
      .rotateX(Math.PI/2).translate(0,ROTOR_Y,0),oak);
  add(fixed,'Dark enclosed bearing at the upper wall',
    block(.68,.61,.31,.048,'#6e4c37',436).translate(0,ROTOR_Y,2.96),oak);

  const hub=octagon([[-.204,.177],[-.204,.44],[-.139,.49],[.192,.49],[.246,.43],[.246,.177],[-.204,.177]],
    '#aa773e',447,24).rotateX(Math.PI/2);
  add(axle,'Rotating round bronze-banded hub',hub,spars);
  const head=octagon([[.194,.175],[.194,.350],[.231,.352],[.264,.319],[.272,.175],[.194,.175]],'#684832',448,18)
    .rotateX(Math.PI/2);
  add(axle,'Bronze face band over drive hub',head,spars);
  for(let i=0;i<8;i++) {
    const angle=goodAngle(i/8);
    const rivet=paint(new THREE.IcosahedronGeometry(.047,0),'#ba8d58',450+i)
      .translate(Math.sin(angle)*.382,Math.cos(angle)*.382,.244);
    add(axle,'Hand-forged radial wing-joint fastener',rivet,spars);
  }
  for(let i=0;i<4;i++) {
    const angle=i*Math.PI/2;
    const rig=block(.169,4.036,.239,.030,'#815033',461+i).translate(0,2.262,0).rotateZ(angle);
    add(wood,'Main angular sail beam',rig,spars);
    for(const x of [-.539,.918]) {
      const spar=block(.111,3.132,.104,.017,'#754a32',471+i)
        .translate(x,2.852,.14).rotateZ(angle);
      add(wood,'Long oiled hardwood outer sail rail',spar,spars);
    }
    for(const y of [1.36,2.096,2.83,3.58,4.40]) {
      const cross=block(1.53,.105,.086,.015,'#99613b',474+i)
        .translate(.189,y,.17).rotateZ(angle);
      add(wood,'Lattice sail tie',cross,spars);
    }
    add(cloth,'Broad framed ochre fabric sail',sailcloth().rotateZ(angle),sail);
  }

  const fixedBounds=new THREE.Box3().setFromObject(frame,true);
  const fixedSize=fixedBounds.getSize(new THREE.Vector3()),mid=fixedBounds.getCenter(new THREE.Vector3());
  const scale=new THREE.Vector3(9.5,13,9.5).divide(fixedSize);
  const rotorMeshes=Object.values(meshes).filter(mesh=>mesh.parent?.parent===rotor);
  let furthest=0;
  for(const mesh of rotorMeshes) {
    const pos=mesh.geometry.getAttribute('position');
    for(let i=0;i<pos.count;i++) furthest=Math.max(furthest,Math.hypot(pos.getX(i),pos.getY(i)));
  }
  for(const mesh of Object.values(meshes)) {
    if(mesh.parent?.parent===rotor) mesh.geometry.scale(4.5/furthest,4.5/furthest,scale.z);
    else mesh.geometry.translate(-mid.x,-fixedBounds.min.y,-mid.z).scale(scale.x,scale.y,scale.z);
  }
  rotor.position.set(-mid.x*scale.x,(ROTOR_Y-fixedBounds.min.y)*scale.y,(ROTOR_Z-mid.z)*scale.z);
  rotor.rotation.z=ROTOR_ANGLE;
  const anchor=new THREE.Object3D(); anchor.name='DuskMillAxle';
  anchor.position.copy(rotor.position); root.add(anchor);
  root.animations=[windmillIdle()];

  root.updateMatrixWorld(true);
  for(const node of Object.values(nodes)) {
    const box=new THREE.Box3().setFromObject(node,true);
    const pivot=box.getCenter(new THREE.Vector3());
    node.parent!.worldToLocal(pivot);
    node.position.copy(pivot);
    node.children.forEach(child=>child.position.sub(pivot));
  }
  root.updateMatrixWorld(true);

  if(options.mergeForExport) {
    const batch=new Map<THREE.MeshStandardMaterial,THREE.BufferGeometry[]>();
    const inverse=rotor.matrixWorld.clone().invert();
    for(const mesh of Object.values(meshes)) {
      const matrix=mesh.matrixWorld.clone();
      if(mesh.material===spars||mesh.material===sail) matrix.premultiply(inverse);
      const group=batch.get(mesh.material)??[];
      group.push(mesh.geometry.clone().applyMatrix4(matrix)); batch.set(mesh.material,group);
    }
    frame.removeFromParent();
    for(const group of Object.values(nodes)) if(group.parent===rotor) group.removeFromParent();
    for(const [material,items] of batch) {
      const packed=mergeGeometries(items);
      items.forEach(item=>item.dispose());
      if(!packed) throw new Error('Unable to batch dusk windmill material '+material.name);
      const mesh=new THREE.Mesh(packed,material); mesh.name=material.name.replaceAll(' ','_');
      if(material===spars||material===sail) rotor.add(mesh); else root.add(mesh);
    }
    for(const mesh of Object.values(meshes)) mesh.geometry.dispose();
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{axle:anchor},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,new THREE.Box3().setFromObject(node,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,[node]])),
    }});
  }
  return root;
}
