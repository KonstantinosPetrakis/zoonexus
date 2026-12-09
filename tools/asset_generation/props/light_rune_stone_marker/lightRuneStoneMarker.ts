import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface RuneStoneMarkerOptions {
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
const RUNE_CENTER_X=.011;
const RUNE_CENTER_Y=.824;
const SPIRAL_POINTS=30;

function polygon(points:ReadonlyArray<readonly [number,number]>) {
  const shape=new THREE.Shape();
  shape.moveTo(points[0][0],points[0][1]);
  for(const [x,y] of points.slice(1)) shape.lineTo(x,y);
  shape.closePath();
  return shape;
}

function spiral(t:number) {
  const end=-Math.PI*.48;
  const angle=end-(1-t)*TAU*1.59;
  const radius=.033+.366*t;
  return new THREE.Vector2(RUNE_CENTER_X+radius*Math.cos(angle),
    RUNE_CENTER_Y+1.015*radius*Math.sin(angle));
}

function ribbon(outerWidth:number,minimum=.10,trimStart=0) {
  const left:Array<[number,number]>=[],right:Array<[number,number]>=[];
  for(let i=0;i<SPIRAL_POINTS;i++) {
    const t=trimStart+(1-trimStart)*i/(SPIRAL_POINTS-1);
    const p=spiral(t);
    const tangent=spiral(Math.min(1,t+.003)).sub(spiral(Math.max(0,t-.003))).normalize();
    const width=outerWidth*(minimum+(1-minimum)*Math.sin(t*Math.PI)**.65);
    const normal=new THREE.Vector2(-tangent.y,tangent.x).multiplyScalar(width);
    left.push([p.x+normal.x,p.y+normal.y]);
    right.push([p.x-normal.x,p.y-normal.y]);
  }
  return [...left,...right.reverse()];
}

function stoneSkin() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=128;
  const ctx=canvas.getContext('2d');
  if(!ctx) throw new Error('Could not paint the slate surface');
  const samples=ctx.createImageData(128,128);
  for(let y=0;y<128;y++) {
    for(let x=0;x<128;x++) {
      const index=x+y*128;
      const vein=Math.sin(.20*x+.19*y+1.6*Math.sin(y*.071))*Math.cos(.25*y-.112*x);
      const speck=34*noise(index*17)+11*Math.cos(x*.68-y*.61);
      const edge=Math.max(0,Math.sin(.287*x+.187*y+Math.sin(x*.211)*1.7))**18;
      const moss=Math.pow(y/127,3.4)*Math.max(0,.45+vein*.66);
      const base=185+27*vein+speck+21*edge;
      samples.data[index*4]=base-25*moss;
      samples.data[index*4+1]=base-12*moss;
      samples.data[index*4+2]=base-77*moss;
      samples.data[index*4+3]=255;
    }
  }
  ctx.putImageData(samples,0,0);
  const texture=new THREE.CanvasTexture(canvas);
  texture.name='128px mottled weathered charcoal slate';
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}

function silhouette() {
  const outline=polygon([
    [-.401,.122],[-.437,.363],[-.422,.588],[-.449,.828],[-.407,1.020],[-.318,1.180],
    [-.230,1.320],[-.066,1.357],[.183,1.353],[.247,1.297],[.281,1.192],
    [.395,1.123],[.449,.915],[.423,.624],[.441,.369],[.459,.122],
  ]);
  return outline;
}

function bodyFace() {
  const outline=silhouette();
  const cut=new THREE.Path();
  const contour=ribbon(.058,.18);
  const clockwise=THREE.ShapeUtils.isClockWise(contour.map(([x,y])=>new THREE.Vector2(x,y)));
  if(clockwise) contour.reverse();
  contour.forEach(([x,y],i)=>{
    if(i===0) cut.moveTo(x,y);
    else cut.lineTo(x,y);
  });
  cut.closePath();
  outline.holes.push(cut);
  const stone=new THREE.ExtrudeGeometry(outline,{
    depth:.237,curveSegments:1,steps:1,bevelEnabled:true,bevelThickness:.026,bevelSize:.004,bevelSegments:1,
  });
  stone.clearGroups();
  stone.translate(0,0,.112);
  return stone;
}

function separatingSurface(geometry:THREE.BufferGeometry,channel:boolean) {
  const pos=geometry.getAttribute('position');
  const attributes=['position','normal','uv'] as const;
  const result=Object.fromEntries(attributes.map(key=>[key,[] as number[]])) as Record<typeof attributes[number],number[]>;
  for(let start=0;start<pos.count;start+=3) {
    let inside=true;
    for(let i=start;i<start+3;i++) {
      const x=pos.getX(i),y=pos.getY(i);
      inside&&=y>.339&&y<1.245&&Math.abs(x-RUNE_CENTER_X)<.438;
    }
    const dz=Math.max(pos.getZ(start),pos.getZ(start+1),pos.getZ(start+2))-
      Math.min(pos.getZ(start),pos.getZ(start+1),pos.getZ(start+2));
    if((inside&&dz>.015)!==channel) continue;
    for(const key of attributes) {
      const attr=geometry.getAttribute(key);
      for(let i=0;i<3*attr.itemSize;i++) result[key].push(attr.array[start*attr.itemSize+i]);
    }
  }
  const mesh=new THREE.BufferGeometry();
  for(const key of attributes) mesh.setAttribute(key,new THREE.Float32BufferAttribute(result[key],geometry.getAttribute(key).itemSize));
  return mesh;
}

