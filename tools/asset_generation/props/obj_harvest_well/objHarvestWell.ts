import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type ProceduralModelOptions = {
  variant?: string;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  textureSize?: number;
  textureAnisotropy?: number;
  qualityPriority?: 'reference-fidelity' | 'balanced';
};

export type ProceduralModelRuntime = {
  nodes: Record<string, THREE.Object3D>;
  meshes: Record<string, THREE.Mesh>;
  sockets: Record<string, THREE.Object3D>;
  colliders: Record<string, unknown>;
  destructionGroups: Record<string, THREE.Object3D[]>;
};

interface VariantPalette {
  waterDeep: string;
  waterMid: string;
  waterCaustic: string;
  waterEmissive: string;
  runeCore: string;
  runeGlow: string;
}

const VARIANT_PALETTES: Record<string, VariantPalette> = {
  blue: {
    waterDeep: '#103c68',
    waterMid: '#1f6496',
    waterCaustic: '#b8f0ff',
    waterEmissive: '#104e82',
    runeCore: '#e8fcff',
    runeGlow: '#80eeff',
  },
  red: {
    waterDeep: '#6a1242',
    waterMid: '#a8286b',
    waterCaustic: '#ffd6ee',
    waterEmissive: '#821552',
    runeCore: '#fff2fa',
    runeGlow: '#ff9ed2',
  },
  neutral: {
    waterDeep: '#103c68',
    waterMid: '#1f6496',
    waterCaustic: '#b8f0ff',
    waterEmissive: '#104e82',
    runeCore: '#e8fcff',
    runeGlow: '#80eeff',
  },
};

function seededNoise(x: number, y: number, seed: number): number {
  let v = Math.imul(x + seed * 17, 374761393) ^ Math.imul(y + seed * 31, 668265263);
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967295;
}

function fbm(u: number, v: number, seed: number): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 6;
  for (let o = 0; o < 4; o += 1) {
    const fx = u * freq;
    const fy = v * freq;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const n00 = seededNoise(ix, iy, seed + o * 13);
    const n10 = seededNoise(ix + 1, iy, seed + o * 13);
    const n01 = seededNoise(ix, iy + 1, seed + o * 13);
    const n11 = seededNoise(ix + 1, iy + 1, seed + o * 13);
    const nx0 = THREE.MathUtils.lerp(n00, n10, sx);
    const nx1 = THREE.MathUtils.lerp(n01, n11, sx);
    sum += THREE.MathUtils.lerp(nx0, nx1, sy) * amp;
    freq *= 2.05;
    amp *= 0.48;
  }
  return sum;
}

