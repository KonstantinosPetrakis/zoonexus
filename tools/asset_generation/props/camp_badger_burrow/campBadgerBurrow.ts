import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bake, seeded, tint } from '../shared/propPrimitives';

export interface BadgerBurrowCampOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

type XYZ = [number, number, number];
const vec = (xyz: XYZ) => new THREE.Vector3(...xyz);
const TAU = Math.PI * 2;


type Joint = [number,number,number,number];
function taperedSweep(knots: Joint[], sections: number, sides: number, fluting: number, seed: number) {
  const curve=new THREE.CatmullRomCurve3(knots.map(([x,y,z])=>vec([x,y,z])));
  const frames=curve.computeFrenetFrames(sections,false);
  const rings=Array.from({length:sections+1},(_,j)=>{
    const u=j/sections;
    const t=curve.getUtoTmapping(u,0)*(knots.length-1);
    const i=Math.min(knots.length-2,Math.floor(t));
    const r=THREE.MathUtils.lerp(knots[i][3],knots[i+1][3],t-i);
    const center=curve.getPointAt(u);
    return Array.from({length:sides},(_,slot)=>{
      const a=TAU*slot/sides;
      const w=r*(1+fluting*Math.sin(3*a+u*3.4+seed));
      return center.clone().addScaledVector(frames.normals[j],w*Math.cos(a))
        .addScaledVector(frames.binormals[j],w*Math.sin(a));
    });
  });
  const xyz:number[]=[],uv:number[]=[];
  function put(row:number,s:number,cap=false) {
    const point=cap?curve.getPointAt(row/sections):rings[row][s%sides];
    xyz.push(...point.toArray());uv.push(s/sides,row/sections);
  }
  for(let s=0;s<sides;s++) {
    for(let j=0;j<sections;j++) {
      put(j,s);put(j,s+1);put(j+1,s+1);
      put(j,s);put(j+1,s+1);put(j+1,s);
    }
    put(0,s,true);put(0,s+1);put(0,s);
    put(sections,s,true);put(sections,s);put(sections,s+1);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  return g;
}

type Section=[number,number,number,number,number,number];
const MOUTH:Section=[.70,.939,.971,.027,-.068,.048];
const OUTER:Section[]=[
  MOUTH,[.961,1.167,.902,0,-.041,.096],[1.297,1.396,.620,0,-.025,.075],
  [1.491,1.581,.154,0,.018,.079],[1.420,1.529,-.308,0,.039,.071],
  [1.144,1.264,-.843,0,.081,.058],[.701,.807,-1.181,0,.091,.057],
  [.291,.355,-1.335,0,.130,.019],
];
const INNER:Section[]=[
  MOUTH,[.643,.874,.705,.040,-.074,.062],[.568,.790,.371,.052,-.135,.068],
  [.545,.706,.098,.061,-.184,.057],[.432,.567,-.266,.078,-.203,.053],
  [.323,.425,-.542,.104,-.233,0],
];
const ARCH=26;
const SIDES=ARCH+8;

function ring(section:Section) {
  const [w,h,z,floor,center,bump]=section;
  return Array.from({length:SIDES},(_,i)=>{
    if(i<=ARCH) {
      const a=Math.PI*i/ARCH;
      const jag=bump*(Math.sin(i*7.4+z*.6)*.63+Math.cos(i*2.32)*.37);
      return vec([center+Math.cos(a)*(w+jag),floor+Math.sin(a)*(h+jag),
        z+bump*.45*Math.sin(a*5+.3)+bump*.39*Math.cos(a*11+z)]);
    }
    const t=(i-ARCH)/(SIDES-ARCH);
    const ledge=(t-.5)*bump*.07;
    return vec([center+(2*t-1)*w,floor, z-bump*.18+ledge+.33*bump*Math.sin(i*3.14*.71)]);
  });
}

function earthenSurface(sections:Section[], from:number, end:number, invert=false, cap=false) {
  const xyz:number[]=[],uv:number[]=[];
  const rings=sections.map(ring);
  function emit(a:THREE.Vector3,b:THREE.Vector3,c:THREE.Vector3,reverse=false) {
    for(const p of reverse?[a,c,b]:[a,b,c]) {
      xyz.push(...p.toArray());uv.push(.49+p.x*.39+p.z*.14,p.y*.65-p.z*.21);
    }
  }
  for(let row=from;row<end;row++) {
    for(let i=0;i<SIDES;i++) {
      const n=(i+1)%SIDES;
      const a=rings[row],b=rings[row+1];
      emit(a[i],b[i],b[n],invert);
      emit(a[i],b[n],a[n],invert);
    }
  }
  if(cap) {
    const arc=rings[end];
    const section=sections[end];
    const center=vec([section[4],section[3]+section[1]*.38,section[2]-(invert?0:.024)]);
    for(let i=0;i<SIDES;i++) emit(center,arc[(i+1)%SIDES],arc[i],invert);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.computeVertexNormals();
  return g;
}

function kettleShell() {
  const profile=[[0,0],[.148,0],[.187,.043],[.207,.109],[.217,.195],[.203,.256],
    [.155,.294],[.146,.318],[.151,.332],[.132,.332],[.123,.304],[.167,.244],
    [.184,.194],[.173,.093],[.141,.047],[0,.046]];
  const g=new THREE.LatheGeometry(profile.map(([r,y])=>new THREE.Vector2(r,y)),28);
  const p=g.getAttribute('position');
  for(let i=0;i<p.count;i++) {
    const a=Math.atan2(p.getX(i),p.getZ(i)), y=p.getY(i);
    const dents=.051*Math.exp(-Math.pow((y-.173)/.051,2))*Math.max(0,Math.cos(a*1.7-.35))**9;
    const scuffs=y<.292&&y>.034?.034*Math.sin(a*8.1)*Math.cos(a*4.0+y*9):0;
    p.setX(i,p.getX(i)*(1-dents+scuffs));p.setZ(i,p.getZ(i)*(1-dents+scuffs));
  }
  g.computeVertexNormals();
  return removeLathePoleTriangles(g);
}

function removeLathePoleTriangles(geometry: THREE.LatheGeometry) {
  const index=geometry.getIndex()!;
  const coordinates=geometry.getAttribute('position');
  const keep:number[]=[];
  const a=new THREE.Vector3(), b=new THREE.Vector3(), c=new THREE.Vector3();
  for(let i=0;i<index.count;i+=3) {
    const p=index.getX(i),q=index.getX(i+1),r=index.getX(i+2);
    a.fromBufferAttribute(coordinates,p);
    b.fromBufferAttribute(coordinates,q).sub(a);
    c.fromBufferAttribute(coordinates,r).sub(a);
    if(b.cross(c).lengthSq()>1e-16) keep.push(p,q,r);
  }
  geometry.setIndex(keep);
  return geometry;
}

export function createBadgerBurrowCampModel(options: BadgerBurrowCampOptions = {}) {
  const root = new THREE.Group();
  root.name = 'Camp_badger_burrow';
  const frame = new THREE.Group();
  root.add(frame);
  const nodes: Record<string, THREE.Group> = {};
  const meshes: Record<string, THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>> = {};
  function add(id: string, name: string, geometry: THREE.BufferGeometry,
    material: THREE.MeshStandardMaterial, color: string, seed: number, variation?: number) {
    let part = nodes[id];
    if (!part) {
      part = new THREE.Group();
      part.name = id;
      part.userData.componentId = id;
      nodes[id] = part;
      frame.add(part);
    }
    const mesh = new THREE.Mesh(tint(geometry, color, seed, variation), material);
    mesh.name = name;
    mesh.userData.componentId = id;
    mesh.castShadow = options.castShadow ?? false;
    mesh.receiveShadow = options.receiveShadow ?? false;
    meshes[id + '-' + part.children.length] = mesh;
    part.add(mesh);
  }
  function finish(name: string, map?: THREE.Texture, extra: THREE.MeshStandardMaterialParameters = {}) {
    return new THREE.MeshStandardMaterial({ name, vertexColors: true, map, roughness: .94,
      wireframe: options.wireframe ?? false, ...extra });
  }

  const clay=finish('Grainy earthen facets and moss',bake('Loam grain and worn clay chips',(x,y,n)=>
    179+29*Math.cos(x*.24+y*.17)*Math.sin(y*.19+x*.095)+22*Math.sin(x*.8+y*.68)*Math.cos(y*.93)
      +31*n+10*Math.sin(x*.11-y*.067)));
  const wood=finish('Mottled yellow-brown bark',bake('Root grain and old knots',(x,y,n)=>
    195+22*Math.sin(x*.48+2*Math.sin(y*.13))+14*Math.cos(x*.83+y*.09)+25*n));
  const iron=finish('Pitted dark iron and bronze corrosion',bake('Rust pits and scratched cast iron',(x,y,n)=>
    151+36*Math.sin(x*.23+y*.15)*Math.cos(x*.29-y*.21)+15*Math.cos(y*.85-x*.49)+34*n),
    {metalness:.31,roughness:.85});
  add('carved-earthen-lip','Front baked clay entrance rim',earthenSurface(OUTER,0,2),clay,'#7e4a30',30,.37);
  add('broad-dirt-mound','Broad earthen mound back and crown',earthenSurface(OUTER,2,7,false,true),clay,'#794830',51,.38);
  add('interior-tunnel-throat','First two real tunnel sections',earthenSurface(INNER,0,2,true),clay,'#55331d',61,.26);
  add('far-tunnel-and-floor','Enclosed rear cavity and floor',earthenSurface(INNER,2,5,true,true),clay,'#2c1d11',47,.17);
  for(const id of ['interior-tunnel-throat-0','far-tunnel-and-floor-0']) {
    const floor=meshes[id].geometry;
    const points=floor.getAttribute('position'),color=floor.getAttribute('color');
    const farColor=new THREE.Color('#100c08');
    for(let i=0;i<points.count;i++){
      const depth=THREE.MathUtils.smoothstep(points.getZ(i),-.53,.92);
      const channel=new THREE.Color().setRGB(color.getX(i),color.getY(i),color.getZ(i));
      channel.lerp(farColor,1-depth);
      color.setXYZ(i,channel.r,channel.g,channel.b);
    }
  }

  const roots:[string,string,Joint[]][]=[
    ['arched-entrance-roots','Left arch-root shoulder',[[-1.158,.043,.751,.055],[-.892,.259,.952,.096],[-.781,.554,.994,.099],
      [-.656,.837,1.011,.094],[-.407,1.035,1.032,.105],[-.161,1.226,.951,.101],[.039,1.24,.873,.064],[.301,1.26,.733,.027]]],
    ['arched-entrance-roots','Right arch-root shoulder',[[.847,.133,1.002,.035],[.768,.378,1.061,.069],[.709,.672,1.042,.096],
      [.562,.935,1.014,.108],[.321,1.091,.981,.091],[.081,1.121,.993,.074],[-.235,1.179,.933,.031]]],
    ['long-root-branches','Spreading left flank root',[[-.635,.836,.934,.075],[-.832,.719,.884,.071],[-1.077,.573,.763,.069],
      [-1.244,.370,.638,.057],[-1.359,.156,.545,.041],[-1.423,.036,.398,.021]]],
    ['long-root-branches','Long right shoulder root',[[.512,.997,.975,.086],[.739,.875,.921,.078],
      [.968,.774,.800,.071],[1.084,.591,.712,.070],[1.284,.384,.586,.048],[1.405,.093,.441,.024]]],
    ['long-root-branches','Downward opening-side fork',[[-.47,.970,.969,.075],[-.490,.764,1.038,.067],
      [-.551,.578,1.074,.058],[-.652,.340,1.049,.041],[-.603,.126,1.021,.025]]],
    ['smaller-root-tips','Gnarled lower fork',[[-.862,.333,.974,.052],[-.854,.205,1.080,.048],
      [-.887,.081,1.082,.036],[-.912,.024,1.073,.013]]],
    ['smaller-root-tips','Right diverging spur',[[.922,.792,.805,.051],[1.100,.860,.686,.042],
      [1.248,.691,.563,.040],[1.292,.583,.488,.018]]],
    ['smaller-root-tips','Shallow crown root twig',[[-.165,1.232,.929,.054],[-.039,1.383,.704,.048],
      [.214,1.382,.560,.042],[.357,1.459,.451,.026],[.461,1.489,.336,.013]]],
    ['smaller-root-tips','Left shoulder fork',[[-.744,.829,.955,.063],[-.854,.915,.780,.049],
      [-.997,.837,.648,.038],[-1.126,.716,.557,.015]]],
    ['smaller-root-tips','Entrance right root taper',[[.704,.627,1.056,.060],[.810,.553,1.085,.041],
      [.957,.285,1.087,.032],[1.071,.067,1.054,.015]]],
  ];
  roots.forEach(([id,name,knots],i)=>add(id,name,taperedSweep(knots,i<2?15:10,i<2?10:7,.16,i),wood,i%3===0?'#986039':'#8c5934',47+i,.39));
  const moss:[XYZ,XYZ][]=[
    [[-.480,1.428,.09],[.455,.104,.324]],[[.733,1.284,.367],[.241,.078,.210]],
    [[-.993,1.002,.510],[.264,.059,.210]],[[.300,1.497,-.376],[.235,.066,.170]],
  ];
  const ground=[meshes['broad-dirt-mound-0'],meshes['carved-earthen-lip-0']];
  const ray=new THREE.Raycaster();
  function drapeMoss(geometry:THREE.BufferGeometry) {
    const points=geometry.getAttribute('position');
    for(let i=0;i<points.count;i++){
      ray.set(vec([points.getX(i),2.1,points.getZ(i)]),vec([0,-1,0]));
      const [contact]=ray.intersectObjects(ground,false);
      if(!contact) throw new Error('A moss patch extends outside the mound');
      points.setY(i,contact.point.y + points.getY(i)*.72-.018);
    }
    geometry.computeVertexNormals();
    return geometry;
  }
  moss.forEach(([p,scale],i)=>{
    add('patches-of-moss','Rounded moss patch',drapeMoss(new THREE.IcosahedronGeometry(1,1)
      .scale(...scale).rotateY(.54*i).translate(p[0],0,p[2])),clay,'#686530',51+i,.37);
    for(let j=0;j<3;j++) {
      add('patches-of-moss','Small lichen tuft on moss edge',drapeMoss(new THREE.IcosahedronGeometry(1)
        .scale(.091,.042,.081).translate(p[0]+Math.sin(j*2)*scale[0]*.85,.022,p[2]+Math.cos(j*2)*scale[2]*.84)),
        clay,'#787437',29+i+j,.32);
    }
  });
  const geodes:XYZ[]=[
    [-1.198,.051,.934],[-1.066,.064,.988],[-.834,.121,1.018],[-.749,.056,1.112],
    [-.479,.066,.934],[.475,.054,1.021],[.613,.101,1.065],[1.433,.049,.923],
    [1.259,.099,.724],[-1.212,.497,.739],[1.272,.476,.572],[-.401,.063,.291],[.239,.083,.496],
  ];
  geodes.forEach((p,i)=>{
    const n=.047+.057*seeded(i*3.9);
    add('scattered-entry-cobbles','Faceted clay and slate fragment',new THREE.IcosahedronGeometry(1,i%5===0?1:0)
      .scale(n*1.34,n*.63,n*.94).rotateY(i*.91).translate(...p),clay,['#6d5946','#927155','#746353'][i%3],28+i,.43);
  });

  const pot:XYZ=[.925,.012,1.245];
  add('dented-kettle-shell','Dented hollow cast-iron kettle wall',kettleShell().translate(...pot),iron,'#57524b',45,.36);
  add('kettle-lip-and-strap-hinges','Kettle rolled mouth ring',new THREE.TorusGeometry(.146,.016,6,22).rotateX(Math.PI/2)
    .translate(pot[0],.341,pot[2]),iron,'#796250',51,.33);
  for(const side of [-1,1]) {
    const x=pot[0]+side*.158;
    add('kettle-lip-and-strap-hinges','Hinged bail pivot',new THREE.IcosahedronGeometry(.034)
      .scale(1,1,.78).translate(x,.290,pot[2]+.004),iron,'#6b503e',61+side,.27);
  }
  add('kettle-bail-handle','Curved kettle carrying bail',taperedSweep([
    [.745,.300,1.245,.012],[.748,.445,1.242,.014],[.821,.525,1.239,.010],
    [.952,.559,1.236,.010],[1.065,.510,1.239,.011],[1.100,.427,1.242,.011],[1.093,.307,1.245,.012],
  ],16,6,.04,60),iron,'#4c463c',56,.24);
  add('kettle-bail-handle','Wrapped wood carry grip',taperedSweep([
    [.849,.550,1.237,.021],[.923,.560,1.234,.023],[.990,.554,1.235,.020],
  ],5,8,.095,55),wood,'#89603e',57,.22);
  add('kettle-spout','Bent iron pouring spout',taperedSweep([
    [.748,.180,1.277,.058],[.688,.196,1.289,.046],[.637,.255,1.299,.036],[.597,.301,1.313,.024],
  ],8,9,.10,41),iron,'#69594b',42,.38);
  add('kettle-spout','Black spout mouth',new THREE.CylinderGeometry(.020,.020,.011,10)
    .rotateZ(.55).translate(.595,.299,1.313),iron,'#352a23',43,.28);

  const lid:XYZ=[1.262,.243,1.189];
  const lidPlate=removeLathePoleTriangles(new THREE.LatheGeometry([[0,-.018],[.180,-.020],[.218,-.010],[.226,.005],
    [.208,.019],[.177,.016],[.11,.023],[0,.046]].map(([r,y])=>new THREE.Vector2(r,y)),24));
  lidPlate.rotateX(.95).rotateZ(-.245).translate(...lid);
  add('leaning-scrap-lid','Dented standalone spare lid',lidPlate,iron,'#665a50',50,.34);
  add('leaning-scrap-lid','Lid grip and raised knob',new THREE.CylinderGeometry(.041,.026,.062,10)
    .rotateX(.95).rotateZ(-.245).translate(lid[0]+.017,lid[1]+.024,lid[2]+.043),iron,'#85674f',51,.26);
  const bounds = new THREE.Box3().setFromObject(frame, true);
  const scale = vec([3.2,1.6,2.8]).divide(bounds.getSize(new THREE.Vector3()));
  const center = bounds.getCenter(new THREE.Vector3());
  for (const mesh of Object.values(meshes)) {
    mesh.geometry.translate(-center.x, -bounds.min.y, -center.z).scale(scale.x, scale.y, scale.z);
  }
  for (const part of Object.values(nodes)) {
    const box = new THREE.Box3().setFromObject(part, true);
    const pivot = box.getCenter(new THREE.Vector3());
    pivot.y = box.min.y;
    part.position.copy(pivot);
    part.children.forEach((child) => child.position.sub(pivot));
  }
  const mount = new THREE.Object3D();
  mount.name = 'BadgerBurrowGroundPivot';
  root.add(mount);
  root.updateMatrixWorld(true);
  if (options.mergeForExport) {
    for (const material of new Set(Object.values(meshes).map((mesh) => mesh.material))) {
      const pieces = Object.values(meshes).filter((mesh) => mesh.material === material)
        .map((mesh) => mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      const packed = mergeGeometries(pieces);
      pieces.forEach((piece) => piece.dispose());
      if (!packed) throw new Error('Could not batch the badger burrow');
      const batch = new THREE.Mesh(packed, material);
      batch.name = material.name.replaceAll(' ', '_');
      batch.castShadow = options.castShadow ?? false;
      batch.receiveShadow = options.receiveShadow ?? false;
      root.add(batch);
    }
    frame.removeFromParent();
    Object.values(meshes).forEach((mesh) => mesh.geometry.dispose());
  } else {
    Object.defineProperty(root.userData, 'sculptRuntime', { value: {
      nodes, meshes, sockets: { mount },
      colliders: Object.fromEntries(Object.entries(nodes).map(([id, part]) => [id, new THREE.Box3().setFromObject(part, true)])),
      destructionGroups: Object.fromEntries(Object.entries(nodes).map(([id, part]) => [id, [part]])),
    } });
  }
  return root;
}

