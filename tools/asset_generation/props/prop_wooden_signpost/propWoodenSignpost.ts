import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface WoodenSignpostOptions {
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


function directionBoard(direction:number,height:number,width:number,seed:number) {
  const contour=new THREE.Shape();
  const split=.026+.032*noise(seed);
  const points=[[-.273,-.173],[-.278,split-.019],[-.250,split],[-.277,split+.015],[-.267,.161],
    [.227,.157],[.470,.169],[.665,.004],[.492,-.175],[.243,-.164]];
  for(const [i,[x,y]] of points.entries()) {
    if(i===0) contour.moveTo(x*width,y*.89);
    else contour.lineTo(x*width,y*.89);
  }
  contour.closePath();
  const geometry=new THREE.ExtrudeGeometry(contour,{depth:.079,steps:1,curveSegments:1,
    bevelEnabled:true,bevelThickness:.018,bevelSize:.017,bevelSegments:1});
  const uv=geometry.getAttribute('uv');
  for(let i=0;i<uv.count;i++) uv.setXY(i,.13+uv.getY(i)*2.1,.48+uv.getX(i)*.87);
  geometry.clearGroups();
  geometry.translate(0,0,-.0395);
  if(direction<0) geometry.rotateY(Math.PI);
  geometry.rotateZ(.035*direction+.021*(noise(seed)-.5)).translate(0,height,.172);
  return paint(geometry,['#824825','#8c4a25','#955329'][seed%3],seed);
}

function postOffset(height:number) {
  return .043*Math.sin(height*6.21-1.31)-.020*Math.sin(height*2.85+.21);
}

function unevenPost(y0:number,y1:number,r0:number,r1:number,crown:boolean) {
  const top=y1-y0;
  const levels=crown?[[0,0],[0,r0],[top*.47,r1*1.025],[top,r1],[top,0]]:
    [[0,0],[0,r0],[.31,r0*.95],[.66,r0*.89],[1.05,r1*1.09],[1.67,r1*.98],[top,r1],[top,0]];
  const profile=levels.map(([y,radius])=>[y+y0,radius] as const);
  const mesh=octagon(profile,crown?'#62432a':'#6f4930',crown?126:119,8);
  const coords=mesh.getAttribute('position');
  const uv=mesh.getAttribute('uv');
  for(let i=0;i<coords.count;i++) {
    const y=coords.getY(i);
    const x=coords.getX(i);
    const z=coords.getZ(i);
    const slope=crown?Math.max(0,Math.min(1,(y-y0)/top))*.56*x:0;
    coords.setXYZ(i,x+postOffset(y),y+slope,z*(.88+.07*Math.sin(y*2.98)));
    uv.setY(i,y*.45);
  }
  mesh.computeVertexNormals();
  return mesh;
}

export function createWoodenSignpostModel(options:WoodenSignpostOptions={}) {
  const third=options.variant!=='two_arrow';
  const root=new THREE.Group();root.name='Prop_wooden_signpost';
  const frame=new THREE.Group();root.add(frame);
  const atlas=grainTexture();atlas.wrapS=atlas.wrapT=THREE.RepeatWrapping;
  const finish=new THREE.MeshStandardMaterial({name:'Oiled oak, iron pins and mossy slate',map:atlas,vertexColors:true,
    roughness:.93,wireframe:options.wireframe??false});
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry) {
    const uv=geometry.getAttribute('uv'),p=geometry.getAttribute('position');
    for(let i=0;i<uv.count;i++) {
      const s=uv.getX(i),t=uv.getY(i);
      if(node===foot||node===collar||node===moss) uv.setXY(i,.737+.34*p.getX(i),.51+.58*p.getZ(i));
      else if(node===pole||node===cap) uv.setXY(i,.029+.425*s,t);
      else if(node===nails) uv.setXY(i,.983,.50);
      else uv.setXY(i,.029+.426*Math.max(.02,Math.min(.98,s+.31)),t);
    }
    const mesh=new THREE.Mesh(geometry,finish);mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }

  const foot=group('splayed-slate-foot'),collar=group('upper-slate-collar'),moss=group('creeping-moss-pads');
  const pole=group('crooked-hewn-timber'),cap=group('split-pointed-crown');
  const high=group('high-left-arrow'),mid=group('center-right-arrow'),low=third?group('low-left-arrow'):null;
  const nails=group('six-riveted-iron-pins');

  add(foot,'Splayed broad slate base',octagon([[0,0],[0,.383],[.084,.410],[.284,.343],[.322,.321],[.322,0]],
    '#5c6068',67,9).scale(1,.88,1.421));
  add(collar,'Raised beveled gray collar',octagon([[.261,0],[.261,.311],[.319,.322],[.479,.284],[.514,.244],[.514,0]],
    '#646772',74,8).scale(1,.88,1.443));
  for(const [i,[x,y,z,s]] of [[-.211,.478,.205,.112],[.081,.499,.244,.105],[.231,.340,.184,.090],
    [-.267,.302,.194,.096],[.135,.486,-.224,.111]].entries()) {
    const lump=paint(new THREE.IcosahedronGeometry(s,0).scale(1.07,.36,1.13).translate(x,y*.88,z),
      i%2?'#3b3816':'#403719',92+i);
    add(moss,'Lichen and moss along split slate',lump);
  }
  add(pole,'Continuous gently crooked dressed timber',unevenPost(.405,2.435,.133,.116,false));
  add(cap,'Rough slanted split at the crown',unevenPost(2.367,2.618,.121,.099,true));

  const boards=[
    {part:high,direction:-1,y:2.156,width:1.10,seed:181},
    {part:mid,direction:1,y:1.755,width:1.13,seed:193},
    ...(low?[{part:low,direction:-1,y:1.347,width:1.073,seed:204}]:[]),
  ];
  for(const {part,direction,y,width,seed} of boards) {
    add(part,'Single carved blank direction arrow',directionBoard(direction,y,width,seed));
    for(const offset of [-.076,.064]) {
      const iron=new THREE.IcosahedronGeometry(.027,0).scale(1,1,.65)
        .translate(postOffset(y)*.65,y+offset,.231);
      add(nails,'Small hand-set black iron rivet',paint(iron,'#464541',seed));
    }
  }

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(1.5,2.7,1.2).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const geom of Object.values(meshes)) geom.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const mount=new THREE.Object3D();mount.name='SignpostGround';
  mount.position.set(0,0,0);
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
      if(!geometry) throw new Error('Could not assemble the crooked wood signpost '+material.name);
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
