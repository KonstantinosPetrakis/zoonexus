import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ashlarTexture, block, grainTexture, noise, octagon, paint } from '../shared/propPrimitives';

export interface BlueBarnWaterwheelOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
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


const TAU=Math.PI*2;
const BARN_X=-1.05;
const EAVE=4.76;
const CREST=10.35;
const EAVE_SPAN=4.32;
const DRUM_X=4.44;
const DRUM_Y=3.13;

function roofTile(length:number,height:number,width:number,seed:number,color:string) {
  const indexed=new THREE.BoxGeometry(length,height,width);
  const tile=indexed.toNonIndexed();
  indexed.dispose();
  const pos=tile.getAttribute('position');
  for(let i=0;i<pos.count;i++) {
    const u=pos.getX(i)/length+.5, v=pos.getZ(i)/width+.5;
    const wear=.023*(noise(seed*3+Math.round(u)*11+Math.round(v)*17)-.5);
    pos.setY(i,pos.getY(i)+wear);
  }
  tile.computeVertexNormals();
  return paint(tile,color,seed);
}

function barnIdle() {
  const times=[0,3,6,9,12];
  const axis=new THREE.Vector3(1,0,0);
  const q=times.flatMap((_,i)=>new THREE.Quaternion().setFromAxisAngle(axis,-i*Math.PI/2).toArray());
  return new THREE.AnimationClip('idle',12,[new THREE.QuaternionKeyframeTrack('BarnWaterwheel.quaternion',times,q)]);
}

