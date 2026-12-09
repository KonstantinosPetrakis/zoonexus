import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface FarmHarvestWagonOptions {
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

const SIDES=16;
const LOOPS=[-.365,.365] as const;
type Ring=[x:number,scale:number];
type Vertex={x:number,y:number,z:number,u:number,v:number};

function harvestTexture(rectangular:boolean) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=128;
  const context=canvas.getContext('2d');
  if(!context) throw new Error('Could not render the straw and rope texture');
  const image=context.createImageData(128,128);
  for(let y=0;y<128;y++) {
    for(let x=0;x<128;x++) {
      const offset=(x+y*128)*4;
      let tone=222;
      if(x<65) {
        const stripe=Math.sin(y*.24+1.2*Math.sin(x*.067))*Math.cos(x*.18+y*.44);
        const ridge=Math.sin(y*.81+.7*Math.sin(x*.19))**6;
        const straw=Math.sin(y*1.75+x*.26+Math.sin(x*.19));
        tone=207+27*stripe-22*ridge+14*straw+noise(x+128*y)*15;
      } else if(y<67) {
        const dx=(x-96)/28,dy=(y-32)/28;
        const r=Math.hypot(dx,dy);
        const wind=Math.atan2(dy,dx);
        const fiber=rectangular?Math.sin(y*.78+x*.24+Math.sin(x*.77)):
          Math.sin(r*31+wind*2.9+1.1*Math.sin(11*wind+3*r));
        const crack=Math.max(0,Math.cos((rectangular?.89*y:9*wind)+r*7.4))**8;
        tone=209+29*fiber-24*crack+noise(x+128*y)*21;
      } else {
        const twist=(x*.24+y*.84);
        tone=191+40*Math.sin(twist)+13*Math.sin(twist*2.1)+noise(x+128*y)*11;
      }
      image.data[offset]=tone;
      image.data[offset+1]=tone;
      image.data[offset+2]=tone;
      image.data[offset+3]=255;
    }
  }
  context.putImageData(image,0,0);
  function paintedFibers(count:number,region:'barrel'|'end') {
    const side=region==='barrel';
    for(let i=0;i<count;i++) {
      const x=(side?2:67)+(side?59:56)*noise(172+i*53);
      const y=3+(side?121:60)*noise(97+i*97);
      const length=(side?5:3)+(side?15:8)*noise(83+i*67);
      const width=1.3+2.6*noise(107+i*139);
      const lean=(noise(354+i*79)-.43)*length*.57;
      const value=221+34*noise(111+i*49);
      context!.fillStyle='rgba('+value+','+value+','+value+','+(.27+.28*noise(i*31))+')';
      context!.beginPath();
      context!.moveTo(x,y);
      context!.lineTo(x+length*.70,y+lean-width*.25);
      context!.lineTo(x+length,y+lean-width*.41);
      context!.lineTo(x+length*.86,y+lean+width*.63);
      context!.lineTo(x+length*.14,y+width);
      context!.fill();
    }
  }
  context.save();
  context.beginPath();context.rect(0,0,63,128);context.clip();
  paintedFibers(130,'barrel');
  context.restore();
  context.save();
  context.beginPath();context.rect(67,0,61,66);context.clip();
  paintedFibers(86,'end');
  context.restore();

  const texture=new THREE.CanvasTexture(canvas);
  texture.name=rectangular?'Pressed straw and hemp atlas':'Rolled straw and hemp atlas';
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}

function profile(theta:number,rectangular:boolean,size=1) {
  const sin=Math.sin(theta),cos=Math.cos(theta);
  const power=rectangular?.31:1;
  const y=Math.sign(sin)*Math.abs(sin)**power*.575*size;
  const z=Math.sign(cos)*Math.abs(cos)**power*.614*size;
  return [Math.max(-.552,y),z] as const;
}

function geometryWriter(color:string,seed:number) {
  const position:number[]=[],texture:number[]=[],colors:number[]=[];
  const tint=new THREE.Color(color);
  function triangle(a:Vertex,b:Vertex,c:Vertex) {
    const shade=.84+.19*noise(seed+23*position.length);
    for(const p of [a,b,c]) {
      position.push(p.x,p.y,p.z);texture.push(p.u,p.v);
      colors.push(tint.r*shade,tint.g*shade,tint.b*shade);
    }
  }
  function built() {
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(position,3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(texture,2));
    geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    geometry.computeVertexNormals();
    return geometry;
  }
  return {triangle,built};
}

