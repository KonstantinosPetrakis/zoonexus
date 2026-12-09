import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface HayBaleStackOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

const TAU=Math.PI*2;
const SIDES=10;
const LOOPS=[-.365,.365] as const;
type Ring=[x:number,scale:number];
type Vertex={x:number,y:number,z:number,u:number,v:number};

function random(seed:number) {
  let value=Math.imul(seed^(seed>>>16),0x45d9f3b);
  value=Math.imul(value^(value>>>16),0x45d9f3b);
  return ((value^(value>>>16))>>>0)/4294967296;
}

function harvestTexture() {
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
        tone=207+27*stripe-22*ridge+14*straw+random(x+128*y)*15;
      } else if(y<67) {
        const dx=(x-96)/28,dy=(y-32)/28;
        const r=Math.hypot(dx,dy);
        const fiber=
          Math.sin(y*.78+x*.24+Math.sin(x*.77));
        const crack=Math.max(0,Math.cos((.89*y)+r*7.4))**8;
        tone=209+29*fiber-24*crack+random(x+128*y)*21;
      } else {
        const twist=(x*.24+y*.84);
        tone=191+40*Math.sin(twist)+13*Math.sin(twist*2.1)+random(x+128*y)*11;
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
      const x=(side?2:67)+(side?59:56)*random(172+i*53);
      const y=3+(side?121:60)*random(97+i*97);
      const length=(side?5:3)+(side?15:8)*random(83+i*67);
      const width=1.3+2.6*random(107+i*139);
      const lean=(random(354+i*79)-.43)*length*.57;
      const value=221+34*random(111+i*49);
      context!.fillStyle='rgba('+value+','+value+','+value+','+(.27+.28*random(i*31))+')';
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
  texture.name='Pressed straw and hemp atlas';
  texture.colorSpace=THREE.SRGBColorSpace;
  return texture;
}

function profile(theta:number,size=1) {
  const sin=Math.sin(theta),cos=Math.cos(theta);
  const power=.31;
  const y=Math.sign(sin)*Math.abs(sin)**power*.575*size;
  const z=Math.sign(cos)*Math.abs(cos)**power*.614*size;
  return [Math.max(-.552,y),z] as const;
}