export function createBlueBarnWaterwheelModel(options: BlueBarnWaterwheelOptions = {}): THREE.Group {
  const root=new THREE.Group(); root.name='BG_blue_barn_waterwheel';
  const frame=new THREE.Group();
  const wheel=new THREE.Group(); wheel.name='BarnWaterwheel';
  root.add(frame,wheel);
  const grain=grainTexture(); grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  const timber=new THREE.MeshStandardMaterial({name:'Moonlit timber and painted siding',map:grain,color:'#d0c5b8',vertexColors:true,roughness:.88});
  const shingles=new THREE.MeshStandardMaterial({name:'Indigo-blue hewn roof shingles',map:grain,color:'#c6d0d7',vertexColors:true,roughness:.91});
  const stone=new THREE.MeshStandardMaterial({name:'Moss-covered gray foundation stone',map:ashlarTexture(),vertexColors:true,roughness:.91});
  const panels=new THREE.MeshStandardMaterial({name:'Cyan loft and barn windows',vertexColors:true,color:'#0eebfb',
    emissive:'#00b3bc',emissiveIntensity:.51,roughness:.63,metalness:.39});
  const machine=new THREE.MeshStandardMaterial({name:'Weathered rotating wooden millwheel',map:grain,vertexColors:true,roughness:.82});
  for(const material of [timber,shingles,stone,panels,machine]) material.wireframe=options.wireframe??false;

  const nodes:Record<string,THREE.Group>={};
  const meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string,parent:THREE.Object3D=frame) {
    const node=new THREE.Group(); node.name=id; node.userData.componentId=id;
    parent.add(node); nodes[id]=node; return node;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,material:THREE.MeshStandardMaterial) {
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name=name; mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false; mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh; node.add(mesh);
  }
  function beam(node:THREE.Group,name:string,a:THREE.Vector3,b:THREE.Vector3,section:number,
    depth:number,color:string,seed:number,material=timber) {
    const center=a.clone().lerp(b,.5);
    const vector=b.clone().sub(a);
    const box=block(section,vector.length(),depth,.028,color,seed);
    box.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),vector.normalize()))
      .translate(...center.toArray());
    add(node,name,box,material);
  }

  const foot=group('mossy-foundation'), sides=group('painted-barn-siding'), gables=group('gable-infill');
  const posts=group('exposed-timbers'), roof=group('blue-shingle-roof'), doors=group('double-doors');
  const windows=group('cyan-windows'), bearings=group('wheel-bearing-frame');
  const rims=group('wheel-rims',wheel), spokes=group('wheel-spokes',wheel), paddles=group('mill-paddles',wheel);
  const blue=['#354763','#435778','#3a5270','#2c3c56','#425776'];
  const blueRoof=['#325171','#3b5b7e','#4b7093','#385473','#2c4667','#426180'];
  const oak=['#625247','#776352','#6e5d4d','#50493f'];
  const slate=['#485760','#55616a','#53616c','#65727a'];

  add(foot,'Closed solid barn slab',block(7.88,1.04,8.36,.066,'#47545d',201).translate(BARN_X,.52,0),stone);
  for(const side of [-1,1]) {
    for(let i=0;i<11;i++) {
      const x=(i-5)*.698+BARN_X;
      const z=(i-5)*.741;
      if(!(side===1&&i>=3&&i<=7)) {
        add(foot,'Front or back foundation ashlar',block(.680,.65,.36,.052,slate[i%4],219+i)
          .translate(x,.353,side*4.005),stone);
      }
      add(foot,'Side foundation ashlar',block(.32,.69,.717,.054,slate[(i+1)%4],237+i)
        .translate(BARN_X+side*3.83,.376,z),stone);
    }
  }

  add(sides,'Main enclosed barn body',block(7.68,3.84,8.062,.047,'#283a52',245).translate(BARN_X,2.77,0),timber);
  for (const side of [-1,1]) {
    for(let j=0;j<16;j++) {
      const x=(j-7.5)*.482, z=(j-7.5)*.503;
      add(sides,'Broad blue-painted vertical plank',block(.468,3.72,.10,.017,blue[j%5],252+j)
        .translate(BARN_X+x,2.85,side*4.073),timber);
      add(sides,'Vertical blue side-wall plank',block(.10,3.72,.488,.016,blue[(j+3)%5],268+j)
        .translate(BARN_X+side*3.87,2.85,z),timber);
    }
  }
  const triangle=[[-4.17,4.62],[4.17,4.62],[0,10.31]] as const;
  for (const side of [-1,1]) {
    const facing=side===1?0:Math.PI;
    const slab=plate(triangle,.19,.021,'#344a66',257+side).translate(0,0,3.973).rotateY(facing).translate(BARN_X,0,0);
    add(gables,'Enclosed triangular gable infill',slab,timber);
    for (let i=0;i<14;i++) {
      const left=-3.91+i*.557,right=left+.54;
      const height=(x:number)=>10.23-Math.abs(x)*1.36;
      const outline=[[left,4.66],[right,4.66],[right,height(right)],[left,height(left)]] as const;
      const board=plate(outline,.062,0,blue[(i+2)%5],280+i)
        .translate(0,0,4.147).rotateY(facing).translate(BARN_X,0,0);
      add(gables,'Vertical tapered gable board',board,timber);
    }
    const z=side*4.268;
    beam(posts,'Tall gable king post',new THREE.Vector3(BARN_X,4.65,z),new THREE.Vector3(BARN_X,10.02,z),.236,.185,oak[0],302);
    for (const h of [-1,1]) {
      beam(posts,'Exposed sloping gable rafter',new THREE.Vector3(BARN_X+h*4.13,4.643,z),
        new THREE.Vector3(BARN_X,10.32,z),.32,.245,oak[1],311);
      beam(posts,'Diagonal brace on upper gable',new THREE.Vector3(BARN_X+h*.54,5.1,z),
        new THREE.Vector3(BARN_X+h*2.4,7.21,z),.204,.163,oak[2],322);
      add(posts,'Heavy vertical end frame post',block(.24,4.25,.243,.046,oak[1],330)
        .translate(BARN_X+h*3.73,2.46,z),timber);
    }
    add(posts,'Long front tie beam',block(7.66,.339,.238,.046,oak[2],343).translate(BARN_X,4.81,z),timber);
  }
  for (const side of [-1,1]) {
    const x=BARN_X+side*3.98;
    for(const z of [-2.17,0,2.17]) add(posts,'Broad upright exterior timber',block(.214,4.13,.222,.038,oak[1],352)
      .translate(x,2.51,z),timber);
    for(const z of [-2.9,1.85]) {
      beam(posts,'Exposed side wall diagonal bracing',new THREE.Vector3(x,1.12,z-1.02),
        new THREE.Vector3(x,3.98,z+1.05),.21,.192,oak[0],362);
    }
  }

  const pitch=Math.atan2(CREST-EAVE,EAVE_SPAN);
  const span=Math.hypot(EAVE_SPAN,CREST-EAVE);
  for (const side of [-1,1]) {
    add(roof,'Continuous thick roof slab',block(span,.21,8.89,.047,'#2b405e',371)
      .rotateZ(-side*pitch).translate(BARN_X+side*EAVE_SPAN/2,(CREST+EAVE)/2,0),shingles);
    const rows=7, columns=10;
    for (let row=0;row<rows;row++) {
      const down=(row+.5)/rows;
      const x=BARN_X+side*EAVE_SPAN*down;
      const y=THREE.MathUtils.lerp(CREST,EAVE,down);
      for (let i=0;i<columns;i++) {
        let lo=-4.47+i*.894,hi=lo+.877;
        if(row%2===1) { lo=Math.max(-4.48,lo-.36); hi=Math.min(4.48,hi-.36); }
        const z=(lo+hi)/2;
        const tile=roofTile(span/rows+.075,.154,hi-lo,399+row*22+i,blueRoof[(i+row*3)%6])
          .rotateZ(-side*(pitch-.042)).translate(x+side*.068,y+.139,z);
        add(roof,'Beveled overlapped blue roof shingle',tile,shingles);
      }
      if(row%2===1) add(roof,'Short offset end shingle',
        roofTile(span/rows+.075,.154,.355,415+row,blueRoof[(row+1)%6])
        .rotateZ(-side*(pitch-.042)).translate(x+side*.068,y+.139,4.315),shingles);
    }
  }
  add(roof,'Full-length raised ridge cap',block(.235,.15,9,.030,'#405e7b',449).translate(BARN_X,10.425,0),shingles);

  for (const side of [-1,1]) {
    const z=4.228,x=BARN_X+side*.881;
    add(doors,'Framed double barn door leaf',block(1.71,3.12,.158,.027,'#2d415d',472+side).translate(x,1.66,z),timber);
    for(let i=0;i<6;i++) {
      add(doors,'Heavily painted door-face board',block(.273,2.99,.079,.018,blue[(i+2)%5],479+i)
        .translate(x+(i-2.5)*.277,1.65,z+.097),timber);
    }
    for (const level of [.22,3.01]) {
      add(doors,'Worn horizontal door strap',block(1.66,.227,.121,.024,oak[1],497)
        .translate(x,level,z+.137),timber);
    }
    for (const sign of [-1,1]) {
      beam(doors,'Heavy crossed timber door bracing',new THREE.Vector3(x-.72,1.55-sign*1.34,z+.156),
        new THREE.Vector3(x+.72,1.55+sign*1.34,z+.156),.172,.126,oak[2],511+sign);
    }
    const handle=paint(new THREE.IcosahedronGeometry(.096,0).scale(.86,1,.42),'#494748',520);
    add(doors,'Dark barn-ring pull',handle.translate(BARN_X+side*.185,1.53,z+.205),timber);
  }
  const lanternWindow = (x:number,y:number,z:number,width:number,height:number,yaw:number,seed:number) => {
    const put = (geometry:THREE.BufferGeometry) => geometry.rotateY(yaw).translate(x,y,z);
    add(windows,'Recessed glazing surround',put(block(width+.22,height+.22,.145,.033,'#574f49',seed)),timber);
    for (const ix of [-1,1]) for(const iy of [-1,1]) {
      const glass=block(width*.465,height*.467,.051,.013,iy>0?'#4dd5e0':'#55c6ce',seed+2)
        .translate(ix*width*.25,iy*height*.25,.097);
      add(windows,'Luminous blue window pane',put(glass),panels);
    }
    add(windows,'Broad wood sill below the light',put(block(width+.27,.125,.17,.026,oak[2],seed+3).translate(0,-height/2-.043,.082)),timber);
  };
  lanternWindow(BARN_X,7.38,4.28,1.41,1.55,0,550);
  for(const h of [-1,1]) lanternWindow(BARN_X+h*2.94,2.21,4.225,.74,1.0,0,562+h);
  for(const h of [-1,1]) lanternWindow(BARN_X+h*4.008,2.75,-2.07,.82,1.26,h*Math.PI/2,584+h);

  const supportX=6.38;
  for(const z of [-.68,.68]) {
    add(bearings,'Solid stone pier beneath the outboard bearing',block(.64,.44,.67,.07,'#53626b',702).translate(supportX,.22,z),stone);
    beam(bearings,'Heavy fixed outboard bearing leg',new THREE.Vector3(supportX,.38,z),new THREE.Vector3(6.20,2.74,z*.65),
      .292,.326,oak[1],728);
  }
  beam(bearings,'X bracing on fixed bearing frame',new THREE.Vector3(supportX,.51,-.61),
    new THREE.Vector3(6.24,2.18,.50),.235,.21,oak[2],734);
  add(bearings,'Fixed horizontal carrier bar',block(.34,.21,1.49,.041,oak[0],752).translate(6.29,2.17,0),timber);
  const axle=octagon([[2.91,0],[2.91,.156],[6.48,.156],[6.48,0]],'#404b5e',777,12)
    .rotateZ(-Math.PI/2).translate(0,DRUM_Y,0);
  add(bearings,'Fixed small steel axle through wheel center',axle,timber);

  for(const side of [-1,1]) {
    const x=side*.566;
    const rim=octagon([[x-.086,2.411],[x-.086,2.69],[x-.043,2.75],[x+.050,2.75],
      [x+.092,2.69],[x+.092,2.411],[x-.086,2.411]],'#796651',820,36).rotateZ(-Math.PI/2);
    add(rims,'Broad ring of the waterwheel',rim,machine);
    for(let i=0;i<8;i++) {
      const angle=TAU*i/8;
      const spoke=block(.185,2.248,.287,.032,oak[i%4],860+i).translate(x,1.402,0).rotateX(angle);
      add(spokes,'Thick wooden radial waterwheel spoke',spoke,machine);
      const strap=block(.051,.282,.277,.025,'#4b5260',882+i).translate(x+side*.113,2.594,0).rotateX(angle);
      add(rims,'Forged corner plate on millwheel rim',strap,machine);
      const bolt=paint(new THREE.IcosahedronGeometry(.054,0),'#776b5b',890+i).translate(x+side*.147,2.594,0).rotateX(angle);
      add(rims,'Hammered rim spike',bolt,machine);
    }
  }
  for(let i=0;i<18;i++) {
    const scoop=block(1.113,.112,.46,.026,i%3?'#665f4b':'#535744',901+i)
      .translate(0,2.512,0).rotateX(TAU*i/18);
    add(paddles,'Deep timber paddle basket floor',scoop,machine);
  }
  const hub=octagon([[-.701,.174],[-.701,.378],[-.57,.41],[.57,.41],[.701,.379],[.701,.174],[-.701,.174]],
    '#63594b',935,16).rotateZ(-Math.PI/2);
  add(spokes,'Hollow barrel hub rotating around the axle',hub,machine);

  wheel.position.set(DRUM_X,DRUM_Y,0);
  root.updateMatrixWorld(true);
  const whole=new THREE.Box3().setFromObject(root,true);
  const measured=whole.getSize(new THREE.Vector3());
  const center=whole.getCenter(new THREE.Vector3());
  const scale=new THREE.Vector3(12,10.5,9).divide(measured);
  for(const mesh of Object.values(meshes)) {
    if(mesh.parent?.parent===wheel) mesh.geometry.scale(scale.x,1,1);
    else mesh.geometry.translate(-center.x,-whole.min.y,-center.z).scale(scale.x,scale.y,scale.z);
  }
  wheel.position.set((DRUM_X-center.x)*scale.x,(DRUM_Y-whole.min.y)*scale.y,-center.z*scale.z);
  const anchor=new THREE.Object3D(); anchor.name='BarnWheelAxle';
  anchor.position.copy(wheel.position);
  root.add(anchor);
  root.animations=[barnIdle()];
  root.updateMatrixWorld(true);

  for(const node of Object.values(nodes)) {
    const box=new THREE.Box3().setFromObject(node,true);
    const pivot=box.getCenter(new THREE.Vector3());
    pivot.y=box.min.y;
    node.parent!.worldToLocal(pivot);
    node.position.copy(pivot);
    node.children.forEach(child=>child.position.sub(pivot));
  }
  root.updateMatrixWorld(true);

  if(options.mergeForExport) {
    const batches=new Map<THREE.MeshStandardMaterial,THREE.BufferGeometry[]>();
    const subtractWheel=wheel.matrixWorld.clone().invert();
    for(const mesh of Object.values(meshes)) {
      const transform=mesh.matrixWorld.clone();
      if(mesh.material===machine) transform.premultiply(subtractWheel);
      const batch=batches.get(mesh.material)??[];
      batch.push(mesh.geometry.clone().applyMatrix4(transform));
      batches.set(mesh.material,batch);
    }
    frame.removeFromParent();
    for(const node of Object.values(nodes)) if(node.parent===wheel) node.removeFromParent();
    for(const [material,batch] of batches) {
      const packed=mergeGeometries(batch);
      batch.forEach(geometry=>geometry.dispose());
      if(!packed) throw new Error('Could not batch barn material '+material.name);
      const shipped=new THREE.Mesh(packed,material);
      shipped.name=material.name.replaceAll(' ','_');
      if(material===machine) wheel.add(shipped);
      else root.add(shipped);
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