function wearStone(size:number,scale:readonly [number,number,number],xyz:readonly [number,number,number],color:string,seed:number) {
  return paint(new THREE.IcosahedronGeometry(size,0).scale(...scale).rotateY(noise(seed)*3).translate(...xyz),color,seed);
}

export function createRuneStoneMarkerModel(options:RuneStoneMarkerOptions={}) {
  const themes={
    gold_emerald:{light:'#9eee21',low:'#3d6b0c',high:'#75a914'},
    cyan:{light:'#22d4e1',low:'#1b747f',high:'#369fb2'},
    pink:{light:'#f644ab',low:'#813862',high:'#bb5598'},
  };
  const theme=themes[options.variant as keyof typeof themes]??themes.gold_emerald;
  const root=new THREE.Group();root.name='Light_rune_stone_marker';
  const frame=new THREE.Group();root.add(frame);
  const finish=new THREE.MeshStandardMaterial({name:'Weathered slate and olive lichen',map:stoneSkin(),
    vertexColors:true,roughness:.94});
  const glyph=new THREE.MeshStandardMaterial({name:'Harvest spiral light',vertexColors:true,
    emissive:theme.light,emissiveIntensity:.37,roughness:.88,toneMapped:false});
  finish.wireframe=glyph.wireframe=options.wireframe??false;
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,material=finish) {
    if(material===finish) {
      const uv=geometry.getAttribute('uv'),coords=geometry.getAttribute('position');
      for(let i=0;i<uv.count;i++) {
        const x=coords.getX(i),y=coords.getY(i),z=coords.getZ(i);
        uv.setXY(i,.5+.74*x+.23*z,.04+.66*y+.08*z);
      }
    }
    const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }
  const foot=group('octagonal-grounding-skirt'),stone=group('upright-slate-body'),wall=group('incised-spiral-wall');
  const back=group('dark-groove-backing'),shoulder=group('broken-upper-shoulder'),fracture=group('right-chipped-edge');
  const lichen=group('cobble-lichen-growth'),rune=group('inlaid-glowing-spiral'),chips=group('worn-foot-fragments');
  add(foot,'Chamfered gray skirt stone',octagon([[0,0],[0,.494],[.059,.550],[.128,.537],[.163,.468],[.163,0]],
    '#4b4b45',44,8).scale(1,1,.818181818));
  const core=bodyFace();
  add(stone,'Weathered charcoal stone body',paint(separatingSurface(core,false),'#494a45',72));
  add(wall,'Dark cut wall of the spiral channel',paint(separatingSurface(core,true),'#373a2f',91));
  core.dispose();

  const backing=new THREE.ExtrudeGeometry(silhouette(),{depth:.564,steps:1,curveSegments:1,
    bevelEnabled:true,bevelThickness:.033,bevelSize:.028,bevelSegments:1});
  backing.clearGroups();
  backing.scale(.97,.974,1).translate(0,.008,-.391);
  const rearPoints=backing.getAttribute('position');
  for(let i=0;i<rearPoints.count;i++) {
    const z=rearPoints.getZ(i);
    rearPoints.setX(i,rearPoints.getX(i)*(1-.20*Math.max(0,-z/.424)));
  }
  backing.computeVertexNormals();
  add(back,'Closed slate behind carved spiral',paint(backing,'#51524c',105));
  add(shoulder,'Broken crown facet',wearStone(.088,[1.03,.78,1.3],[.187,1.239,-.244],'#53534c',121));
  add(fracture,'Exposed irregular side pressure chip',wearStone(.094,[.60,1.30,1.39],[.384,.921,-.147],'#535550',146));
  add(chips,'Low chamfer break along plinth edge',wearStone(.116,[1.35,.59,.48],[-.381,.071,.237],'#55544d',151));
  add(chips,'Low chamfer break on opposite edge',wearStone(.103,[.72,.62,1.16],[.403,.072,-.209],'#54544f',154));

  for(let i=0;i<4;i++) {
    const a=TAU*(i+.26)/4;
    add(lichen,'Compressed olive lichen patch',wearStone(.082+.026*noise(171+i),[1.17,.30,.66],
      [Math.sin(a)*.418,.153,Math.cos(a)*.318],i%2?'#626325':'#525822',171+i));
  }

  const front=polygon(ribbon(.041,.1,.045));
  const inlay=new THREE.ExtrudeGeometry(front,{depth:.018,steps:1,curveSegments:1,bevelEnabled:false});
  inlay.clearGroups();
  inlay.translate(0,0,.274);
  paint(inlay,theme.high,221);
  const xyz=inlay.getAttribute('position'),colors=inlay.getAttribute('color');
  const light=new THREE.Color(theme.high),shadow=new THREE.Color(theme.low);
  for(let i=0;i<xyz.count;i++) {
    const shade=.24+.69*noise(17*Math.floor(i/3)+213);
    const tint=shadow.clone().lerp(light,shade);
    colors.setXYZ(i,tint.r,tint.g,tint.b);
  }
  add(rune,'Recessed glowing carved harvest spiral',inlay,glyph);

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(1.1,1.4,.9).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const geom of Object.values(meshes)) geom.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const mount=new THREE.Object3D();mount.name='SpiralMarkerOrigin';
  mount.position.set((RUNE_CENTER_X-center.x)*size.x,(RUNE_CENTER_Y-bounds.min.y)*size.y,(.292-center.z)*size.z);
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
      if(!geometry) throw new Error('Could not assemble the spiral runestone marker '+material.name);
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