function geometryWriter(color:string,seed:number) {
  const position:number[]=[],texture:number[]=[],colors:number[]=[];
  const tint=new THREE.Color(color);
  function triangle(a:Vertex,b:Vertex,c:Vertex) {
    const shade=.79+.27*random(seed+23*position.length);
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

function baleShell(kind:'shell'|'left'|'right') {
  const rings:Ring[]=[[-.775,.91],[-.700,1],[.700,1],[.775,.909]];
  const {triangle,built}=geometryWriter(kind==='shell'?'#d48615':'#c47a10',kind==='left'?83:71);
  function at(row:number,i:number,end=false):Vertex {
    const [x,scale]=rings[row];
    const theta=TAU*(i%SIDES)/SIDES;
    const jitter=.984+.027*random(113+i%SIDES*31);
    const [y,z]=profile(theta,scale*jitter);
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

function hempLoop(x:number) {
  const count=14;
  const sides=4;
  const {triangle,built}=geometryWriter('#a87b49',181+Math.round(29*x));
  function point(i:number,j:number):Vertex {
    const theta=TAU*(i%count)/count,roll=TAU*(j%sides)/sides;
    const tubeRadius=.040+.0028*Math.sin(theta*13+roll*2);
    const [y,z]=profile(theta);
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
  const width=.023+.035*random(seed+8),length=.059+.096*random(seed+51);
  const spread=(random(seed+73)-.48)*length*.66;
  const lift=.019+.026*random(seed+91);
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


export function createHayBaleStackModel(options:HayBaleStackOptions={}) {
  const root=new THREE.Group();root.name='Prop_haybale_stack';
  const frame=new THREE.Group();root.add(frame);
  const straw=new THREE.MeshStandardMaterial({name:'Warm pressed straw and braided hemp',map:harvestTexture(),
    vertexColors:true,roughness:.98,wireframe:options.wireframe??false});
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  type Placement=readonly [x:number,y:number,z:number,seed:number];
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry,place:Placement) {
    const [x,y,z]=place;
    geometry.translate(x,y,z);
    const mesh=new THREE.Mesh(geometry,straw);mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }
  const left=group('left-grounded-bale'),right=group('right-grounded-bale'),top=group('centered-top-bale');
  const ends=group('pressed-straw-ends'),lowerRope=group('base-hemp-wraps'),upperRope=group('top-hemp-wraps');
  const knots=group('visible-hemp-knots'),strawSides=group('loose-front-straw'),strawTips=group('cut-end-straw-tips');
  const placements:ReadonlyArray<Placement>=[[-.773,0,.008,101],[.775,0,-.012,149],[.004,1.110,.019,177]];
  for(const [index,place] of placements.entries()) {
    add([left,right,top][index],'Rectangular bundle '+(index+1),baleShell('shell'),place);
    add(ends,'Left compressed straw end '+(index+1),baleShell('left'),place);
    add(ends,'Right compressed straw end '+(index+1),baleShell('right'),place);
    for(const x of LOOPS) {
      add(index===2?upperRope:lowerRope,'Closed molded hemp loop',hempLoop(x),place);
      const [y,z]=profile(1.11);
      const knot=new THREE.OctahedronGeometry(.048).scale(.74,.41,1.16)
        .rotateX(-.38).translate(x+.011,y+.017,z+.015);
      const p=knot.getAttribute('position'),uv=knot.getAttribute('uv'),colors=[];
      const tint=new THREE.Color('#9f7243');
      for(let i=0;i<p.count;i++) {
        uv.setXY(i,.63+.15*uv.getX(i),.22+.13*uv.getY(i));
        colors.push(tint.r,tint.g,tint.b);
      }
      knot.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
      add(knots,'Tucked tied rope end',knot,place);
    }
    for(let i=0;i<9;i++) {
      const seed=place[3]+i*11;
      let x=-.711+1.405*random(seed*17);
      if(Math.abs(Math.abs(x)-.365)<.081) x+=.121;
      const theta=-.88+random(seed+120)*2.25;
      const [y,z]=profile(theta,.985);
      const side=i%4===0?-1:1;
      add(strawSides,'Pressed loose straw edge',strawFlake(x,y-.021,z*side,side,seed,false),place);
    }
    for(let i=0;i<4;i++) {
      const seed=place[3]+i*71;
      const side=i%4===1?-1:1;
      const [y,z]=profile(TAU*(i+.26)/4,.65+.21*random(seed*67));
      add(strawTips,'Small cut-end straw point',strawFlake(.756*side,y-.023,z,side,seed,true),place);
    }
  }

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const dims=new THREE.Vector3(2.6,2.2,2).divide(bounds.getSize(new THREE.Vector3()));
  const pivot=bounds.getCenter(new THREE.Vector3());
  for(const mesh of Object.values(meshes)) mesh.geometry.translate(-pivot.x,-bounds.min.y,-pivot.z).scale(dims.x,dims.y,dims.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const center=b.getCenter(new THREE.Vector3());center.y=b.min.y;
    node.position.copy(center);node.children.forEach(child=>child.position.sub(center));
  }
  const mount=new THREE.Object3D();mount.name='HayStackGroundPivot';root.add(mount);
  root.updateMatrixWorld(true);
  if(options.mergeForExport) {
    const pieces=Object.values(meshes).map(mesh=>mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
    const merged=mergeGeometries(pieces);
    pieces.forEach(piece=>piece.dispose());
    if(!merged) throw new Error('Could not merge compressed straw and hemp loops');
    const mesh=new THREE.Mesh(merged,straw);mesh.name='Three_stacked_hay_bales';root.add(mesh);
    frame.removeFromParent();
    for(const source of Object.values(meshes)) source.geometry.dispose();
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets:{mount},
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,new THREE.Box3().setFromObject(p,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,p])=>[id,[p]])),
    }});
  }
  return root;
}