function createStoneTextures(size = 512): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const albedo = document.createElement('canvas');
  albedo.width = size;
  albedo.height = size;
  const aCtx = albedo.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);

  const rough = document.createElement('canvas');
  rough.width = size;
  rough.height = size;
  const rCtx = rough.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const norm = document.createElement('canvas');
  norm.width = size;
  norm.height = size;
  const nCtx = norm.getContext('2d')!;
  const nImg = nCtx.createImageData(size, size);

  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const macro = fbm(u, v, 7);
      const micro = seededNoise(x, y, 91);
      const mossMask = Math.max(0, (fbm(u * 1.4, v * 1.4, 53) - 0.56) * 2.4);

      const h = macro * 0.78 + micro * 0.22;
      heights[y * size + x] = h;

      // Stone base #6c7062 -> #959a84 highlights, blended with olive moss #4e662b
      let r = 98 + (h - 0.5) * 44;
      let g = 102 + (h - 0.5) * 44;
      let b = 88 + (h - 0.5) * 38;
      if (mossMask > 0) {
        const m = Math.min(0.85, mossMask);
        r = THREE.MathUtils.lerp(r, 76 + micro * 24, m);
        g = THREE.MathUtils.lerp(g, 108 + micro * 28, m);
        b = THREE.MathUtils.lerp(b, 42 + micro * 16, m);
      }

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(32, Math.min(235, Math.round(r)));
      aImg.data[idx + 1] = Math.max(32, Math.min(235, Math.round(g)));
      aImg.data[idx + 2] = Math.max(32, Math.min(235, Math.round(b)));
      aImg.data[idx + 3] = 255;

      const rv = Math.round((0.72 + (1 - h) * 0.14 + mossMask * 0.1) * 255);
      rImg.data[idx] = Math.min(255, rv);
      rImg.data[idx + 1] = Math.min(255, rv);
      rImg.data[idx + 2] = Math.min(255, rv);
      rImg.data[idx + 3] = 255;
    }
  }

  for (let y = 0; y < size; y += 1) {
    const yu = (y - 1 + size) % size;
    const yd = (y + 1) % size;
    for (let x = 0; x < size; x += 1) {
      const xl = (x - 1 + size) % size;
      const xr = (x + 1) % size;
      const dx = (heights[y * size + xr] - heights[y * size + xl]) * 2.4;
      const dy = (heights[yd * size + x] - heights[yu * size + x]) * 2.4;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const idx = (y * size + x) * 4;
      nImg.data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(rough);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = new THREE.CanvasTexture(norm);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;

  return { map, roughnessMap, normalMap };
}

function createWaterTextures(palette: VariantPalette, size = 512): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const albedo = document.createElement('canvas');
  albedo.width = size;
  albedo.height = size;
  const aCtx = albedo.getContext('2d')!;

  const emissive = document.createElement('canvas');
  emissive.width = size;
  emissive.height = size;
  const eCtx = emissive.getContext('2d')!;

  const rough = document.createElement('canvas');
  rough.width = size;
  rough.height = size;
  const rCtx = rough.getContext('2d')!;

  // Radial enchanted glow + bright inner ring halo around center rosette + domain-warped caustics
  const cx = size * 0.5;
  const cy = size * 0.5;
  const grad = aCtx.createRadialGradient(cx, cy, size * 0.06, cx, cy, size * 0.5);
  grad.addColorStop(0, palette.waterMid);
  grad.addColorStop(0.36, palette.waterMid);
  grad.addColorStop(0.45, palette.waterCaustic);
  grad.addColorStop(0.62, palette.waterDeep);
  grad.addColorStop(0.95, palette.waterMid);
  aCtx.fillStyle = grad;
  aCtx.fillRect(0, 0, size, size);

  const eGrad = eCtx.createRadialGradient(cx, cy, size * 0.06, cx, cy, size * 0.5);
  eGrad.addColorStop(0, palette.waterEmissive);
  eGrad.addColorStop(0.38, palette.waterMid);
  eGrad.addColorStop(0.45, palette.waterCaustic);
  eGrad.addColorStop(0.64, palette.waterDeep);
  eGrad.addColorStop(0.95, palette.waterEmissive);
  eCtx.fillStyle = eGrad;
  eCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#a8a8a8';
  rCtx.fillRect(0, 0, size, size);

  // Draw glowing domain-warped caustic web using seeded cellular points
  const pts: [number, number][] = [];
  const gridN = 9;
  for (let gy = 0; gy < gridN; gy += 1) {
    for (let gx = 0; gx < gridN; gx += 1) {
      const px = (gx + 0.15 + seededNoise(gx, gy, 101) * 0.7) * (size / gridN);
      const py = (gy + 0.15 + seededNoise(gx, gy, 202) * 0.7) * (size / gridN);
      pts.push([px, py]);
    }
  }

  const aImg = aCtx.getImageData(0, 0, size, size);
  const eImg = eCtx.getImageData(0, 0, size, size);
  const causticColor = new THREE.Color().setStyle(palette.waterCaustic, THREE.SRGBColorSpace);
  const cr = Math.round(causticColor.r * 255);
  const cg = Math.round(causticColor.g * 255);
  const cb = Math.round(causticColor.b * 255);

  const cellSize = size / gridN;
  const warpAmp = cellSize * 0.68;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const wx = (((x + (fbm(u, v, 31) - 0.5) * warpAmp) % size) + size) % size;
      const wy = (((y + (fbm(u, v, 67) - 0.5) * warpAmp) % size) + size) % size;
      const gx = Math.floor(wx / cellSize);
      const gy = Math.floor(wy / cellSize);
      let d1 = 1e9;
      let d2 = 1e9;
      for (let oy = -1; oy <= 1; oy += 1) {
        for (let ox = -1; ox <= 1; ox += 1) {
          const ngx = (gx + ox + gridN) % gridN;
          const ngy = (gy + oy + gridN) % gridN;
          const pt = pts[ngy * gridN + ngx];
          let dx = pt[0] - wx;
          let dy = pt[1] - wy;
          if (gx + ox < 0) dx -= size;
          if (gx + ox >= gridN) dx += size;
          if (gy + oy < 0) dy -= size;
          if (gy + oy >= gridN) dy += size;
          const d = Math.hypot(dx, dy);
          if (d < d1) {
            d2 = d1;
            d1 = d;
          } else if (d < d2) {
            d2 = d;
          }
        }
      }
      const edgeDist = (d2 - d1) / cellSize;
      const web = Math.pow(Math.max(0, 1 - edgeDist * 5.2), 2.4);
      const idx = (y * size + x) * 4;
      if (web > 0.02) {
        const w = Math.min(0.95, web * 0.9);
        aImg.data[idx] = Math.round(THREE.MathUtils.lerp(aImg.data[idx], cr, w));
        aImg.data[idx + 1] = Math.round(THREE.MathUtils.lerp(aImg.data[idx + 1], cg, w));
        aImg.data[idx + 2] = Math.round(THREE.MathUtils.lerp(aImg.data[idx + 2], cb, w));
        eImg.data[idx] = Math.round(THREE.MathUtils.lerp(eImg.data[idx], cr, w));
        eImg.data[idx + 1] = Math.round(THREE.MathUtils.lerp(eImg.data[idx + 1], cg, w));
        eImg.data[idx + 2] = Math.round(THREE.MathUtils.lerp(eImg.data[idx + 2], cb, w));
      }
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  eCtx.putImageData(eImg, 0, 0);

  const map = new THREE.CanvasTexture(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  const emissiveMap = new THREE.CanvasTexture(emissive);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(rough);
  roughnessMap.colorSpace = THREE.NoColorSpace;

  return { map, emissiveMap, roughnessMap };
}

function createFoliageMaterial(options: ProceduralModelOptions): THREE.MeshStandardMaterial {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, size, 0, 0);
  grad.addColorStop(0, '#1c3211');
  grad.addColorStop(0.55, '#2e4b19');
  grad.addColorStop(1, '#3d5d22');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Midrib vein highlight
  ctx.strokeStyle = 'rgba(138, 172, 74, 0.42)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(size * 0.5, size);
  ctx.lineTo(size * 0.5, 0);
  ctx.stroke();

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    name: 'moss_foliage',
    map,
    roughness: 0.85,
    metalness: 0.0,
    side: THREE.DoubleSide,
    wireframe: options.wireframe ?? false,
  });
}

function createRuneMaterial(palette: VariantPalette, options: ProceduralModelOptions): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    name: 'glowing_runes',
    color: new THREE.Color().setStyle(palette.runeCore, THREE.SRGBColorSpace),
    emissive: new THREE.Color().setStyle(palette.runeGlow, THREE.SRGBColorSpace),
    emissiveIntensity: 1.85,
    roughness: 0.18,
    metalness: 0.0,
    wireframe: options.wireframe ?? false,
  });
}

/**
 * Chamfered annular sector block (outward-facing CCW triangles, world-planar top UVs).
 */
