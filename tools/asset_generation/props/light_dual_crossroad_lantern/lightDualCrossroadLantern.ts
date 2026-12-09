import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface DualCrossroadLanternOptions {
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



function directionalBoard(direction: number, height: number, seed: number) {
  const outline = new THREE.Shape();
  outline.moveTo(-.24,-.130);
  outline.lineTo(.472,-.146);
  outline.lineTo(.665,-.015);
  outline.lineTo(.476,.137);
  outline.lineTo(-.236,.131);
  outline.closePath();
  const board = new THREE.ExtrudeGeometry(outline,{
    depth:.073,steps:1,curveSegments:1,bevelEnabled:true,bevelThickness:.017,bevelSize:.018,bevelSegments:1,
  });
  const uv=board.getAttribute('uv');
  for(let i=0;i<uv.count;i++) uv.setXY(i,uv.getY(i)*2.76+.49,uv.getX(i)*.68+.14);
  board.clearGroups();
  board.translate(0,0,-.0365);
  if(direction<0) board.rotateY(Math.PI);
  return paint(board.translate(0,height,.212),'#674024',seed);
}

const TAU = Math.PI * 2;
const BRACKET_RADIUS=1.12;
const BRACKET_SPAN=.94;
const BRACKET_CENTER_Y=2.31;

function brassStud(radius:number,x:number,y:number,z:number,seed:number) {
  const stud=new THREE.IcosahedronGeometry(radius,0).scale(1,1,.63).translate(x,y,z);
  return paint(stud,'#b38a4b',seed);
}

function ring(x:number,y:number,z:number,radius:number,tube:number,tilt:number,seed:number) {
  const indexed=new THREE.TorusGeometry(radius,tube,5,12);
  const geometry=indexed.toNonIndexed().rotateY(tilt).translate(x,y,z);
  indexed.dispose();
  return paint(geometry,'#a48048',seed);
}

export function createDualCrossroadLanternModel(options:DualCrossroadLanternOptions={}) {
  const themes={
    amber:{color:'#ffd140',emissive:'#da7803',low:'#bd691b',high:'#efaa43',flame:'#ffdd5e'},
    cyan:{color:'#58f1f1',emissive:'#04b7bd',low:'#25898f',high:'#6bdadc',flame:'#b9fffa'},
    pink:{color:'#ff8dd0',emissive:'#cf359e',low:'#903872',high:'#e45fa6',flame:'#ffd0e0'},
  };
  const theme=themes[options.variant as keyof typeof themes]??themes.amber;
  const root=new THREE.Group();root.name='Light_dual_crossroad_lantern';
  const frame=new THREE.Group();root.add(frame);
  const grain=grainTexture();
  grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  const matte=new THREE.MeshStandardMaterial({name:'Weathered oak slate and brass',map:grain,vertexColors:true,roughness:.87});
  const glow=new THREE.MeshStandardMaterial({name:'Tinted lantern glazing',color:theme.color,emissive:theme.emissive,
    emissiveIntensity:.51,vertexColors:true,roughness:.62,metalness:.31});
  matte.wireframe=glow.wireframe=options.wireframe??false;
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,material=matte) {
    if(material===matte) {
      const uv=geometry.getAttribute('uv');
      for(let i=0;i<uv.count;i++) {
        const u=uv.getX(i)-Math.floor(uv.getX(i));
        if(node===timber) uv.setX(i,.035+.423*uv.getX(i));
        else if(node===upperSign||node===lowerSign) uv.setX(i,.023+.452*u);
        else if(node===footing) uv.setX(i,.543+.397*u);
        else uv.setXY(i,.982,.50);
      }
    }
    const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }

  const footing=group('layered-cobble-footing'),timber=group('tapered-oak-post'),finial=group('brass-finial');
  const upperSign=group('left-direction-board'),lowerSign=group('right-direction-board'),collar=group('iron-arm-collar');
  const arms=group('left-and-right-iron-arms'),links=group('paired-suspension-links'),hoods=group('paired-brass-hoods');
  const rails=group('paired-vertical-rails'),cups=group('paired-bottom-cups'),glass=group('paired-glass-panes');
  const stoneColors=['#66666a','#777679','#60636a','#707479','#77736d'];
  for(const [tier,radius,count,width,height,centerY] of [[0,.397,9,.331,.190,.095],[1,.345,8,.305,.206,.271]] as const) {
    for(let i=0;i<count;i++) {
      const angle=TAU*(i+tier*.45)/count;
      const seed=90+tier*31+i;
      const stone=block(width*(.95+.1*noise(seed)),height,.259,.046,stoneColors[i%stoneColors.length],seed);
      add(footing,'Beveled slate cobble course '+(tier+1),stone.rotateY(angle).translate(
        Math.sin(angle)*radius,centerY,Math.cos(angle)*radius));
    }
  }
  add(timber,'Single hewn dark oak upright',octagon([[.170,0],[.170,.275],[.516,.260],[.556,.222],
    [.870,.201],[1.735,.162],[2.730,.143],[3.457,.157],[3.457,0]],'#633b23',201));
  add(finial,'Cast collar and diamond crown',octagon([[3.421,0],[3.421,.170],[3.454,.174],[3.518,.122],
    [3.551,.116],[3.618,.154],[3.664,.089],[3.800,0]],'#705131',211));

  add(upperSign,'Upper left-pointing oak sign',directionalBoard(-1,2.025,225));
  add(lowerSign,'Lower right-pointing oak sign',directionalBoard(1,1.623,232));
  for(const [mid,seed] of [[2.025,239],[1.623,243]]) {
    for(const [offset,index] of [[-.065,0],[.063,1]]) add(collar,'Hand-set sign nail',
      brassStud(.031,0,mid+offset,.273,seed+index));
  }
  add(collar,'Dark post yoke',octagon([[2.988,0],[2.988,.164],[3.016,.167],[3.150,.166],[3.158,0]],'#47474a',253));
  const mountingHeight=BRACKET_CENTER_Y+BRACKET_RADIUS*Math.cos(BRACKET_SPAN);
  const endHeight=BRACKET_CENTER_Y+BRACKET_RADIUS;
  for(const side of [-1,1] as const) {
    const label=side<0?'Left':'Right';
    const rootX=.995-BRACKET_RADIUS*Math.sin(BRACKET_SPAN);
    const points=Array.from({length:13},(_,i)=>{
      const angle=BRACKET_SPAN*(1-i/12);
      return new THREE.Vector3(side*(.995-BRACKET_RADIUS*Math.sin(angle)),BRACKET_CENTER_Y+BRACKET_RADIUS*Math.cos(angle),0);
    });
    const bracket=new THREE.CatmullRomCurve3(points);
    const bar=swept(bracket,16,8,(u,j)=>{
      const phase=TAU*j/8;
      return (1/Math.hypot(Math.cos(phase)/.054,Math.sin(phase)/.072))*(1.13-.37*u);
    },'#393434',300+side);
    add(arms,label+' rising swept iron arm',bar);
    add(arms,label+' hammer-beveled end lug',
      block(.194,.151,.164,.026,'#453c37',312+side).translate(side*.975,endHeight,0));
    add(collar,label+' cast arm shoe',block(.108,.281,.332,.022,'#525153',322+side).translate(side*(rootX+.066),mountingHeight+.044,0));
    for(const dy of [-.076,.073]) {
      add(collar,label+' exposed arm rivet',brassStud(.034,side*(rootX+.066),mountingHeight+.044+dy,.171,336+side));
    }

    const x=side*.964;
    add(links,label+' upper shackle',ring(x,3.374,.021,.057,.012,.70,342+side));
    add(links,label+' lower hanging link',ring(x,3.281,.030,.063,.013,-.15,350+side));
    add(hoods,label+' pointed brass weather cap',octagon([
      [2.956,0],[2.956,.199],[2.982,.235],[3.052,.145],[3.082,.118],[3.146,.056],[3.218,.023],[3.226,0],
    ],'#65452a',363+side,6).translate(x,0,0));
    add(cups,label+' solid copper sump',octagon([
      [2.325,0],[2.325,.076],[2.349,.097],[2.374,.105],[2.402,.147],[2.448,.166],[2.490,.167],[2.527,.148],[2.527,0],
    ],'#987244',376+side,6).translate(x,0,0));

    for(let i=0;i<6;i++) {
      const angle=TAU*(i+.50)/6;
      const outX=Math.sin(angle),outZ=Math.cos(angle);
      const top=.201/Math.cos(Math.PI/6);
      const low=.148/Math.cos(Math.PI/6);
      const path=new THREE.LineCurve3(new THREE.Vector3(x+outX*low,2.494,outZ*low),
        new THREE.Vector3(x+outX*top,2.987,outZ*top));
      add(rails,label+' taper edge brass strut',swept(path,1,4,()=>.015,'#9a733d',385+i));
    }

    const bulb=octagon([
      [2.498,0],[2.498,.142],[2.555,.150],[2.734,.173],[2.925,.193],[2.988,.198],[2.988,0],
    ],theme.high,401+side,6).translate(x,0,0);
    const pos=bulb.getAttribute('position'),colors=bulb.getAttribute('color');
    const dark=new THREE.Color(theme.low),flame=new THREE.Color(theme.flame);
    for(let i=0;i<pos.count;i++) {
      const weight=.25+.74*Math.max(0,1-Math.abs(pos.getY(i)-2.72)/.286);
      const tint=dark.clone().lerp(flame,weight);
      colors.setXYZ(i,tint.r,tint.g,tint.b);
    }
    add(glass,label+' large tapered faceted glass',bulb,glow);
  }

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(2.4,3.8,1).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const geom of Object.values(meshes)) geom.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const mount=new THREE.Object3D();mount.name='CrossroadLanternPivot';
  mount.position.set((.964-center.x)*size.x,(3.28-bounds.min.y)*size.y,-center.z*size.z);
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
      if(!geometry) throw new Error('Could not assemble the dual crossroad lantern '+material.name);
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
