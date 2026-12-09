import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface HangingFarmLanternOptions {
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
  if (!context) throw new Error('Could not build cedar grain');
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (2 * x) / size;
      const v = y / size;
      const wave = u + 0.012 * Math.sin(v * 10 + u * 25) + 0.004 * Math.sin(v * 26 + u * 90);
      const scar = Math.max(0, Math.sin(wave * 85)) ** 18;
      const knotDistance = Math.hypot((u - 0.39) * 16, (v - 0.56) * 8);
      const grain = 218 + 15 * Math.sin(wave * 134) + 8 * Math.sin(wave * 305)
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
  texture.name = 'Procedural end-to-end cedar grain';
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

function slatePier(profile: ReadonlyArray<readonly [number, number]>, color: string, seed: number) {
  const corners = [[-.88, 1], [.88, 1], [1, .88], [1, -.88], [.88, -1], [-.88, -1], [-1, -.88], [-1, .88]];
  const position: number[] = [];
  const uv: number[] = [];
  function vertex(corner: number, y: number, radius: number, u: number) {
    const [x, z] = corners[corner % corners.length];
    position.push(x * radius, y, z * radius);
    uv.push(u, y * .79);
  }
  for (let i = 1; i < profile.length; i++) {
    const [bottom, rb] = profile[i - 1];
    const [top, rt] = profile[i];
    for (let j = 0; j < corners.length; j++) {
      if (rb > 0) {
        vertex(j, bottom, rb, 0); vertex(j + 1, bottom, rb, 1); vertex(j + 1, top, rt, 1);
      }
      if (rt > 0) {
        vertex(j, bottom, rb, 0); vertex(j + 1, top, rt, 1); vertex(j, top, rt, 0);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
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


const TAU=Math.PI*2;
const LAMP_X=.622;

function hookPoints() {
  return [[.080,2.78,0],[.17,3.015,.007],[.335,3.211,.005],[.519,3.254,0],
    [.645,3.207,0],[.678,3.092,.005],[.638,3.001,.01],[.600,3.012,.01]]
    .map(xyz=>new THREE.Vector3(...xyz));
}

export function createHangingFarmLanternModel(options:HangingFarmLanternOptions={}) {
  const themes={
    amber:{color:'#ffd140',emissive:'#da7803',low:'#ae5914',high:'#efaa43',flame:'#ffd854'},
    cyan:{color:'#58f1f1',emissive:'#04b7bd',low:'#25898f',high:'#6bdadc',flame:'#b9fffa'},
    pink:{color:'#ff8dd0',emissive:'#cf359e',low:'#903872',high:'#e45fa6',flame:'#ffd0e0'},
  };
  const theme=themes[options.variant as keyof typeof themes]??themes.amber;
  const root=new THREE.Group();root.name='Light_hanging_lantern';
  const frame=new THREE.Group();root.add(frame);
  const grain=grainTexture();
  grain.wrapS=grain.wrapT=THREE.RepeatWrapping;
  const matte=new THREE.MeshStandardMaterial({name:'Weathered wood slate and brass',map:grain,vertexColors:true,roughness:.87});
  const glow=new THREE.MeshStandardMaterial({name:'Tinted lantern glazing',color:theme.color,emissive:theme.emissive,
    emissiveIntensity:.51,vertexColors:true,roughness:.62,metalness:.36});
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
        if(node===timber) uv.setX(i,.023+.452*u);
        else if(node===footing) uv.setX(i,.543+.397*u);
        else uv.setXY(i,.982,.50);
      }
    }
    const mesh=new THREE.Mesh(geometry,material);mesh.name=name;mesh.userData.componentId=node.name;
    mesh.castShadow=options.castShadow??false;mesh.receiveShadow=options.receiveShadow??false;
    meshes[node.name+'-'+node.children.length]=mesh;node.add(mesh);
  }
  const footing=group('stone-footing'), timber=group('crooked-wood-upright'), fasteners=group('wood-iron-bands');
  const iron=group('wrought-iron-hook'), links=group('hanging-eyelet'), hood=group('brass-hood');
  const cage=group('barrel-cage'), cup=group('lower-brass-cup'), glass=group('colored-glass');

  add(footing,'Tapering beveled gray stone socket',
    slatePier([[0,0],[0,.423],[.063,.444],[.488,.337],[.568,.295],[.568,0]],'#626263',125));
  add(footing,'Exposed right socket fracture',
    block(.357,.20,.31,.041,'#70716e',129).rotateY(.20).translate(.206,.109,.258));
  add(footing,'Exposed left socket fracture',
    block(.321,.173,.31,.041,'#5c5e60',131).rotateY(-.20).translate(-.225,.10,.258));

  const upright=new THREE.CatmullRomCurve3([
    new THREE.Vector3(-.07,.48,0),new THREE.Vector3(-.077,.98,.059),new THREE.Vector3(-.112,1.52,.071),
    new THREE.Vector3(-.063,2.15,.042),new THREE.Vector3(.026,2.76,.008),
    new THREE.Vector3(.044,3.27,-.017),new THREE.Vector3(.063,3.35,-.025),
  ]);
  add(timber,'Continuous slightly bent timber post',swept(upright,17,6,(u,j)=>(.115-.027*u)*
    (1+.097*Math.sin(j*2.16+u*2.12)),'#5d4431',145));

  for(const t of [.35,.80]) {
    const start=upright.getPointAt(t-.018),end=upright.getPointAt(t+.020);
    const cut=new THREE.CatmullRomCurve3([start,upright.getPointAt(t),end]);
    add(fasteners,'Dark iron band around the post',swept(cut,1,6,()=>.129,'#4d4642',161));
    const spot=upright.getPointAt(t);
    const nail=paint(new THREE.IcosahedronGeometry(.024,0).scale(1,1,.55),'#71655a',165);
    add(fasteners,'Single exposed hand-set rivet',nail.translate(spot.x,spot.y,spot.z+.125));
  }
  const hook=new THREE.CatmullRomCurve3(hookPoints());
  add(iron,'Curved iron arm with rolled hanging tip',swept(hook,19,5,u=>.038-.021*u**1.94,'#45403c',190));
  const eyelet=new THREE.TorusGeometry(.062,.014,4,10);
  add(links,'Rounded loop between hook and lantern',paint(eyelet.toNonIndexed().translate(LAMP_X,2.940,.012),
    '#7e6134',200));
  eyelet.dispose();

  add(hood,'Spun brass shade and collar',
    octagon([[2.695,0],[2.695,.169],[2.727,.209],[2.753,.202],[2.824,.126],[2.850,.096],[2.852,0]],'#70532c',214,8)
      .translate(LAMP_X,0,.012));
  add(hood,'Top turn-button for the hanging loop',
    octagon([[2.831,0],[2.831,.071],[2.876,.068],[2.907,.042],[2.907,0]],'#88652d',222,6).translate(LAMP_X,0,.012));
  add(cup,'Rounded bottom brass oil-cup',
    octagon([[2.10,0],[2.10,.070],[2.123,.111],[2.164,.146],[2.239,.166],[2.253,.151],[2.253,0]],'#6b5438',228,8)
      .translate(LAMP_X,0,.012));
  add(cage,'Band around the glass at its widest point',
    octagon([[2.452,.162],[2.452,.191],[2.486,.191],[2.486,.162],[2.452,.162]],'#8b6a3a',236,8)
      .translate(LAMP_X,0,.012));
  for(let i=0;i<4;i++) {
    const angle=TAU*(i+.50)/4;
    const radius=.179;
    const outfacing=new THREE.Vector3(Math.sin(angle),0,Math.cos(angle));
    const curve=new THREE.CatmullRomCurve3([
       new THREE.Vector3(LAMP_X+outfacing.x*.147,2.225,.012+outfacing.z*.147),
       new THREE.Vector3(LAMP_X+outfacing.x*radius,2.463,.012+outfacing.z*radius),
       new THREE.Vector3(LAMP_X+outfacing.x*.145,2.716,.012+outfacing.z*.145),
    ]);
    add(cage,'Arched bronze glass guard',swept(curve,3,4,()=>.012,'#705638',244+i));
  }

  const bulb=octagon([[2.226,0],[2.226,.134],[2.314,.167],[2.450,.177],[2.561,.167],
    [2.681,.140],[2.725,.119],[2.725,0]],theme.high,251,8).translate(LAMP_X,0,.012);
  const pos=bulb.getAttribute('position');
  const colors=bulb.getAttribute('color');
  const dark=new THREE.Color(theme.low),flame=new THREE.Color(theme.flame);
  for(let i=0;i<pos.count;i++) {
    const falloff=Math.max(0,1-Math.abs(pos.getY(i)-2.434)/.288);
    const w=.17+.8*falloff;
    const tint=dark.clone().lerp(flame,w);
    colors.setXYZ(i,tint.r,tint.g,tint.b);
  }
  add(glass,'Glowing wide barrel-shaped glass chamber',bulb,glow);

  const bounds=new THREE.Box3().setFromObject(frame,true);
  const size=new THREE.Vector3(1.3,3.4,.9).divide(bounds.getSize(new THREE.Vector3()));
  const center=bounds.getCenter(new THREE.Vector3());
  for(const geom of Object.values(meshes)) geom.geometry.translate(-center.x,-bounds.min.y,-center.z).scale(size.x,size.y,size.z);
  for(const node of Object.values(nodes)) {
    const b=new THREE.Box3().setFromObject(node,true);
    const pivot=b.getCenter(new THREE.Vector3());pivot.y=b.min.y;
    node.position.copy(pivot);node.children.forEach(child=>child.position.sub(pivot));
  }
  const mount=new THREE.Object3D();mount.name='FarmLanternPivot';
  mount.position.set((LAMP_X-center.x)*size.x,(2.94-bounds.min.y)*size.y,(.012-center.z)*size.z);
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
      if(!geometry) throw new Error('Could not assemble the hanging lantern '+material.name);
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