function buildAnnularSectorGeometry(
  rInner: number,
  rOuter: number,
  angleStart: number,
  angleEnd: number,
  height: number,
  bevel = 0.03,
  arcSteps = 6,
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const b = Math.min(bevel, (rOuter - rInner) * 0.28, height * 0.35);
  const ringProfile: [number, number][] = [
    [rOuter, 0.0],
    [rOuter, Math.max(0.01, height - b)],
    [rOuter - b, height],
    [rInner + b, height],
    [rInner, Math.max(0.01, height - b)],
    [rInner, 0.0],
  ];

  const stride = ringProfile.length;
  for (let s = 0; s <= arcSteps; s += 1) {
    const t = s / arcSteps;
    const ang = THREE.MathUtils.lerp(angleStart, angleEnd, t);
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    for (let p = 0; p < stride; p += 1) {
      const [r, y] = ringProfile[p];
      const px = r * cos;
      const pz = r * sin;
      positions.push(px, y, pz);
      uvs.push(px * 0.45 + 0.5, pz * 0.45 + 0.5);
    }
  }

  for (let s = 0; s < arcSteps; s += 1) {
    const a = s * stride;
    const bIdx = (s + 1) * stride;
    for (let p = 0; p < stride; p += 1) {
      const pNext = (p + 1) % stride;
      indices.push(a + p, a + pNext, bIdx + pNext);
      indices.push(a + p, bIdx + pNext, bIdx + p);
    }
  }

  const addCap = (base: number, flip: boolean) => {
    const tris = [
      [0, 1, 2],
      [0, 2, 3],
      [0, 3, 4],
      [0, 4, 5],
    ];
    for (const [i0, i1, i2] of tris) {
      if (flip) indices.push(base + i0, base + i2, base + i1);
      else indices.push(base + i0, base + i1, base + i2);
    }
  };
  addCap(0, false);
  addCap(arcSteps * stride, true);

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Chamfered stone box with bottom at y=0 and world-scale planar UVs.
 */
function buildChamferedStoneBox(w: number, h: number, d: number, bevel = 0.02): THREE.BufferGeometry {
  const hw = w * 0.5;
  const hd = d * 0.5;
  const shape = new THREE.Shape();
  const r = Math.min(bevel, hw * 0.25, hd * 0.25);
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const b = Math.min(bevel, h * 0.25);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, h - b * 2),
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 1,
    curveSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, b, 0);
  return geo;
}

/**
 * Builds a semicircular palmette lunette relief assembly oriented along +Z at local radius rOuter.
 */
function buildPalmetteLunetteGroup(
  stoneMat: THREE.Material,
  mossMat: THREE.Material,
  options: ProceduralModelOptions,
): THREE.Group {
  const group = new THREE.Group();
  const lunetteRadius = 0.68;

  // Semicircular beveled base slab
  const semiShape = new THREE.Shape();
  semiShape.moveTo(-lunetteRadius, 0);
  semiShape.absarc(0, 0, lunetteRadius, Math.PI, 0, true);
  semiShape.closePath();

  const baseGeo = new THREE.ExtrudeGeometry(semiShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 1,
    curveSegments: 7,
  });
  baseGeo.rotateX(Math.PI / 2);
  // After rotateX(PI/2): shape +Y (arc) points along +Z? Wait: rotateX(PI/2) maps (x, y, z) -> (x, -z, y)
  // So depth [0..0.14] goes to -Y [0..-0.14], and arc +Y goes to +Z (towards outer rim!)
  // Flip so arc points inward (-Z) and top sits at y=0.262:
  baseGeo.rotateY(Math.PI);
  baseGeo.translate(0, 0.242, 0);

  const baseMesh = new THREE.Mesh(baseGeo, stoneMat);
  baseMesh.castShadow = options.castShadow ?? true;
  baseMesh.receiveShadow = options.receiveShadow ?? true;
  group.add(baseMesh);

  // Outer carved arch rim collar
  const archGeo = new THREE.TorusGeometry(lunetteRadius - 0.07, 0.042, 5, 14, Math.PI);
  archGeo.rotateX(Math.PI / 2);
  archGeo.rotateY(Math.PI);
  archGeo.scale(1, 0.45, 1);
  archGeo.translate(0, 0.258, 0);
  const archMesh = new THREE.Mesh(archGeo, stoneMat);
  archMesh.castShadow = options.castShadow ?? true;
  group.add(archMesh);

  // 5 radiating teardrop palmette ribs
  const fanAngles = [-0.88, -0.44, 0, 0.44, 0.88];
  for (let i = 0; i < fanAngles.length; i += 1) {
    const ang = fanAngles[i];
    const len = i === 2 ? 0.42 : i === 1 || i === 3 ? 0.36 : 0.26;
    const petalGeo = new THREE.CapsuleGeometry(0.036, len, 2, 5);
    petalGeo.rotateX(Math.PI / 2);
    petalGeo.scale(1.0, 0.45, 1.0);
    const petalMesh = new THREE.Mesh(petalGeo, stoneMat);
    const dist = 0.24;
    petalMesh.position.set(Math.sin(ang) * dist, 0.262, -Math.cos(ang) * dist);
    petalMesh.rotation.y = -ang;
    petalMesh.castShadow = options.castShadow ?? true;
    group.add(petalMesh);
  }

  // 2 curled lower volute spiral scrolls flanking the base of the palmette
  for (const side of [-1, 1]) {
    const pts: THREE.Vector3[] = [];
    const steps = 8;
    for (let k = 0; k <= steps; k += 1) {
      const t = k / steps;
      const theta = t * Math.PI * 1.45;
      const rad = THREE.MathUtils.lerp(0.14, 0.035, t);
      const px = side * (0.29 + Math.cos(theta) * rad);
      const pz = -0.075 - Math.sin(theta) * rad;
      pts.push(new THREE.Vector3(px, 0, pz));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const voluteGeo = new THREE.TubeGeometry(curve, 8, 0.028, 4, false);
    voluteGeo.scale(1, 0.45, 1);
    voluteGeo.translate(0, 0.258, 0);
    const voluteMesh = new THREE.Mesh(voluteGeo, stoneMat);
    voluteMesh.castShadow = options.castShadow ?? true;
    group.add(voluteMesh);
  }

  // Flat dark-olive crevice moss pads tucked tightly along base collar
  for (const [mx, mz] of [
    [-0.36, -0.02],
    [0.0, -0.015],
    [0.36, -0.02],
  ] as [number, number][]) {
    const mossGeo = new THREE.CylinderGeometry(0.085, 0.11, 0.014, 6);
    mossGeo.scale(1.4, 1.0, 0.65);
    const mossMesh = new THREE.Mesh(mossGeo, mossMat);
    mossMesh.position.set(mx, 0.246, mz);
    group.add(mossMesh);
  }

  return group;
}

