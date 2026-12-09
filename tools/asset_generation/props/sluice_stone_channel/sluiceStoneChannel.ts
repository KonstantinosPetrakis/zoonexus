import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';

export interface StoneSluiceChannelOptions {
  variant?: string;
  mergeForExport?: boolean;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

const STONES = ['#777770', '#807b72', '#6f746f', '#868177', '#75756c', '#7e7c74'];

function noise(seed: number): number {
  let mixed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 4294967296;
}

function palette(colors: readonly string[], index: number): string {
  return colors[index % colors.length];
}

function ashlarTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const size = 256;
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not build ashlar surface');
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const seed = x + y * size;
      const ridge = Math.sin(x * 0.13 + Math.sin(y * 0.25) * 1.2) * Math.sin(y * 0.11);
      const grain = 204 + 25 * ridge + 30 * noise(seed * 3);
      const field = Math.cos(x * 0.065 + y * 0.10) + Math.sin(y * 0.09) * 0.7 + noise(seed);
      const moss = Math.max(0, Math.min((field - 1.62) * 2.0, 1));
      const offset = seed * 4;
      image.data[offset] = grain - moss * 55;
      image.data[offset + 1] = grain - moss * 34;
      image.data[offset + 2] = grain - moss * 114;
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'Moss and rock grain';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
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


function flowTexture(variant: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const resolution = 256;
  canvas.width = canvas.height = resolution;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create the channel water texture');
  const palettes: Record<string, [number[], number[]]> = {
    neutral: [[9, 113, 107], [87, 205, 190]],
    blue: [[12, 85, 138], [99, 195, 235]],
    red: [[124, 43, 84], [233, 137, 178]],
  };
  const [deep, highlight] = palettes[variant] ?? palettes.neutral;
  const image = context.createImageData(resolution, resolution);
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      const u = x / (resolution - 1);
      const v = y / (resolution - 1);
      const wave = 0.08 * Math.sin(u * Math.PI * 4) + 0.035 * Math.sin(u * Math.PI * 10 + 0.7);
      const band = Math.exp(-(((v - 0.46 - wave) / 0.053) ** 2));
      const secondary = Math.exp(-(((v - 0.61 - wave * 0.7) / 0.082) ** 2));
      const ripple = 0.055 * Math.sin(u * Math.PI * 16 + v * Math.PI * 7);
      const fade = Math.min(1, Math.min(v, 1 - v) * 3.8);
      const blend = Math.min(1, Math.max(0, 0.08 + fade * (0.19 + band * 0.45 + secondary * 0.19 + ripple)));
      const offset = (y * resolution + x) * 4;
      for (let i = 0; i < 3; i++) image.data[offset + i] = THREE.MathUtils.lerp(deep[i], highlight[i], blend);
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'Baked channel ripples (' + variant + ')';
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createStoneSluiceChannelModel(options: StoneSluiceChannelOptions = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Sluice_stone_channel';
  const parts = new THREE.Group();
  parts.name = 'Sluice assemblies';
  root.add(parts);
  const variant = options.variant ?? 'neutral';
  const stone = new THREE.MeshStandardMaterial({name:'Chiseled mossy stone', map:ashlarTexture(), roughness:.92,vertexColors:true});
  const moss = new THREE.MeshStandardMaterial({name:'Crevice moss', roughness:.96,vertexColors:true});
  const water = new THREE.MeshStandardMaterial({
    name: 'Enchanted water ' + variant, map: flowTexture(variant), color: 0xa5b7b7, roughness:.67,
    metalness:.04, emissive: 0xffffff, emissiveIntensity:.11,
  });
  water.emissiveMap = water.map;
  const nodes: Record<string, THREE.Group> = {};
  const meshes: Record<string, THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>> = {};
  const sockets: Record<string, THREE.Object3D> = {};
  function part(id: string): THREE.Group {
    const node = new THREE.Group();
    node.name = id;
    node.userData.componentId = id;
    parts.add(node);
    nodes[id] = node;
    return node;
  }
  function add(node: THREE.Group, label: string, geometry: THREE.BufferGeometry, material: THREE.MeshStandardMaterial): void {
    material.wireframe = options.wireframe ?? false;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = label;
    mesh.userData.componentId = node.name;
    mesh.userData.explodeWithParent = true;
    mesh.castShadow = options.castShadow ?? true;
    mesh.receiveShadow = options.receiveShadow ?? true;
    node.add(mesh);
    meshes[node.name + ':' + label] = mesh;
  }

  const bed = part('bed');
  add(bed, 'Full-length floor', block(3.2,.105,1.60,.032,'#76736b',11).translate(0,.0525,0), stone);
  const lining = part('lining');
  for (let i = 0; i < 4; i++) {
    add(lining, 'Recessed light cutstone ' + i, block(.785,.055,.91,.012,palette(STONES,i),19+i)
      .translate(-1.197 + .797*i,.123,0),stone);
  }

  const surface = part('water');
  const surfaceMesh = new THREE.PlaneGeometry(3.157,.824,16,5).rotateX(-Math.PI/2).translate(0,.183,0).toNonIndexed();
  add(surface, 'Recessed moving-water illustration', surfaceMesh, water);

  const chips = new TessellateModifier(.16,3);
  for (const sign of [-1,1]) {
    const side = sign > 0 ? 'south' : 'north';
    const curb = part(side+'-curb');
    const seams = part(side+'-moss');
    for (let i = 0; i < 3; i++) {
      const seed = 61 + i + (sign>0?7:0);
      const shade = palette(STONES,i + (sign>0?3:0));
      const x = (i-1)*1.067;
      const unfinished = block(1.058,.359,.376,.048,shade,seed);
      const detailed = chips.modify(unfinished);
      if (detailed!==unfinished) unfinished.dispose();
      detailed.computeVertexNormals();
      add(curb, 'Carved curb stone '+(i+1),paint(detailed,shade,seed).translate(x,.263,sign*.597),stone);

      for (let patch = 0; patch < 5; patch++) {
        const at = x + (patch<3 ? .49 : -.485) + (noise(seed+patch)-.5)*.065;
        const z = sign*(.726+noise(seed*17+patch)*.042);
        const shape = new THREE.IcosahedronGeometry(1,0).scale(.062,.025 + noise(seed+patch)*.02,.034)
          .translate(at,.111 + Math.min(patch,2)*.013,z);
        add(seams,'Localized moss '+i+'.'+patch,paint(shape,patch%2?'#617044':'#53653b',seed+patch),moss);
      }
    }
  }
  for (const sign of [-1,1]) {
    const lip = part(sign<0?'western-lip':'eastern-lip');
    const x = sign * 1.562;
    add(lip, 'Low open end lip', block(.077,.122,1.55,.018,'#6d6b64',43).translate(x,.061,0),stone);
    const dock=new THREE.Object3D();
    dock.name=sign<0?'join-west':'join-east';
    dock.position.set(sign*1.6,.183,0);
    lip.add(dock);
    sockets[dock.name]=dock;
  }

  for (const node of Object.values(nodes)) {
    const box=new THREE.Box3().setFromObject(node,true);
    const pivot=box.getCenter(new THREE.Vector3());
    pivot.y=box.min.y;
    node.position.copy(pivot);
    node.children.forEach((child)=>child.position.sub(pivot));
  }
  const body=new THREE.Box3().setFromObject(parts,true);
  const scale=new THREE.Vector3(3.2,.45,1.6).divide(body.getSize(new THREE.Vector3()));
  const center=body.getCenter(new THREE.Vector3());
  parts.scale.copy(scale);
  parts.position.set(-center.x*scale.x,-body.min.y*scale.y,-center.z*scale.z);
  root.updateMatrixWorld(true);
  if (options.mergeForExport) {
    const batches=new Map<THREE.MeshStandardMaterial,THREE.BufferGeometry[]>();
    Object.values(meshes).forEach((mesh)=>{
      const batch=batches.get(mesh.material)??[];
      batch.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
      batches.set(mesh.material,batch);
    });
    parts.removeFromParent();
    for (const [material,batch] of batches) {
      const geometry=mergeGeometries(batch);
      batch.forEach((item)=>item.dispose());
      if (!geometry) throw new Error('Could not merge sluice material '+material.name);
      const mesh=new THREE.Mesh(geometry,material);
      mesh.name=root.name+'_'+material.name.replaceAll(' ','_');
      root.add(mesh);
    }
    Object.values(meshes).forEach((mesh)=>mesh.geometry.dispose());
  } else {
    Object.defineProperty(root.userData,'sculptRuntime',{value:{
      nodes,meshes,sockets,
      colliders:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,new THREE.Box3().setFromObject(node,true)])),
      destructionGroups:Object.fromEntries(Object.entries(nodes).map(([id,node])=>[id,[node]])),
    }});
  }
  return root;
}

