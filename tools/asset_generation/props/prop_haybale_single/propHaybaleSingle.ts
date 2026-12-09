import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface SingleHayBaleOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

const TAU=Math.PI*2;
const SIDES=16;
const LOOPS=[-.365,.365] as const;
type Ring=[x:number,scale:number];
type Vertex={x:number,y:number,z:number,u:number,v:number};

function random(seed:number) {
  let value=Math.imul(seed^(seed>>>16),0x45d9f3b);
  value=Math.imul(value^(value>>>16),0x45d9f3b);
  return ((value^(value>>>16))>>>0)/4294967296;
}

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
        tone=207+27*stripe-22*ridge+14*straw+random(x+128*y)*15;
      } else if(y<67) {
        const dx=(x-96)/28,dy=(y-32)/28;
        const r=Math.hypot(dx,dy);
        const wind=Math.atan2(dy,dx);
        const fiber=rectangular?Math.sin(y*.78+x*.24+Math.sin(x*.77)):
          Math.sin(r*31+wind*2.9+1.1*Math.sin(11*wind+3*r));
        const crack=Math.max(0,Math.cos((rectangular?.89*y:9*wind)+r*7.4))**8;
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
    const shade=.84+.19*random(seed+23*position.length);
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
    const jitter=.984+.027*random(113+i%SIDES*31);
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

export function createSingleHayBaleModel(options:SingleHayBaleOptions={}) {
  const rectangular=options.variant==='rectangular';
  const root=new THREE.Group();root.name='Prop_haybale_single';
  const frame=new THREE.Group();root.add(frame);
  const straw=new THREE.MeshStandardMaterial({name:'Golden straw and coarse hemp',map:harvestTexture(rectangular),
    vertexColors:true,roughness:.98,wireframe:options.wireframe??false});
  const nodes:Record<string,THREE.Group>={},meshes:Record<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>>={};
  function group(id:string) {
    const part=new THREE.Group();part.name=id;part.userData.componentId=id;nodes[id]=part;frame.add(part);return part;
  }
  function add(node:THREE.Group,name:string,geometry:THREE.BufferGeometry) {
    const mesh=new THREE.Mesh(geometry,straw);mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }
  const core=group('compressed-bale-body'),left=group('left-cut-straw-end'),right=group('right-cut-straw-end');
  const leftRope=group('left-rope-binding'),rightRope=group('right-rope-binding'),knots=group('hemp-knot-tails');
  const front=group('front-fanned-straw'),rear=group('rear-fanned-straw'),ends=group('cut-edge-stubble');
  add(core,'Continuous hand-pressed straw body',baleShell(rectangular,'shell'));
  add(left,'Patterned left cut straw end',baleShell(rectangular,'left'));
  add(right,'Patterned right cut straw end',baleShell(rectangular,'right'));
  for(const x of LOOPS) {
    add(x<0?leftRope:rightRope,'Looped dark hemp binding',hempLoop(x,rectangular));
    const [y,z]=profile(1.06,rectangular);
    const knot=new THREE.IcosahedronGeometry(.046,0).scale(.81,.62,1.74)
      .rotateX(-.45).translate(x+.021,y+.019,z+.018);
    const p=knot.getAttribute('position'),uv=knot.getAttribute('uv'),colors=[];
    const tint=new THREE.Color('#a67b4c');
    for(let i=0;i<p.count;i++) {
      uv.setXY(i,.62+.14*uv.getX(i),.22+.13*uv.getY(i));
      colors.push(tint.r,tint.g,tint.b);
    }
    knot.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    add(knots,'Tucked coiled knot with cut tail',knot);
  }
  for(const side of [-1,1] as const) {
    for(let i=0;i<15;i++) {
      const seed=(side===1?132:267)+i*7;
      let x=-.707+1.414*random(seed)*.988;
      if(Math.abs(Math.abs(x)-.365)<.075) x+=.13;
      const theta=-.77+random(seed+120)*2.07;
      const [y,z]=profile(theta,rectangular,.985);
      add(side===1?front:rear,'Short fanned straw chip',strawFlake(x,y-.021,z*side,side,seed,false));
    }
    for(let i=0;i<9;i++) {
      const seed=(side===1?438:595)+i*19;
      const theta=TAU*i/9+.19;
      const [y,z]=profile(theta,rectangular,.66+.19*random(seed));
      add(ends,'Split end-grain straw chip',strawFlake(.768*side,y-.03,z,side,seed,true));
    }
  }

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const dims=new THREE.Vector3(1.6,1.2,1.3).divide(bounds.getSize(new THREE.Vector3()));
  const pivot=bounds.getCenter(new THREE.Vector3());
  for(const mesh of Object.values(meshes)) mesh.geometry.translate(-pivot.x,-bounds.min.y,-pivot.z).scale(dims.x,dims.y,dims.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const center=b.getCenter(new THREE.Vector3());center.y=b.min.y;
    node.position.copy(center);node.children.forEach(child=>child.position.sub(center));
  }
  const mount=new THREE.Object3D();mount.name='BaleGroundPivot';root.add(mount);
  root.updateMatrixWorld(true);
  if(options.mergeForExport) {
    const pieces=Object.values(meshes).map(mesh=>mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
    const merged=mergeGeometries(pieces);
    pieces.forEach(piece=>piece.dispose());
    if(!merged) throw new Error('Could not merge compressed straw and hemp loops');
    const mesh=new THREE.Mesh(merged,straw);mesh.name=rectangular?'Rectangular_hay_bale':'Round_hay_bale';root.add(mesh);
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