/**
 * Builds carved C-volute spiral scrolls + recessed shadow bed on the central rosette disc.
 */
function buildCenterRosetteCarving(
  stoneMat: THREE.Material,
  recessMat: THREE.Material,
  options: ProceduralModelOptions,
): THREE.Group {
  const group = new THREE.Group();

  // Recessed darker stone relief bed inside the rosette collar for crisp spiral contrast
  const bedGeo = new THREE.CylinderGeometry(0.64, 0.64, 0.01, 24);
  bedGeo.translate(0, 0.264, 0);
  const bedMesh = new THREE.Mesh(bedGeo, recessMat);
  bedMesh.receiveShadow = options.receiveShadow ?? true;
  group.add(bedMesh);

  // Central carved dome boss
  const bossGeo = new THREE.SphereGeometry(0.14, 10, 6);
  bossGeo.scale(1, 0.18, 1);
  bossGeo.translate(0, 0.254, 0);
  const boss = new THREE.Mesh(bossGeo, stoneMat);
  boss.castShadow = options.castShadow ?? true;
  group.add(boss);

  // Outer carved ring collar inside the rosette disc
  const collarGeo = new THREE.TorusGeometry(0.66, 0.036, 5, 24);
  collarGeo.rotateX(Math.PI / 2);
  collarGeo.scale(1, 0.45, 1);
  collarGeo.translate(0, 0.264, 0);
  const collar = new THREE.Mesh(collarGeo, stoneMat);
  collar.castShadow = options.castShadow ?? true;
  group.add(collar);

  // 6 pairs of bold radial C-volute spiral scrolls ending in curled tips
  const petals = 6;
  for (let i = 0; i < petals; i += 1) {
    const baseAng = (i / petals) * Math.PI * 2;
    for (const sign of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      const steps = 10;
      for (let k = 0; k <= steps; k += 1) {
        const t = k / steps;
        let r: number;
        let a: number;
        if (t <= 0.62) {
          // Outward radiating spine along rosette petal
          const u = t / 0.62;
          r = THREE.MathUtils.lerp(0.14, 0.56, u);
          a = baseAng + sign * (0.045 + u * 0.22);
        } else {
          // Tight inward C-volute curl at outer rim
          const u = (t - 0.62) / 0.38;
          const phi = u * Math.PI * 1.4;
          const centerR = 0.48;
          const centerA = baseAng + sign * 0.29;
          const curlR = 0.08 * (1 - u * 0.45);
          const cx = Math.cos(centerA) * centerR;
          const cz = Math.sin(centerA) * centerR;
          const tx = cx + Math.cos(centerA - sign * phi) * curlR;
          const tz = cz + Math.sin(centerA - sign * phi) * curlR;
          pts.push(new THREE.Vector3(tx, 0, tz));
          continue;
        }
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, 9, 0.025, 4, false);
      tubeGeo.scale(1, 0.48, 1);
      tubeGeo.translate(0, 0.268, 0);
      const scroll = new THREE.Mesh(tubeGeo, stoneMat);
      scroll.castShadow = options.castShadow ?? true;
      group.add(scroll);
    }
  }

  return group;
}

/**
 * Builds an extruded arcane rune glyph stroke plate placed flush on stone or water.
 */
function buildRuneGlyphMesh(kind: number, runeMat: THREE.Material, scale = 0.16): THREE.Mesh {
  const shape = new THREE.Shape();
  const s = scale;
  const variant = kind % 4;
  if (variant === 0) {
    // V-fork glyph
    shape.moveTo(-s * 0.45, s * 0.5);
    shape.lineTo(0, -s * 0.5);
    shape.lineTo(s * 0.45, s * 0.5);
    shape.lineTo(s * 0.25, s * 0.5);
    shape.lineTo(0, -s * 0.15);
    shape.lineTo(-s * 0.25, s * 0.5);
    shape.closePath();
  } else if (variant === 1) {
    // Lightning S-hook glyph
    shape.moveTo(-s * 0.35, s * 0.5);
    shape.lineTo(s * 0.35, s * 0.5);
    shape.lineTo(s * 0.35, s * 0.1);
    shape.lineTo(-s * 0.1, -s * 0.05);
    shape.lineTo(s * 0.3, -s * 0.5);
    shape.lineTo(-s * 0.35, -s * 0.5);
    shape.lineTo(-s * 0.35, -s * 0.15);
    shape.lineTo(s * 0.05, 0.0);
    shape.lineTo(-s * 0.35, s * 0.25);
    shape.closePath();
  } else if (variant === 2) {
    // Branching staff rune
    shape.moveTo(-s * 0.12, -s * 0.52);
    shape.lineTo(s * 0.12, -s * 0.52);
    shape.lineTo(s * 0.12, s * 0.08);
    shape.lineTo(s * 0.45, s * 0.42);
    shape.lineTo(s * 0.28, s * 0.54);
    shape.lineTo(0, s * 0.22);
    shape.lineTo(-s * 0.28, s * 0.54);
    shape.lineTo(-s * 0.45, s * 0.42);
    shape.lineTo(-s * 0.12, s * 0.08);
    shape.closePath();
  } else {
    // Hooked crescent rune
    shape.moveTo(-s * 0.4, -s * 0.42);
    shape.lineTo(s * 0.38, -s * 0.42);
    shape.lineTo(s * 0.38, -s * 0.18);
    shape.lineTo(-s * 0.14, -s * 0.18);
    shape.lineTo(-s * 0.14, s * 0.22);
    shape.lineTo(s * 0.35, s * 0.22);
    shape.lineTo(s * 0.35, s * 0.46);
    shape.lineTo(-s * 0.4, s * 0.46);
    shape.closePath();
  }

  const geo = new THREE.ShapeGeometry(shape, 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0.008, 0);
  const mesh = new THREE.Mesh(geo, runeMat);
  mesh.name = `RuneGlyph_${kind}`;
  return mesh;
}

/**
 * Builds a perimeter cluster of arched pinnate fern fronds, broadleaf sprouts, and a moss pillow.
 */
