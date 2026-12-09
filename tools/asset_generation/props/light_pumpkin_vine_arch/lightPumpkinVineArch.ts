import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { grainTexture, noise, octagon, paint } from '../shared/propPrimitives';
import { carvedInset, type Cut, type Face, geometryFrom } from '../shared/pumpkinCarving';

export interface PumpkinVineArchOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

const AROUND=36;
const TAU=2*Math.PI;
const FACES=[0,.08,.175,.294,.414,.552,.66,.713,.745,.776,.793];
const WIDTH=[.19,.343,.463,.492,.504,.482,.432,.383,.324,.236,.103];

function rindParts() {
  const outline:THREE.Vector3[]=[];
  const colors:THREE.Color[]=[];
  const coordinates:number[]=[];
  const rowFace:Face[][]=[[],[],[]];
  const cuts:Record<Cut,Face[]>={eyes:[],mouth:[]};
  const at=(row:number,column:number)=>row*AROUND+(column+AROUND)%AROUND;
  for(let i=0;i<FACES.length;i++) {
    for(let j=0;j<AROUND;j++) {
      const theta=TAU*j/AROUND;
      const flank=Math.min(j,AROUND-j);
      const facing=Math.max(0,1-flank/5);
      const groove=(1+Math.cos(theta*9+.12*Math.sin(i*.9)))*.5;
      const rib=WIDTH[i]*(.871+.164*groove+.026*Math.sin(theta*3+.45));
      let y=FACES[i];
      if(i===2&&flank<=5) y+=.082*(1-facing)**1.6+(flank===2||flank===3?.056:0);
      if(i===3&&flank<=5) y+=.073*(1-facing)**1.45;
      const center=-.013*Math.sin(i*.8);
      outline.push(new THREE.Vector3(center+Math.sin(theta)*rib,y,Math.cos(theta)*rib));
      const shade=.60+.39*groove+.125*Math.sin(Math.PI*y/.89)+.063*noise(i*41+j);
      const color=new THREE.Color(i<2?'#9e3910':'#be4d0e').multiplyScalar(shade);
      colors.push(color);
      coordinates.push(j/AROUND,y);
    }
  }
  for(let i=0;i<FACES.length-1;i++) {
    for(let j=-AROUND/2;j<AROUND/2;j++) {
      const a=at(i,j), b=at(i,j+1), d=at(i+1,j), e=at(i+1,j+1);
      const eyeFirst=i===4&&(j===-4||j===2);
      const eyeSecond=i===4&&(j===-3||j===3);
      const parts=i<2?0:i<5?1:2;
      if (i===2&&j>=-5&&j<5) cuts.mouth.push([a,b,e],[a,e,d]);
      else if(eyeFirst) {cuts.eyes.push([a,b,e]);rowFace[parts].push([a,e,d]);}
      else if(eyeSecond) {cuts.eyes.push([a,b,d]);rowFace[parts].push([b,e,d]);}
      else rowFace[parts].push([a,b,e],[a,e,d]);
    }
  }
  const top=FACES.length-1;
  const bottomHub=outline.length, topHub=outline.length+1;
  outline.push(new THREE.Vector3(0,FACES[0],0),new THREE.Vector3(0,FACES[top],0));
  colors.push(new THREE.Color('#783313'),new THREE.Color('#a54910'));
  coordinates.push(.5,FACES[0],.5,FACES[top]);
  for(let i=0;i<AROUND;i++) {
    rowFace[0].push([bottomHub,at(0,i+1),at(0,i)]);
    rowFace[2].push([topHub,at(top,i),at(top,i+1)]);
  }
  const joined=new THREE.BufferGeometry();
  joined.setAttribute('position',new THREE.Float32BufferAttribute(outline.flatMap(v=>v.toArray()),3));
  joined.setIndex(rowFace.flat(2));
  joined.computeVertexNormals();
  const vertexNormals=joined.getAttribute('normal');
  const solids=rowFace.map(faces=>{
    const p:number[]=[],uv:number[]=[],colorsOut:number[]=[],normals:number[]=[];
    for(const index of faces.flat()) {
      p.push(...outline[index].toArray());uv.push(coordinates[index*2],coordinates[index*2+1]);
      colorsOut.push(...colors[index].toArray());
      normals.push(vertexNormals.getX(index),vertexNormals.getY(index),vertexNormals.getZ(index));
    }
    return geometryFrom(p,uv,colorsOut,normals);
  });
  joined.dispose();
  return {outline,solids,cuts};
}