function baleShell(rectangular:boolean,kind:'shell'|'left'|'right') {
  const rings:Ring[]=[[-.775,.91],[-.735,.978],[-.585,1],[-.14,1],[.14,1],[.585,1],[.737,.977],[.775,.909]];
  const {triangle,built}=geometryWriter(kind==='shell'?'#d48615':'#c47a10',kind==='left'?83:71);
  function at(row:number,i:number,end=false):Vertex {
    const [x,scale]=rings[row];
    const theta=TAU*(i%SIDES)/SIDES;
    const jitter=.984+.027*noise(113+i%SIDES*31);
    const [y,z]=profile(theta,rectangular,scale*jitter);
    if(end) return {x,y,z,u:.75+z*.333,v:.748+y*.352};
    return {x,y,z,u:.024+.443*(x+.775)/1.55,v:.028+.945*i/SIDES};
  }
  if(kind==='shell') {
    for(let i=0;i<SIDES;i++) {
      for(let row=1;row<rings.length;row++) {
        const a=at(row-1,i),b=at(row,i),c=at(row,i+1),d=at(row-1,i+1);
        triangle(a,b,c);triangle(a,c,d);
      }
    }
  } else {
    const row=kind==='left'?0:rings.length-1;
    const x=rings[row][0];
    const start={x:x+(kind==='left'?-.007:.007),y:0,z:0,u:.75,v:.748};
    for(let i=0;i<SIDES;i++) {
      const first=at(row,i,true),next=at(row,i+1,true);
      if(kind==='left') triangle(start,first,next);
      else triangle(start,next,first);
    }
  }
  return built();
}

function hempLoop(x:number,rectangular:boolean) {
  const count=20;
  const sides=6;
  const {triangle,built}=geometryWriter('#a87b49',181+Math.round(29*x));
  function point(i:number,j:number):Vertex {
    const theta=TAU*(i%count)/count,roll=TAU*(j%sides)/sides;
    const tubeRadius=.040+.0028*Math.sin(theta*13+roll*2);
    const [y,z]=profile(theta,rectangular);
    const lift=.014+Math.cos(roll)*tubeRadius;
    return {x:x+Math.sin(roll)*tubeRadius,y:Math.max(-.567,y+Math.sin(theta)*lift),z:z+Math.cos(theta)*lift,
      u:.515+.47*j/sides,v:.040+.405*i/count};
  }
  for(let i=0;i<count;i++) {
    for(let j=0;j<sides;j++) {
      const a=point(i,j),b=point(i+1,j),c=point(i+1,j+1),d=point(i,j+1);
      triangle(a,c,b);triangle(a,d,c);
    }
  }
  return built();
}

function strawFlake(x:number,y:number,z:number,side:number,seed:number,face:boolean) {
  const {triangle,built}=geometryWriter(['#d7a43e','#e3ad4b','#be872a','#ce9834'][seed%4],seed);
  const width=.023+.035*noise(seed+8),length=.059+.096*noise(seed+51);
  const spread=(noise(seed+73)-.48)*length*.66;
  const lift=.019+.026*noise(seed+91);
  const to=(a:number,b:number,d:number,u:number,v:number):Vertex=>face?
    {x:x+d*side,y:y+b,z:z+a,u,v}:{x:x+a,y:y+b,z:z+d*side,u,v};
  const a=to(-width*.53,0,-.017,.24,.18),b=to(width*.52,0,-.017,.28,.18),
    c=to(spread+width*.19,length,lift,.31,.24),d=to(spread-width*.19,length*.94,lift*.86,.25,.24),
    e=to(spread*.3,length*.39,lift*.89+.027,.28,.22);
  function surface(v1:Vertex,v2:Vertex,v3:Vertex) {
    if(face?side>0:side<0) triangle(v1,v3,v2);
    else triangle(v1,v2,v3);
  }
  surface(a,b,e);surface(b,c,e);surface(c,d,e);surface(d,a,e);
  surface(a,d,c);surface(a,c,b);
  return built();
}