function buildBotanicalCluster(
  mossMat: THREE.Material,
  seed: number,
  withTallFern: boolean,
  options: ProceduralModelOptions,
): THREE.Group {
  const cluster = new THREE.Group();

  // Base moss cushion anchored into mortar (bottom at y=0)
  const pillowGeo = new THREE.SphereGeometry(0.16, 6, 4);
  pillowGeo.scale(1.4, 0.45, 1.1);
  pillowGeo.translate(0, 0.072, 0);
  const pillow = new THREE.Mesh(pillowGeo, mossMat);
  pillow.castShadow = options.castShadow ?? true;
  cluster.add(pillow);

  // Broadleaf sprout blades
  const leafCount = withTallFern ? 3 : 4;
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0);
  leafShape.quadraticCurveTo(0.065, 0.09, 0, 0.22);
  leafShape.quadraticCurveTo(-0.065, 0.09, 0, 0);
  const leafGeo = new THREE.ShapeGeometry(leafShape, 2);

  for (let i = 0; i < leafCount; i += 1) {
    const yaw = ((i / leafCount) - 0.5) * 1.9 + (seededNoise(i, seed, 3) - 0.5) * 0.3;
    const pitch = 0.72 + seededNoise(seed, i, 7) * 0.35;
    const leaf = new THREE.Mesh(leafGeo, mossMat);
    leaf.rotation.set(pitch, yaw, 0);
    leaf.scale.setScalar(0.8 + seededNoise(i, seed, 11) * 0.45);
    leaf.castShadow = options.castShadow ?? true;
    cluster.add(leaf);
  }

  if (withTallFern) {
    // 3 continuous serrated tapered fern frond blades anchored in the moss cushion
    const frondAngles = [-0.52, 0.06, 0.58];
    for (let f = 0; f < frondAngles.length; f += 1) {
      const length = 0.38 + (f === 1 ? 0.08 : 0.0);
      const lobes = 7;
      const frondShape = new THREE.Shape();
      frondShape.moveTo(-0.008, 0);
      for (let l = 0; l < lobes; l += 1) {
        const t0 = l / lobes;
        const tMid = (l + 0.55) / lobes;
        const t1 = (l + 1) / lobes;
        const w = (0.024 + Math.sin(tMid * Math.PI * 0.94) * 0.068) * (1 - tMid * 0.25);
        frondShape.lineTo(-w, tMid * length);
        frondShape.lineTo(-0.012, t1 * length - 0.005);
        if (l === lobes - 1) {
          frondShape.lineTo(0, length + 0.02);
        }
        void t0;
      }
      for (let l = lobes - 1; l >= 0; l -= 1) {
        const tMid = (l + 0.55) / lobes;
        const t0 = l / lobes;
        const w = (0.024 + Math.sin(tMid * Math.PI * 0.94) * 0.068) * (1 - tMid * 0.25);
        frondShape.lineTo(w, tMid * length);
        frondShape.lineTo(0.012, Math.max(0.01, t0 * length));
      }
      frondShape.closePath();

      const frondGeo = new THREE.ShapeGeometry(frondShape, 2);
      // Orient shape along +Z and arch gently upward then droop at tip
      frondGeo.rotateX(-Math.PI * 0.5);
      const posAttr = frondGeo.attributes.position as THREE.BufferAttribute;
      for (let vIdx = 0; vIdx < posAttr.count; vIdx += 1) {
        const z = posAttr.getZ(vIdx);
        const t = THREE.MathUtils.clamp(-z / length, 0, 1);
        const archY = Math.sin(t * Math.PI * 0.88) * 0.095 + t * 0.02;
        posAttr.setY(vIdx, posAttr.getY(vIdx) + archY);
      }
      frondGeo.computeVertexNormals();

      const frondMesh = new THREE.Mesh(frondGeo, mossMat);
      frondMesh.rotation.y = frondAngles[f] + Math.PI;
      frondMesh.position.y = 0.015;
      frondMesh.castShadow = options.castShadow ?? true;
      frondMesh.receiveShadow = options.receiveShadow ?? true;
      cluster.add(frondMesh);
    }
  }

  return cluster;
}