const pathPoints=[
  [-.38,.14,0],[-.40,.57,.02],[-.398,1.25,.034],[-.408,1.86,-.015],
  [-.365,2.20,-.023],[-.220,2.53,-.012],[.044,2.754,-.005],
  [.382,2.850,.002],[.594,2.931,-.010],[.697,3.096,-.016],
];
const postCurve=new THREE.CatmullRomCurve3(pathPoints.map(([x,y,z])=>new THREE.Vector3(x,y,z)),false,'centripetal');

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

function wrappedPoint(t:number,spin:number) {
  const point=postCurve.getPointAt(t);
  const normal=new THREE.Vector3(0,0,1);
  const outward=normal.clone().cross(postCurve.getTangentAt(t)).normalize();
  const winding=TAU*(4.11*t+spin);
  return point.addScaledVector(normal,Math.cos(winding)*(.179-.059*t))
    .addScaledVector(outward,Math.sin(winding)*(.183-.052*t));
}

function lobedLeaf(size:number,color:string,seed:number) {
  const count=26;
  const points:THREE.Vector3[]=[];
  for(let i=0;i<count;i++) {
    const angle=TAU*i/count;
    const lobe=.738+.157*Math.sin(angle*5+.56)+.068*Math.cos(angle*3);
    points.push(new THREE.Vector3(Math.sin(angle)*size*lobe,Math.cos(angle)*size*lobe,.018*Math.cos(angle*3)));
  }
  const front=new THREE.Vector3(0,.025,.048),back=new THREE.Vector3(0,.034,-.011);
  const xyz:number[]=[],uv:number[]=[];
  for(let j=0;j<count;j++) {
    const a=points[j],b=points[(j+1)%count];
    xyz.push(...front.toArray(),...b.toArray(),...a.toArray(),...back.toArray(),...a.toArray(),...b.toArray());
    uv.push(.5,.5,.2,.2,.9,.8,.5,.5,.9,.8,.2,.2);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geometry.computeVertexNormals();
  return paint(geometry,color,seed);
}

export function createPumpkinVineArchModel(options:PumpkinVineArchOptions={}) {
  const emerald=options.variant==='emerald';
  const root=new THREE.Group();root.name='Light_pumpkin_vine_arch';
  const frame=new THREE.Group();root.add(frame);
  const grain=grainTexture();grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  const wood=new THREE.MeshStandardMaterial({name:'Dark oak and cultivated vines',map:grain,color:'#ccb48b',vertexColors:true,roughness:.88});
  const stone=new THREE.MeshStandardMaterial({name:'Gray cobbles and worn iron',vertexColors:true,roughness:.78});
  const rind=new THREE.MeshStandardMaterial({name:'Orange squash and olive stalk',color:'#edd2a9',vertexColors:true,roughness:.91});
  const glow=new THREE.MeshStandardMaterial({name:emerald?'Emerald inset pumpkin lamp':'Amber inset pumpkin lamp',
    color:emerald?'#c0ff81':'#ffff32',vertexColors:true,roughness:.92,metalness:.79,emissive:emerald?'#347c1e':'#ef9101',emissiveIntensity:emerald?.22:.53});
  for(const material of [wood,stone,rind,glow]) material.wireframe=options.wireframe??false;
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const node=new THREE.Group();node.name=id;node.userData.componentId=id;frame.add(node);nodes[id]=node;return node;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,material:THREE.MeshStandardMaterial) {
    const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    node.add(mesh);meshes[node.name+'-'+node.children.length]=mesh;
  }
  const footing=group('cobble-footing'), roots=group('exposed-oak-roots'), beam=group('bent-oak-post');
  const straps=group('iron-straps'), vines=group('climbing-vine'), leaves=group('lobed-squash-leaves');
  const hanger=group('pumpkin-hanger'), squash=group('orange-pumpkin-shell'), flares=group('inset-light-panels');

  add(footing,'Low dark mossy ground pad',
    octagon([[0,0],[0,.417],[.036,.427],[.081,.412],[.097,.384],[.097,0]],'#4c4c40',41,10)
      .scale(.99,1,1.38).translate(-.380,0,0),stone);
  for(let i=0;i<8;i++) {
    const angle=TAU*(i+.12)/8;
    const cool=['#565861','#67676b','#4e5258','#6f6b63'];
    const cobble=new THREE.IcosahedronGeometry(1,0).scale(.164,.125,.137+(i%3)*.020)
      .rotateY(angle+.27).translate(-.38+Math.sin(angle)*.29,.106,Math.cos(angle)*.423);
    add(footing,'Dark faceted base cobble',paint(cobble,cool[i%4],49+i),stone);
  }
  for(let i=0;i<6;i++) {
    const angle=TAU*(i+.55)/6;
    const loose=new THREE.IcosahedronGeometry(1,0).scale(.101,.069,.091).rotateY(angle)
      .translate(-.38+Math.sin(angle)*.336,.063,Math.cos(angle)*.45);
    add(footing,'Low loose stone around the edge',paint(loose,i%2?'#605d54':'#51565b',57+i),stone);
  }
  for(let i=0;i<6;i++) {
    const angle=TAU*(i+.24)/6;
    const path=new THREE.CatmullRomCurve3([
      new THREE.Vector3(-.38,.267,-.009),
      new THREE.Vector3(-.38+Math.sin(angle)*.11,.195,Math.cos(angle)*.11),
      new THREE.Vector3(-.38+Math.sin(angle)*.24,.104,Math.cos(angle)*.35),
    ],false,'centripetal');
    add(roots,'Twisting root over cobbles',swept(path,6,6,(u,j)=>(.069-.046*u)*(1+.064*Math.sin(j*2.4)),
      '#59402a',61+i),wood);
  }
  const trunkRadius=(u:number,j:number)=>THREE.MathUtils.lerp(.166,.047,u)*(1+.09*Math.sin(j*2.13+u*6)) + .018*Math.sin(u*6);
  add(beam,'Continuous swept crooked oak beam',swept(postCurve,36,9,trunkRadius,'#744a28',88),wood);

  for(const [index,t] of [.063,.35,.71,.90].entries()) {
    const curve=new THREE.CatmullRomCurve3([postCurve.getPointAt(t-.012),postCurve.getPointAt(t),postCurve.getPointAt(t+.012)]);
    const radius=trunkRadius(t,0)+.023;
    add(straps,'Dark iron cinch band',swept(curve,2,9,()=>radius,'#554e49',99+index),stone);
    const center=postCurve.getPointAt(t).add(new THREE.Vector3(0,0,radius+.005));
    const pin=new THREE.IcosahedronGeometry(.027,0).scale(1,1,.6).translate(...center.toArray());
    add(straps,'Hammered band bolt',paint(pin,'#756b62',112+index),stone);
  }

  const vinePath=new THREE.CatmullRomCurve3(Array.from({length:50},(_,i)=>wrappedPoint(.028+i/49*.930,.09)));
  add(vines,'Long looping olive vine',swept(vinePath,62,7,(u,j)=>(.036-.010*u)*(1+.05*Math.sin(j*2.7)),
    '#5d6329',121),wood);
  for(const [i,t] of [.39,.77].entries()) {
    const base=wrappedPoint(t,.09);
    const direction=i===0?1:-1;
    const turns=TAU*1.04;
    const start=.123;
    const middle=base.clone().add(new THREE.Vector3(0,start,0));
    const points=Array.from({length:19},(_,j)=>{
      const u=j/18,angle=turns*u;
      const r=THREE.MathUtils.lerp(start,.036,u);
      return middle.clone().add(new THREE.Vector3(direction*Math.sin(angle)*r,-Math.cos(angle)*r,u*.025));
    });
    add(vines,'Delicate outward curling tendril',swept(new THREE.CatmullRomCurve3(points),18,5,u=>.013-.006*u,'#626832',131+i),wood);
  }
  const foliage=[
    [-.468,.76,.157,.217,-.42],[-.512,1.32,.187,.231,.57],[-.373,1.98,.126,.236,-.34],
    [-.295,2.41,.183,.258,.30],[.115,2.868,.153,.256,-.34],[.288,2.711,-.118,.179,.44],
  ];
  for(const [i,[x,y,z,size,tilt]] of foliage.entries()) {
    const leaf=lobedLeaf(size*1.14,['#5c6528','#505b28','#6e762d'][i%3],156+i).rotateZ(tilt).rotateY(.21*Math.sin(i*3))
      .translate(x,y,z);
    add(leaves,'Large lobed pumpkin leaf',leaf,wood);
    const ray=new THREE.CatmullRomCurve3([new THREE.Vector3(x,y-.078,z+.027),new THREE.Vector3(x+.008,y,z+.045),
      new THREE.Vector3(x-.059*Math.sin(tilt),y+.089,z+.035)]);
    add(leaves,'Raised yellow olive leaf midrib',swept(ray,3,4,()=>.008,'#818545',169+i),wood);
  }

  const lampX=.452, lampBase=1.737,lampFront=.034;
  const body=rindParts();
  const torch=(geo:THREE.BufferGeometry)=>geo.scale(.782,.858,.82).translate(lampX,lampBase,lampFront);
  body.solids.forEach((geometry,i)=>add(squash,'Hanging sculpted pumpkin shell '+i,torch(geometry),rind));
  const ocular=carvedInset(body.outline,body.cuts.eyes,emerald,true);
  const smile=carvedInset(body.outline,body.cuts.mouth,emerald,false);
  add(squash,'Dark carved eye reveals',torch(ocular.wall),rind);
  add(squash,'Dark carved mouth reveals',torch(smile.wall),rind);
  add(flares,'Pair of eye light recesses',torch(ocular.panel),glow);
  add(flares,'Smiling mouth inlay below the rind',torch(smile.panel),glow);

  const tip=new THREE.CatmullRomCurve3([new THREE.Vector3(lampX,2.405,lampFront),
    new THREE.Vector3(lampX-.017,2.505,lampFront),new THREE.Vector3(lampX-.050,2.563,lampFront)]);
  add(hanger,'Attached olive pumpkin stem',swept(tip,4,6,u=>.05-.018*u,'#576030',198),rind);
  const chain=new THREE.CatmullRomCurve3([
    new THREE.Vector3(lampX,2.870,lampFront),new THREE.Vector3(lampX,2.761,lampFront),
    new THREE.Vector3(lampX+.027,2.694,lampFront),
  ]);
  add(hanger,'Fixed heavy iron hook',swept(chain,6,6,()=>.022,'#514943',229),stone);
  for(const [i,y] of [2.663,2.557].entries()) {
    const indexed=new THREE.TorusGeometry(.064,.015,6,14);
    const ring=indexed.toNonIndexed().rotateY(i*Math.PI/2).translate(lampX,y,lampFront);
    indexed.dispose();
    add(hanger,'Forged suspension eye',paint(ring,'#524843',239+i),stone);
  }

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(1.6,3.2,1.2).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const mesh of Object.values(meshes)) mesh.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const box=new THREE.Box3().setFromObject(node,true);
    const pivot=box.getCenter(new THREE.Vector3());pivot.y=box.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const anchor=new THREE.Object3D();anchor.name='PumpkinLanternSuspension';
  anchor.position.set((lampX-center.x)*size.x,(2.65-bounds.min.y)*size.y,(lampFront-center.z)*size.z);
  root.add(anchor);root.updateMatrixWorld(true);

  if(options.mergeForExport) {
    const batches=new Map<THREE.MeshStandardMaterial,THREE.BufferGeometry[]>();
    for(const mesh of Object.values(meshes)) {
      const pack=batches.get(mesh.material)??[];
      pack.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));batches.set(mesh.material,pack);
    }
    frame.removeFromParent();
    for(const [material,batch] of batches) {
      const packed=mergeGeometries(batch);
      batch.forEach(g=>g.dispose());
      if(!packed) throw new Error('Could not batch pumpkin vine arch material '+material.name);
      const mesh=new THREE.Mesh(packed,material);
      mesh.name=material.name.replaceAll(' ','_');root.add(mesh);
    }
    for(const mesh of Object.values(meshes)) mesh.geometry.dispose();
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{hanger:anchor},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,new THREE.Box3().setFromObject(node,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,[node]])),
    }});
  }
  return root;
}