const TAU=Math.PI*2;
const AXLE_Y=.535;
const AXLE_X=[-1.261,1.229] as const;
const WHEEL_Z=[-1.143,1.143] as const;
const DECK_Y=1.082;
const CARGO_TOP=2.4;

function rivet(geometry:THREE.BufferGeometry,x:number,y:number,z:number,color:string,seed:number) {
  return paint(geometry.translate(x,y,z),color,seed);
}

function wheelRing(x:number,z:number) {
  const profile=[
    [-.091,.410],[-.100,.493],[-.090,.529],[-.070,.535],[.070,.535],[.090,.529],[.100,.493],
    [.091,.410],[-.091,.410],
  ] as const;
  const rim=octagon(profile,'#423d3d',180,14);
  const p=rim.getAttribute('position'),colors=rim.getAttribute('color');
  const oak=new THREE.Color('#65422e');
  for(let i=0;i<p.count;i++) {
    if(Math.hypot(p.getX(i),p.getZ(i))<.470) {
      const tone=.80+.21*noise(186+i*17);
      colors.setXYZ(i,oak.r*tone,oak.g*tone,oak.b*tone);
    }
  }
  return rim.rotateX(Math.PI/2).translate(x,AXLE_Y,z);
}

function framedCargoBox(x:number,y:number,z:number,sx:number,sy:number,sz:number,seed:number) {
  const pieces:THREE.BufferGeometry[]=[];
  const wood='#815336';
  const shell=block(sx,sy,sz,.023,wood,seed).translate(x,y,z);
  pieces.push(shell);
  for(const [side,course] of [[-1,0],[1,1]]) {
    const sideZ=z+side*(sz*.5+.012);
    for(const level of [-1,1]) {
      pieces.push(block(sx+.038,.077,.056,.009,'#8e5a36',seed+course+level*3).translate(x,y+level*(sy*.5-.037),sideZ));
      pieces.push(block(.069,sy+.013,.053,.009,'#855638',seed+4+level).translate(x+level*(sx*.50-.033),y,sideZ));
    }
    const brace=block(Math.hypot(sx-.16,sy-.15),.079,.047,.008,'#956140',seed+5)
      .rotateZ(Math.atan2(sy-.15,sx-.16)*side).translate(x,y,z+side*(sz*.5+.016));
    pieces.push(brace);
    for(const offset of [-1,1]) {
      pieces.push(block(.054,.061,sz+.042,.009,'#875735',seed+7).translate(x+side*(sx*.50+.009),y+offset*(sy*.50-.050),z));
      pieces.push(rivet(new THREE.OctahedronGeometry(.021).scale(1,1,.67),x+offset*(sx*.5-.06),y+sy*.50-.042,
        z+side*(sz*.50+.044),'#4c4541',seed+9));
    }
  }
  for(let i=0;i<3;i++) {
    pieces.push(block(sx-.018,.034,sz*.32-.013,.007,['#946140','#875535','#986542'][i],seed+18+i)
      .translate(x,y+sy*.5+.014,z+(i-1)*sz*.326));
  }
  const packed=mergeGeometries(pieces);
  pieces.forEach(piece=>piece.dispose());
  if(!packed) throw new Error('Could not build cargo wood crate');
  return packed;
}