export function createHarvestWellMedallionModel(options: ProceduralModelOptions = {}): THREE.Group {
  const variantKey = options.variant === 'red' ? 'red' : options.variant === 'blue' ? 'blue' : 'neutral';
  const palette = VARIANT_PALETTES[variantKey] ?? VARIANT_PALETTES.neutral;

  const root = new THREE.Group();
  root.name = `HarvestWellMedallion_${variantKey}`;

  const texSize = Math.min(512, options.textureSize ?? 512);
  const stoneTex = createStoneTextures(texSize);
  const stoneMat = new THREE.MeshStandardMaterial({
    name: 'carved_stone',
    map: stoneTex.map,
    roughnessMap: stoneTex.roughnessMap,
    normalMap: stoneTex.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 1.0,
    metalness: 0.0,
    wireframe: options.wireframe ?? false,
  });

  const darkStoneMat = new THREE.MeshStandardMaterial({
    name: 'carved_stone_submerged',
    map: stoneTex.map,
    roughnessMap: stoneTex.roughnessMap,
    color: new THREE.Color('#666b5c'),
    roughness: 0.85,
    metalness: 0.0,
    wireframe: options.wireframe ?? false,
  });

  const waterTex = createWaterTextures(palette, texSize);
  const waterMat = new THREE.MeshStandardMaterial({
    name: 'enchanted_water',
    map: waterTex.map,
    emissiveMap: waterTex.emissiveMap,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.5,
    roughnessMap: waterTex.roughnessMap,
    roughness: 0.68,
    metalness: 0.0,
    wireframe: options.wireframe ?? false,
  });

  const runeMat = createRuneMaterial(palette, options);
  const mossMat = createFoliageMaterial(options);

  const nodes: Record<string, THREE.Object3D> = { root };
  const meshes: Record<string, THREE.Mesh> = {};
  const sockets: Record<string, THREE.Object3D> = {};
  const colliders: Record<string, unknown> = {
    root: { type: 'cylinder', offset: [0, 0.14, 0], scale: [6.2, 0.28, 6.2], isTrigger: true },
  };
  const destructionGroups: Record<string, THREE.Object3D[]> = {};

  const socketTop = new THREE.Object3D();
  socketTop.name = 'center_top';
  socketTop.position.set(0, 0.28, 0);
  root.add(socketTop);
  sockets['root:center_top'] = socketTop;

  // 1. Submerged Base Slab & Dark Mortar Beds
  const slabNode = new THREE.Group();
  slabNode.name = 'submerged_base_slab';
  const slabGeo = new THREE.CylinderGeometry(2.98, 3.05, 0.16, 32);
  slabGeo.translate(0, 0.08, 0);
  const slabMesh = new THREE.Mesh(slabGeo, darkStoneMat);
  slabMesh.name = 'SubmergedBaseSlab';
  slabMesh.castShadow = options.castShadow ?? true;
  slabMesh.receiveShadow = options.receiveShadow ?? true;
  slabNode.add(slabMesh);

  const mortarCollarGeo = buildAnnularSectorGeometry(2.69, 3.04, 0, Math.PI * 2, 0.24, 0.015, 24);
  const mortarCollar = new THREE.Mesh(mortarCollarGeo, darkStoneMat);
  mortarCollar.name = 'OuterMortarCollar';
  mortarCollar.receiveShadow = options.receiveShadow ?? true;
  slabNode.add(mortarCollar);

  root.add(slabNode);
  nodes['submerged_base_slab'] = slabNode;
  meshes['submerged_base_slab'] = slabMesh;

  // 2. Luminous Enchanted Water Surface Network (R = 2.69m, Y = 0.19m)
  const waterNode = new THREE.Group();
  waterNode.name = 'water_surface_network';
  const waterGeo = new THREE.CylinderGeometry(2.69, 2.69, 0.025, 32);
  waterGeo.translate(0, 0.188, 0);
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.name = 'WaterSurfaceNetwork';
  waterMesh.receiveShadow = options.receiveShadow ?? true;
  waterNode.add(waterMesh);
  root.add(waterNode);
  nodes['water_surface_network'] = waterNode;
  meshes['water_surface_network'] = waterMesh;

  // 3. Segmented Outer Coping Ring (24 radial beveled wedge stones, tight mortar seams)
  const copingNode = new THREE.Group();
  copingNode.name = 'outer_coping_ring';
  const blockCount = 24;
  const stepAngle = (Math.PI * 2) / blockCount;
  const gapAngle = 0.0035;
  for (let i = 0; i < blockCount; i += 1) {
    const a0 = i * stepAngle + gapAngle;
    const a1 = (i + 1) * stepAngle - gapAngle;
    const hJitter = 0.272 + ((i * 7) % 3) * 0.004;
    const rOuterJitter = 3.08 + ((i * 5) % 3) * 0.012;
    const blockGeo = buildAnnularSectorGeometry(2.66, rOuterJitter, a0, a1, hJitter, 0.036, 2);
    const blockMesh = new THREE.Mesh(blockGeo, stoneMat);
    blockMesh.name = `OuterCopingBlock_${i}`;
    blockMesh.castShadow = options.castShadow ?? true;
    blockMesh.receiveShadow = options.receiveShadow ?? true;
    copingNode.add(blockMesh);
    if (i === 0) meshes['outer_coping_ring'] = blockMesh;
  }
  root.add(copingNode);
  nodes['outer_coping_ring'] = copingNode;

  // 4. 4 Cardinal Palmette Lunette Medallions at N/E/S/W (0, 90, 180, 270 deg)
  const palmetteNode = new THREE.Group();
  palmetteNode.name = 'cardinal_palmette_medallions';
  const cardinalAngles = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
  for (let i = 0; i < cardinalAngles.length; i += 1) {
    const ang = cardinalAngles[i];
    const lunette = buildPalmetteLunetteGroup(stoneMat, mossMat, options);
    const anchorR = 2.68;
    lunette.position.set(Math.sin(ang) * anchorR, 0, Math.cos(ang) * anchorR);
    lunette.rotation.y = ang;
    palmetteNode.add(lunette);
  }
  root.add(palmetteNode);
  nodes['cardinal_palmette_medallions'] = palmetteNode;

  // 5. 4 Diagonal Water Channel Stone Curbs + Channel Runes (at 45, 135, 225, 315 deg)
  const curbsNode = new THREE.Group();
  curbsNode.name = 'radial_rune_curbs';
  const channelRunesNode = new THREE.Group();
  channelRunesNode.name = 'channel_rune_glyphs';

  const diagonalAngles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
  const channelHalfWidth = 0.145;
  const curbWidth = 0.125;
  const curbLatOffset = channelHalfWidth + curbWidth * 0.5;

  for (let d = 0; d < 4; d += 1) {
    const ang = diagonalAngles[d];
    const channelGroup = new THREE.Group();
    channelGroup.rotation.y = ang;

    // Split each curb rail into 3 stone segments from r=1.02m to r=2.66m
    const segRanges: [number, number][] = [
      [1.02, 1.54],
      [1.56, 2.10],
      [2.12, 2.66],
    ];
    for (const side of [-1, 1]) {
      for (let s = 0; s < segRanges.length; s += 1) {
        const [r0, r1] = segRanges[s];
        const len = r1 - r0;
        const curbGeo = buildChamferedStoneBox(curbWidth, 0.256, len, 0.022);
        const curbMesh = new THREE.Mesh(curbGeo, stoneMat);
        curbMesh.position.set(side * curbLatOffset, 0, (r0 + r1) * 0.5);
        curbMesh.castShadow = options.castShadow ?? true;
        curbMesh.receiveShadow = options.receiveShadow ?? true;
        channelGroup.add(curbMesh);
      }
    }
    curbsNode.add(channelGroup);

    // 4 glowing rune glyphs inside each water channel
    const runeRadii = [1.18, 1.58, 1.98, 2.38];
    for (let rIdx = 0; rIdx < runeRadii.length; rIdx += 1) {
      const rune = buildRuneGlyphMesh(d * 4 + rIdx, runeMat, 0.14);
      const dist = runeRadii[rIdx];
      rune.position.set(Math.sin(ang) * dist, 0.194, Math.cos(ang) * dist);
      rune.rotation.y = ang + (rIdx % 2 === 0 ? 0.1 : -0.1);
      channelRunesNode.add(rune);
    }
  }
  root.add(curbsNode);
  root.add(channelRunesNode);
  nodes['radial_rune_curbs'] = curbsNode;
  nodes['channel_rune_glyphs'] = channelRunesNode;

  // 6. Middle Concentric Cobblestone Quadrants (3 staggered courses of individual stones + inner rune ring)
  const masonryNode = new THREE.Group();
  masonryNode.name = 'middle_masonry_quadrants';
  const innerRunesNode = new THREE.Group();
  innerRunesNode.name = 'inner_rune_stones';

  // Mortar bed under each quadrant (r = 1.24..2.00m main ring + shoulder stone sub-beds)
  const quadHalfSpan = (34.8 * Math.PI) / 180;
  for (let q = 0; q < 4; q += 1) {
    const cAng = cardinalAngles[q];
    const bedGeo = buildAnnularSectorGeometry(1.24, 1.99, cAng - quadHalfSpan, cAng + quadHalfSpan, 0.225, 0.015, 4);
    const bedMesh = new THREE.Mesh(bedGeo, darkStoneMat);
    bedMesh.receiveShadow = options.receiveShadow ?? true;
    masonryNode.add(bedMesh);

    // Course 0 (inner rune ring: r = 1.25..1.58m, 3 blocks per quadrant, H = 0.252m)
    const c0Blocks = 3;
    const c0Span = (quadHalfSpan * 2) / c0Blocks;
    for (let b = 0; b < c0Blocks; b += 1) {
      const a0 = cAng - quadHalfSpan + b * c0Span + 0.01;
      const a1 = cAng - quadHalfSpan + (b + 1) * c0Span - 0.01;
      const stoneGeo = buildAnnularSectorGeometry(1.25, 1.58, a0, a1, 0.252, 0.022, 2);
      const stoneMesh = new THREE.Mesh(stoneGeo, stoneMat);
      stoneMesh.castShadow = options.castShadow ?? true;
      stoneMesh.receiveShadow = options.receiveShadow ?? true;
      masonryNode.add(stoneMesh);

      // Etched glowing rune on top of each inner ring stone
      const midA = (a0 + a1) * 0.5;
      const midR = 1.415;
      const rune = buildRuneGlyphMesh(q * 3 + b + 1, runeMat, 0.13);
      rune.position.set(Math.cos(midA) * midR, 0.246, Math.sin(midA) * midR);
      rune.rotation.y = -midA + Math.PI * 0.5;
      innerRunesNode.add(rune);
    }

    // Course 1 (middle ring: r = 1.60..1.98m, 4 staggered blocks, H = 0.250m)
    const c1Blocks = 4;
    const c1Span = (quadHalfSpan * 2) / c1Blocks;
    for (let b = 0; b < c1Blocks; b += 1) {
      const a0 = cAng - quadHalfSpan + b * c1Span + 0.008;
      const a1 = cAng - quadHalfSpan + (b + 1) * c1Span - 0.008;
      const stoneGeo = buildAnnularSectorGeometry(1.60, 1.98, a0, a1, 0.25 + ((b + q) % 2) * 0.004, 0.022, 2);
      const stoneMesh = new THREE.Mesh(stoneGeo, stoneMat);
      stoneMesh.castShadow = options.castShadow ?? true;
      stoneMesh.receiveShadow = options.receiveShadow ?? true;
      masonryNode.add(stoneMesh);
    }

    // Course 2 (outer masonry ring: r = 2.00..2.36m, flanking the cardinal palmette lunette!)
    // Center of quadrant at cAng is occupied by palmette lunette (r = 2.00..2.68m, +/-0.24 rad),
    // so place 2 outer flanking shoulder stones on each side of the lunette!
    const shoulderOffsets: [number, number][] = [
      [-quadHalfSpan + 0.01, -0.255],
      [0.255, quadHalfSpan - 0.01],
    ];
    for (const [d0, d1] of shoulderOffsets) {
      const shoulderBedGeo = buildAnnularSectorGeometry(1.99, 2.34, cAng + d0, cAng + d1, 0.225, 0.015, 2);
      const shoulderBedMesh = new THREE.Mesh(shoulderBedGeo, darkStoneMat);
      shoulderBedMesh.receiveShadow = options.receiveShadow ?? true;
      masonryNode.add(shoulderBedMesh);

      const stoneGeo = buildAnnularSectorGeometry(2.00, 2.36, cAng + d0, cAng + d1, 0.248, 0.022, 2);
      const stoneMesh = new THREE.Mesh(stoneGeo, stoneMat);
      stoneMesh.castShadow = options.castShadow ?? true;
      stoneMesh.receiveShadow = options.receiveShadow ?? true;
      masonryNode.add(stoneMesh);
    }
  }
  root.add(masonryNode);
  root.add(innerRunesNode);
  nodes['middle_masonry_quadrants'] = masonryNode;
  nodes['inner_rune_stones'] = innerRunesNode;

  // 7. Central Spiral Rosette Disc + Carved Scroll Relief
  const centerNode = new THREE.Group();
  centerNode.name = 'central_rosette_disc';
  const centerPts = [
    new THREE.Vector2(0.0001, 0.0),
    new THREE.Vector2(0.88, 0.0),
    new THREE.Vector2(0.88, 0.24),
    new THREE.Vector2(0.85, 0.27),
    new THREE.Vector2(0.76, 0.27),
    new THREE.Vector2(0.73, 0.252),
    new THREE.Vector2(0.70, 0.268),
    new THREE.Vector2(0.0001, 0.268),
  ];
  const centerGeo = new THREE.LatheGeometry(centerPts, 28);
  const centerMesh = new THREE.Mesh(centerGeo, stoneMat);
  centerMesh.name = 'CentralRosetteDisc';
  centerMesh.castShadow = options.castShadow ?? true;
  centerMesh.receiveShadow = options.receiveShadow ?? true;
  centerNode.add(centerMesh);
  centerNode.add(buildCenterRosetteCarving(stoneMat, darkStoneMat, options));
  root.add(centerNode);
  nodes['central_rosette_disc'] = centerNode;
  meshes['central_rosette_disc'] = centerMesh;

  // 8. Perimeter Botanical Fern & Moss Clusters (low, matching reference seam clusters)
  const foliageNode = new THREE.Group();
  foliageNode.name = 'fern_and_moss_clusters';
  const foliageSpecs: { ang: number; r: number; y: number; fern: boolean; scale: number }[] = [
    { ang: 0.36, r: 3.05, y: 0.04, fern: true, scale: 1.08 },   // front-right prominent fern
    { ang: -0.44, r: 3.04, y: 0.04, fern: false, scale: 0.92 }, // front-left broadleaf tuft
    { ang: 0.92, r: 3.04, y: 0.05, fern: false, scale: 0.88 },
    { ang: -1.18, r: 3.05, y: 0.04, fern: true, scale: 1.0 },   // left rim fern
    { ang: -1.62, r: 2.66, y: 0.195, fern: false, scale: 0.72 }, // inner waterline seam moss
    { ang: 2.15, r: 3.04, y: 0.05, fern: false, scale: 0.92 },
    { ang: 2.88, r: 3.04, y: 0.05, fern: true, scale: 0.95 },   // back-top fern
    { ang: -2.42, r: 3.03, y: 0.05, fern: false, scale: 0.85 },
    { ang: 1.48, r: 2.66, y: 0.195, fern: false, scale: 0.72 }, // inner waterline seam moss
    { ang: -0.42, r: 2.66, y: 0.195, fern: false, scale: 0.68 }, // inner waterline seam moss
  ];
  for (let i = 0; i < foliageSpecs.length; i += 1) {
    const spec = foliageSpecs[i];
    const cluster = buildBotanicalCluster(mossMat, i + 5, spec.fern, options);
    cluster.position.set(Math.sin(spec.ang) * spec.r, spec.y, Math.cos(spec.ang) * spec.r);
    cluster.rotation.y = spec.ang;
    cluster.scale.setScalar(spec.scale);
    foliageNode.add(cluster);
  }
  root.add(foliageNode);
  nodes['fern_and_moss_clusters'] = foliageNode;

  // Merge all static meshes by material so each GLB exports cleanly as 5 meshes (5 draw calls)
  mergeStaticMeshesByMaterial(root, nodes, meshes, options);

  root.userData.sculptRuntime = {
    nodes,
    meshes,
    sockets,
    colliders,
    destructionGroups,
  } satisfies ProceduralModelRuntime;

  return root;
}

/**
 * Bakes local/group transforms and merges all child meshes per material into 1 draw call each.
 */
function mergeStaticMeshesByMaterial(
  root: THREE.Group,
  nodes: Record<string, THREE.Object3D>,
  meshes: Record<string, THREE.Mesh>,
  options: ProceduralModelOptions,
): void {
  root.updateMatrixWorld(true);

  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const oldMeshes: THREE.Mesh[] = [];

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    oldMeshes.push(obj);
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const raw = obj.geometry;
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    g.applyMatrix4(obj.matrixWorld);

    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }

    // Keep strictly matching (position, normal, uv) attributes so mergeGeometries never mismatches
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }

    const list = buckets.get(mat) ?? [];
    list.push(g);
    buckets.set(mat, list);
  });

  // Dispose unmerged geometries and remove hierarchy groups (keep root sockets only)
  for (const m of oldMeshes) {
    m.geometry.dispose();
  }
  for (const child of [...root.children]) {
    if (child.name !== 'center_top') {
      root.remove(child);
    }
  }

  for (const [mat, geos] of buckets.entries()) {
    const mergedGeo = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!mergedGeo) continue;

    const matName = mat.name || 'material';
    const mesh = new THREE.Mesh(mergedGeo, mat);
    mesh.name = `${matName}_merged`;
    const isUnshadedFlat = matName === 'enchanted_water' || matName === 'glowing_runes';
    mesh.castShadow = !isUnshadedFlat && (options.castShadow ?? true);
    mesh.receiveShadow = matName !== 'glowing_runes' && (options.receiveShadow ?? true);
    root.add(mesh);
    nodes[mesh.name] = mesh;
    meshes[mesh.name] = mesh;
  }
}