export function createFarmHarvestWagonModel(options:FarmHarvestWagonOptions={}) {
  const crateLoad=options.variant==='crate_load';
  const root=new THREE.Group();root.name='Prop_harvest_wagon';
  const frame=new THREE.Group();root.add(frame);
  const grain=grainTexture();grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  const frameMat=new THREE.MeshStandardMaterial({name:'Oiled walnut and hammered iron wagon',vertexColors:true,
    map:grain,roughness:.93,wireframe:options.wireframe??false});
  const straw=crateLoad?null:new THREE.MeshStandardMaterial({name:'Golden pressed straw and rope binds',vertexColors:true,
    map:harvestTexture(true),roughness:.95,wireframe:options.wireframe??false});
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,label:string,geometry:THREE.BufferGeometry,material=frameMat,metal=false) {
    if(material===frameMat) {
      const uv=geometry.getAttribute('uv');
      for(let i=0;i<uv.count;i++) {
        const u=uv.getX(i)-Math.floor(uv.getX(i)),v=uv.getY(i)-Math.floor(uv.getY(i));
        if(metal||node===rims||node===fasteners) uv.setXY(i,.979,.50);
        else if(node===posts) uv.setXY(i,.027+.447*u,.1+.80*v);
        else uv.setXY(i,.032+.439*v,.03+.93*u);
      }
    }
    const mesh=new THREE.Mesh(geometry,material);mesh.name=label;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }

  const rims=group('four-iron-shod-wheel-rims'),spokes=group('four-wooden-spoked-wheels');
  const fasteners=group('axles-wheel-fasteners'),chassis=group('timber-bed-frame');
  const deck=group('wagon-plank-deck'),sides=group('three-course-side-slats'),endBoards=group('short-end-board-courses');
  const posts=group('upright-posts-and-brackets'),hitch=group('front-tow-chassis'),cargo=group('variant-cargo-bales-and-crates');

  for(const axleX of AXLE_X) {
    const axle=octagon([[-1.257,0],[-1.257,.068],[-1.242,.080],[1.242,.080],[1.257,.068],[1.257,0]],
      '#4c4541',186,8).rotateX(Math.PI/2).translate(axleX,AXLE_Y,0);
    add(fasteners,'Rigid solid wagon axle',axle);
    add(chassis,'Underbody transom above axle',block(.190,.23,2.045,.021,'#674431',194)
      .translate(axleX,.751,0));
    for(const z of WHEEL_Z) {
      add(rims,'Continuous iron-shod wagon wheel rim',wheelRing(axleX,z));
      for(let i=0;i<8;i++) {
        const a=TAU*(i+.12)/8;
        add(spokes,'Wide spoke between hub and wood rim',paint(new THREE.BoxGeometry(.096,.377,.083).toNonIndexed(),'#765035',162+i)
          .translate(0,.271,0).rotateZ(a).translate(axleX,AXLE_Y,z));
      }
      add(spokes,'Dark walnut bevel hub',octagon([[-.110,0],[-.113,.146],[-.088,.164],[.088,.164],
        [.113,.146],[.110,0]],'#775036',207,9).rotateX(Math.PI/2).translate(axleX,AXLE_Y,z));
      const sign=Math.sign(z);
      add(fasteners,'Hammered iron hub cap',octagon([[-.024,0],[-.024,.086],[.034,.086],[.055,.058],[.055,0]],
        '#5a5351',215,7).rotateX(Math.PI/2*sign).translate(axleX,AXLE_Y,z+sign*.108));
      for(let i=0;i<12;i++) {
        const angle=TAU*(i+.17)/12;
        add(fasteners,'Hand-riveted wheel iron',
          rivet(new THREE.OctahedronGeometry(.032).scale(1,1,.61),
            axleX+Math.sin(angle)*.485,AXLE_Y+Math.cos(angle)*.485,z+sign*.096,'#655e5a',221+i));
      }
    }
  }

  for(const sign of [-1,1]) {
    const z=sign*.889;
    add(chassis,'Longitudinal oak chassis beam',block(3.575,.232,.170,.027,'#674330',250+sign).translate(-.027,.898,z));
    for(const [i,y] of [.1,.348,.594].entries()) {
      add(sides,'Long slightly peened wagon board',block(3.463,.191,.099,.014,i%2?'#664128':'#73492d',256+i)
        .translate(-.036,1.057+y,z+sign*.086));
      add(endBoards,'Short gate board',block(1.998,.191,.098,.014,i%2?'#684228':'#774b2f',264+i)
        .rotateY(Math.PI/2).translate(sign*1.744-.035,1.057+y,0));
    }
    for(const [i,x] of [-1.778,-.681,.554,1.712].entries()) {
      add(posts,'Chamfered vertical load stake',
        block(.168,.843,.162,.024,'#855638',276+i).translate(x,1.335,z+sign*.107));
      for(const y of [1.014,1.632]) {
        add(posts,'Bent dark stake fastening plate',
          block(.189,.144,.194,.013,'#494340',287+i).translate(x,y,z+sign*.107),frameMat,true);
        add(fasteners,'Proud hand-mallet stake pin',rivet(new THREE.OctahedronGeometry(.035).scale(1,1,.56),
          x,y,z+sign*.218,'#5f5653',290+i));
      }
    }
  }
  for(let i=0;i<7;i++) {
    add(deck,'Longitudinal beveled wagon floor board',block(3.425,.093,.271,.013,i%2?'#795333':'#6c472c',310+i)
      .translate(-.025,DECK_Y-.056,(i-3)*.283));
  }
  add(hitch,'Short forward towing timber',block(.992,.184,.189,.025,'#775034',339)
    .rotateZ(-.065).translate(1.995,.869,.004));
  add(hitch,'Hooped iron tongue mount',block(.181,.222,.267,.018,'#504744',350)
    .translate(1.708,.878,.004),frameMat,true);
  add(fasteners,'Heavy stub hitch pin',octagon([[.818,0],[.818,.071],[.965,.071],[.965,0]],
    '#555151',356,8).translate(1.713,0,.003));

  if(straw) {
    for(const [i,[x,y,z,sx,sy,sz]] of [[-1.128,1.71,-.028,.81,1.12,1.388],[-.025,1.536,.13,.666,.830,1.202]].entries()) {
      for(const type of ['shell','left','right'] as const) {
        add(cargo,'Pressed golden hay bale '+(i+1),baleShell(true,type).scale(sx,sy,sz).translate(x,y,z),straw);
      }
      for(const loop of LOOPS) {
        add(cargo,'Tied hemp wrap on bale '+(i+1),hempLoop(loop,true).scale(sx,sy,sz).translate(x,y,z),straw);
      }
      for(let k=0;k<8;k++) {
        const seed=365+i*71+k*21;
        const theta=-.39+1.86*noise(seed*87);
        const [height,outer]=profile(theta,true,.98);
        const splinter=strawFlake(-.69+1.4*noise(seed),height-.015,outer,1,seed,false)
          .scale(sx,sy,sz).translate(x,y,z);
        add(cargo,'Protruding cut straw shard',splinter,straw);
      }
    }
    add(cargo,'Harvest cargo crate with oak end frame',
      framedCargoBox(1.041,1.477,-.067,.834,.785,1.419,415));
  } else {
    for(const [i,[x,y,z,sx,sy,sz]] of [
      [-1.142,1.422,-.421,.871,.685,.774],[-.574,1.433,.397,.951,.716,.849],
      [.602,1.443,-.025,1.118,.742,1.461],[-1.102,2.009,-.300,.672,.50,.637],
    ].entries()) {
      add(cargo,'Plank-sided framed crate '+(i+1),framedCargoBox(x,y,z,sx,sy,sz,462+i*9));
    }
  }

  const cargoBounds=new THREE.Box3().setFromObject(cargo,true);
  const cargoHeight=(CARGO_TOP-DECK_Y)/(cargoBounds.max.y-cargoBounds.min.y);
  for(const child of cargo.children) {
    const mesh=child as THREE.Mesh<THREE.BufferGeometry>;
    mesh.geometry.translate(0,-cargoBounds.min.y,0).scale(1,cargoHeight,1).translate(0,DECK_Y,0);
  }
  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(4.4,2.4,2.6).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const mesh of Object.values(meshes)) mesh.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const hook=new THREE.Object3D();hook.name='WagonHitchSocket';
  hook.position.set((2.43-center.x)*size.x,(.83-bounds.min.y)*size.y,-center.z*size.z);root.add(hook);
  root.updateMatrixWorld(true);
  if(options.mergeForExport) {
    for(const material of (straw?[frameMat,straw]:[frameMat])) {
      const batch=Object.values(meshes).filter(mesh=>mesh.material===material)
        .map(mesh=>mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const geometry=mergeGeometries(batch);
      batch.forEach(piece=>piece.dispose());
      if(!geometry) throw new Error('Could not merge wagon material '+material.name);
      const mesh=new THREE.Mesh(geometry,material);mesh.name=material.name.replaceAll(' ','_');root.add(mesh);
    }
    frame.removeFromParent();
    for(const source of Object.values(meshes)) source.geometry.dispose();
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{hook},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,new THREE.Box3().setFromObject(p,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,[p]])),
    }});
  }
  return root;
}