export function createHarvestWellMedallionLookDevLights(
  mode: 'neutral' | 'grazing' | 'reference' = 'neutral',
): THREE.Group {
  const lights = new THREE.Group();
  lights.name = 'Harvest Well Medallion look-dev lights';
  const hemi = new THREE.HemisphereLight(
    mode === 'reference' ? 0xfff5e8 : 0xf2f4ff,
    0x3a4332,
    mode === 'grazing' ? 0.3 : mode === 'reference' ? 0.88 : 0.9,
  );
  lights.add(hemi);

  const key = new THREE.DirectionalLight(
    mode === 'reference' ? 0xfff7ec : 0xfff4e8,
    mode === 'grazing' ? 4.2 : mode === 'reference' ? 2.2 : 2.15,
  );
  if (mode === 'grazing') key.position.set(7.5, 1.1, 4.0);
  else if (mode === 'reference') key.position.set(3.2, 6.5, 4.6);
  else key.position.set(-4.0, 6.0, 5.5);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.00025;
  key.shadow.normalBias = 0.018;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 30;
  key.shadow.camera.left = -4.0;
  key.shadow.camera.right = 4.0;
  key.shadow.camera.top = 4.0;
  key.shadow.camera.bottom = -4.0;
  key.shadow.camera.updateProjectionMatrix();
  lights.add(key);

  const fill = new THREE.DirectionalLight(0xa8d4ff, mode === 'grazing' ? 0.14 : 0.5);
  fill.position.set(-4.5, 3.8, 3.5);
  lights.add(fill);

  const rim = new THREE.DirectionalLight(0xbee9ff, mode === 'grazing' ? 0.28 : 0.72);
  rim.position.set(0.5, 4.5, -6.0);
  lights.add(rim);

  return lights;
}

export function createHarvestWellMedallionEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return texture;
}

export function configureHarvestWellMedallionRenderer(renderer: THREE.WebGLRenderer): void {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
}
