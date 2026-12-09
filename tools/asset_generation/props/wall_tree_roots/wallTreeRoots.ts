import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type WallTreeRootsOptions = {
  variant?: string;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  textureSize?: number;
  textureAnisotropy?: number;
};

interface RootWallPalette {
  barkDark: string;
  barkMid: string;
  barkLight: string;
  barkInner: string;
  rockDark: string;
  rockMid: string;
  rockLight: string;
  fungiCap: string;
  fungiRim: string;
  mossDeep: string;
  mossMid: string;
  mossTip: string;
}

const PALETTES: Record<string, RootWallPalette> = {
  neutral: {
    barkDark: '#2f2319',
    barkMid: '#6b5542',
    barkLight: '#9c8268',
    barkInner: '#473628',
    rockDark: '#47433d',
    rockMid: '#6e685e',
    rockLight: '#968d7f',
    fungiCap: '#7d664f',
    fungiRim: '#cbb092',
    mossDeep: '#2b4514',
    mossMid: '#597d21',
    mossTip: '#99ba38',
  },
  blue: {
    barkDark: '#1f2833',
    barkMid: '#4f5f70',
    barkLight: '#7c90a6',
    barkInner: '#313d4a',
    rockDark: '#36414f',
    rockMid: '#536275',
    rockLight: '#7d90a6',
    fungiCap: '#586b80',
    fungiRim: '#9fb4cc',
    mossDeep: '#184038',
    mossMid: '#2b6b5c',
    mossTip: '#56a389',
  },
  red: {
    barkDark: '#361f1b',
    barkMid: '#784c40',
    barkLight: '#ab745e',
    barkInner: '#4f2f28',
    rockDark: '#4d3b36',
    rockMid: '#755b52',
    rockLight: '#9e7c6f',
    fungiCap: '#8c5c46',
    fungiRim: '#d4a381',
    mossDeep: '#453f14',
    mossMid: '#756f20',
    mossTip: '#ba9f34',
  },
};

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hash3(x: number, y: number, z: number, seed: number): number {
  let v = Math.imul(Math.round(x * 100) + seed * 17, 374761393)
    ^ Math.imul(Math.round(y * 100) + seed * 31, 668265263)
    ^ Math.imul(Math.round(z * 100) + seed * 47, 2147483647);
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967295;
}

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');
  return [canvas, ctx];
}

function buildBarkTextures(
  palette: RootWallPalette,
  size: number,
  anisotropy: number,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const [albedoCanvas, aCtx] = createCanvas(size);
  const [bumpCanvas, bCtx] = createCanvas(size);
  const [roughCanvas, rCtx] = createCanvas(size);
  const rng = seededRandom(5107);

  aCtx.fillStyle = palette.barkMid;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#848484';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#dcdcdc';
  rCtx.fillRect(0, 0, size, size);

  // Rich wavy vertical bark ridges & deep fissures
  const strips = 44;
  for (let i = 0; i < strips; i++) {
    const x0 = (i / strips) * size + (rng() - 0.5) * (size / strips) * 0.45;
    const w = (size / strips) * (0.4 + rng() * 0.7);
    const isCrevice = i % 2 === 0;
    aCtx.fillStyle = isCrevice ? palette.barkDark : palette.barkLight;
    aCtx.globalAlpha = isCrevice ? 0.5 + rng() * 0.35 : 0.32 + rng() * 0.32;

    aCtx.beginPath();
    aCtx.moveTo(x0, 0);
    const pts: Array<[number, number]> = [];
    for (let s = 0; s <= 10; s++) {
      const py = (s / 10) * size;
      const px = x0 + Math.sin(s * 0.9 + i) * size * 0.015 + (rng() - 0.5) * size * 0.012;
      pts.push([px, py]);
      aCtx.lineTo(px, py);
    }
    for (let s = 10; s >= 0; s--) {
      aCtx.lineTo(pts[s][0] + w, pts[s][1]);
    }
    aCtx.closePath();
    aCtx.fill();

    bCtx.fillStyle = isCrevice ? '#262626' : '#dfdfdf';
    bCtx.globalAlpha = 0.68;
    bCtx.fillRect(x0, 0, w * 0.8, size);

    rCtx.fillStyle = isCrevice ? '#f2f2f2' : '#c0c0c0';
    rCtx.globalAlpha = 0.55;
    rCtx.fillRect(x0, 0, w, size);
  }
  aCtx.globalAlpha = 1;
  bCtx.globalAlpha = 1;
  rCtx.globalAlpha = 1;

  // Fine horizontal bark cracks & knots
  for (let i = 0; i < 65; i++) {
    const kx = rng() * size;
    const ky = rng() * size;
    const kw = size * (0.01 + rng() * 0.03);
    const kh = size * (0.004 + rng() * 0.012);
    aCtx.fillStyle = palette.barkDark;
    aCtx.globalAlpha = 0.35 + rng() * 0.3;
    aCtx.fillRect(kx, ky, kw, kh);
  }
  aCtx.globalAlpha = 1;

  // Painterly moss streaks along lower crevices
  for (let i = 0; i < 55; i++) {
    const mx = rng() * size;
    const my = size * (0.45 + rng() * 0.55);
    const rx = size * (0.01 + rng() * 0.025);
    const ry = size * (0.03 + rng() * 0.07);
    aCtx.fillStyle = rng() > 0.45 ? palette.mossMid : palette.mossDeep;
    aCtx.globalAlpha = 0.45 + rng() * 0.35;
    aCtx.beginPath();
    aCtx.ellipse(mx, my, rx, ry, (rng() - 0.5) * 0.35, 0, Math.PI * 2);
    aCtx.fill();
  }
  aCtx.globalAlpha = 1;

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = anisotropy;

  return { map, bumpMap, roughnessMap };
}

function buildRockTextures(
  palette: RootWallPalette,
  size: number,
  anisotropy: number,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [albedoCanvas, aCtx] = createCanvas(size);
  const [bumpCanvas, bCtx] = createCanvas(size);
  const rng = seededRandom(6121);

  aCtx.fillStyle = palette.rockMid;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#909090';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 160; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = size * (0.03 + rng() * 0.09);
    aCtx.fillStyle = rng() > 0.45 ? palette.rockLight : palette.rockDark;
    aCtx.globalAlpha = 0.16 + rng() * 0.18;
    aCtx.beginPath();
    aCtx.ellipse(x, y, r, r * 0.65, rng() * Math.PI, 0, Math.PI * 2);
    aCtx.fill();

    const bv = rng() > 0.5 ? 210 : 120;
    bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.22)`;
    bCtx.beginPath();
    bCtx.ellipse(x, y, r, r * 0.65, rng() * Math.PI, 0, Math.PI * 2);
    bCtx.fill();
  }
  aCtx.globalAlpha = 1;

  // Moss patches on top surfaces
  for (let i = 0; i < 40; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = size * (0.015 + rng() * 0.035);
    aCtx.fillStyle = rng() > 0.5 ? palette.mossMid : palette.mossDeep;
    aCtx.globalAlpha = 0.45 + rng() * 0.35;
    aCtx.beginPath();
    aCtx.arc(x, y, r, 0, Math.PI * 2);
    aCtx.fill();
  }
  aCtx.globalAlpha = 1;

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = anisotropy;

  return { map, bumpMap };
}

function buildFungiTexture(palette: RootWallPalette, size: number, anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(size);
  const rng = seededRandom(8311);

  ctx.fillStyle = palette.fungiCap;
  ctx.fillRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;
  for (let r = size * 0.48; r > size * 0.04; r -= size * 0.055) {
    ctx.strokeStyle = palette.fungiRim;
    ctx.globalAlpha = 0.25 + rng() * 0.35;
    ctx.lineWidth = Math.max(2, size * 0.02);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function buildMossTexture(palette: RootWallPalette, size: number, anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(size);
  const rng = seededRandom(9949);

  ctx.fillStyle = palette.mossDeep;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 420; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = size * (0.012 + rng() * 0.038);
    const pick = rng();
    ctx.fillStyle = pick > 0.7 ? palette.mossTip : pick > 0.25 ? palette.mossMid : palette.mossDeep;
    ctx.globalAlpha = 0.65 + rng() * 0.35;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

/**
 * Builds a high-detail thick-walled, fluted, jaggedly broken hollow oak trunk
 * with an open front-top cleft matching the reference silhouette.
 */
function createHollowBrokenTrunkGeometry(): THREE.BufferGeometry {
  const radialSegs = 28;
  const heightSegs = 12;
  const baseH = 4.65;

  // Profile of outer wall -> rim -> inner hollow wall
  // LatheGeometry revolves around Y
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= heightSegs; i++) {
    const t = i / heightSegs;
    const r = 1.32 - 0.52 * Math.pow(t, 0.72) + Math.sin(t * Math.PI) * 0.06;
    profile.push(new THREE.Vector2(r, t * baseH));
  }
  // Rim thickness
  profile.push(new THREE.Vector2(0.62, baseH - 0.06));
  // Inner hollow wall descending ~1.55m
  for (let i = 1; i <= 5; i++) {
    const t = i / 5;
    const r = 0.62 - t * 0.35;
    const y = baseH - 0.06 - t * 1.45;
    profile.push(new THREE.Vector2(r, y));
  }
  profile.push(new THREE.Vector2(0, baseH - 1.55));

  const geo = new THREE.LatheGeometry(profile, radialSegs);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 0.01) continue;

    const angle = Math.atan2(z, x);
    const t = Math.max(0, Math.min(1, y / baseH));

    // Deep organic buttress fluting + subtle spiral bark twist
    const twist = angle + t * 0.25;
    const flute =
      1.0 +
      Math.sin(twist * 5) * 0.14 * (1 - t * 0.35) +
      Math.cos(twist * 9 - 0.5) * 0.07 +
      Math.sin(twist * 13) * 0.03;

    const nx = x * flute * 1.12;
    const nz = z * flute * 0.92;

    // Jagged splintered top rim + front-center U-cleft hollow
    let ny = y;
    if (t > 0.74) {
      const blend = (t - 0.74) / 0.26;
      const jagged =
        Math.sin(angle * 3 + 0.8) * 0.42 +
        Math.cos(angle * 5 - 0.3) * 0.28 +
        Math.sin(angle * 11) * 0.12;
      // Front (+Z) cleft dip matching reference
      const frontAngleDist = Math.abs(Math.atan2(Math.sin(angle - Math.PI * 0.5), Math.cos(angle - Math.PI * 0.5)));
      const cleft = frontAngleDist < 0.65 ? -0.65 * (1 - frontAngleDist / 0.65) : 0;
      ny = Math.min(5.0, Math.max(2.9, y + (jagged + cleft) * blend));
    }

    pos.setXYZ(i, nx, ny, nz);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a high-detail gnarled, fluted, tapered root along a CatmullRomCurve3
 * with longitudinal bark UVs.
 */
function createGnarledRoot(
  points: THREE.Vector3[],
  startRadius: number,
  endRadius: number,
  seed: number,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const tubularSegs = 12;
  const radialSegs = 8;
  const geo = new THREE.TubeGeometry(curve, tubularSegs, 1.0, radialSegs, false);

  const pos = geo.attributes.position;
  const ringVerts = radialSegs + 1;
  for (let s = 0; s <= tubularSegs; s++) {
    const t = s / tubularSegs;
    const center = curve.getPointAt(t);
    const baseR = startRadius + (endRadius - startRadius) * Math.pow(t, 0.82);

    for (let r = 0; r < ringVerts; r++) {
      const idx = s * ringVerts + r;
      const vx = pos.getX(idx) - center.x;
      const vy = pos.getY(idx) - center.y;
      const vz = pos.getZ(idx) - center.z;
      const theta = (r / radialSegs) * Math.PI * 2;
      // Muscular longitudinal root fluting
      const flute = 1.0 + Math.sin(theta * 3 + t * 4.5 + seed) * 0.18;
      const rad = baseR * flute;
      pos.setXYZ(idx, center.x + vx * rad, Math.max(0, center.y + vy * rad), center.z + vz * rad);
    }
  }

  // Orient bark ridges along root length
  const uv = geo.attributes.uv;
  if (uv) {
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      uv.setXY(i, v * 0.9, u * 1.6);
    }
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a stylized fern frond cluster (arched low-poly blade fan) for base crevices.
 */
function createFernCluster(x: number, y: number, z: number, scale: number, yaw: number): THREE.BufferGeometry[] {
  const blades: THREE.BufferGeometry[] = [];
  const count = 4;
  for (let i = 0; i < count; i++) {
    const angle = yaw + (i / count) * Math.PI * 2 + 0.3;
    const blade = new THREE.ConeGeometry(0.11 * scale, 0.55 * scale, 3, 2);
    blade.translate(0, 0.27 * scale, 0);
    // Curve blade outward
    const pos = blade.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const py = pos.getY(v);
      const t = py / (0.55 * scale);
      pos.setZ(v, pos.getZ(v) + t * t * 0.24 * scale);
      pos.setZ(v, pos.getZ(v) * 0.35);
    }
    blade.rotateX(0.45);
    blade.rotateY(angle);
    blade.translate(x, y, z);
    blade.computeVertexNormals();
    blades.push(blade);
  }
  return blades;
}

function finalizeMerged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map((g) => {
    const nonIndexed = g.index ? g.toNonIndexed() : g.clone();
    if (!nonIndexed.attributes.uv) {
      const count = nonIndexed.attributes.position.count;
      nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    return nonIndexed;
  });
  const merged = mergeGeometries(normalized, false);
  if (!merged) throw new Error('Failed to merge geometries');
  merged.computeVertexNormals();
  return merged;
}

export function createWallTreeRootsModel(options: WallTreeRootsOptions = {}): THREE.Group {
  const variant = options.variant && PALETTES[options.variant] ? options.variant : 'neutral';
  const palette = PALETTES[variant];
  const texSize = options.textureSize ?? 512;
  const anisotropy = options.textureAnisotropy ?? 4;
  const castShadow = options.castShadow ?? true;
  const receiveShadow = options.receiveShadow ?? true;
  const wireframe = options.wireframe ?? false;

  const root = new THREE.Group();
  root.name = `WallTreeRoots_${variant}`;

  // 1. Hollow Fluted Oak Trunk + 14 Interlocking Gnarled Roots
  const barkParts: THREE.BufferGeometry[] = [];
  barkParts.push(createHollowBrokenTrunkGeometry());

  const rootCurves: Array<{ pts: Array<[number, number, number]>; r0: number; r1: number; seed: number }> = [
    // Primary sprawling left roots (-X)
    { pts: [[-0.2, 2.35, 0.1], [-0.95, 1.55, 0.45], [-1.55, 0.85, 0.25], [-1.92, 0.28, 0.58], [-2.08, 0.08, 0.72]], r0: 0.44, r1: 0.11, seed: 1 },
    { pts: [[-0.2, 2.1, -0.15], [-0.95, 1.35, -0.52], [-1.58, 0.72, -0.35], [-1.92, 0.24, -0.68], [-2.05, 0.08, -0.85]], r0: 0.4, r1: 0.1, seed: 2 },
    { pts: [[-0.35, 1.45, 0.25], [-1.1, 1.05, 0.78], [-1.58, 0.52, 0.92], [-1.72, 0.1, 1.05]], r0: 0.26, r1: 0.09, seed: 3 },
    // Primary sprawling right roots (+X)
    { pts: [[0.2, 2.4, 0.12], [0.98, 1.6, 0.42], [1.58, 0.88, 0.2], [1.94, 0.28, 0.62], [2.08, 0.08, 0.78]], r0: 0.45, r1: 0.11, seed: 4 },
    { pts: [[0.2, 2.05, -0.15], [0.98, 1.32, -0.5], [1.6, 0.7, -0.35], [1.92, 0.22, -0.65], [2.05, 0.08, -0.82]], r0: 0.4, r1: 0.1, seed: 5 },
    { pts: [[0.35, 1.42, 0.22], [1.12, 1.02, 0.76], [1.6, 0.5, 0.88], [1.74, 0.1, 1.02]], r0: 0.26, r1: 0.09, seed: 6 },
    // Front interlocking buttress roots (+Z)
    { pts: [[-0.22, 2.25, 0.3], [-0.52, 1.45, 0.92], [-0.88, 0.75, 1.25], [-0.52, 0.25, 1.42], [-0.32, 0.08, 1.52]], r0: 0.4, r1: 0.1, seed: 7 },
    { pts: [[0.22, 2.2, 0.3], [0.55, 1.42, 0.9], [0.88, 0.72, 1.22], [0.52, 0.24, 1.4], [0.35, 0.08, 1.5]], r0: 0.4, r1: 0.1, seed: 8 },
    { pts: [[0.0, 1.85, 0.45], [-0.15, 1.1, 1.05], [0.28, 0.55, 1.32], [0.78, 0.14, 1.35]], r0: 0.28, r1: 0.09, seed: 9 },
    // Back interlocking buttress roots (-Z)
    { pts: [[-0.22, 2.15, -0.3], [-0.55, 1.38, -0.9], [-0.85, 0.7, -1.25], [-0.48, 0.22, -1.4], [-0.28, 0.08, -1.5]], r0: 0.38, r1: 0.1, seed: 10 },
    { pts: [[0.22, 2.18, -0.3], [0.55, 1.4, -0.88], [0.85, 0.72, -1.22], [0.48, 0.22, -1.38], [0.32, 0.08, -1.48]], r0: 0.38, r1: 0.1, seed: 11 },
    { pts: [[0.0, 1.8, -0.45], [0.18, 1.08, -1.02], [-0.25, 0.52, -1.3], [-0.75, 0.12, -1.32]], r0: 0.26, r1: 0.09, seed: 12 },
    // Secondary weaving root tendrils
    { pts: [[-0.95, 1.15, 0.45], [-1.35, 0.75, 0.1], [-1.72, 0.32, -0.12], [-1.9, 0.08, 0.05]], r0: 0.22, r1: 0.08, seed: 13 },
    { pts: [[0.98, 1.18, 0.42], [1.38, 0.76, 0.08], [1.72, 0.3, -0.15], [1.92, 0.08, 0.02]], r0: 0.22, r1: 0.08, seed: 14 },
  ];

  for (const rc of rootCurves) {
    barkParts.push(
      createGnarledRoot(
        rc.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
        rc.r0,
        rc.r1,
        rc.seed,
      ),
    );
  }

  const barkTex = buildBarkTextures(palette, texSize, anisotropy);
  const barkMat = new THREE.MeshStandardMaterial({
    name: 'bark_trunk',
    map: barkTex.map,
    bumpMap: barkTex.bumpMap,
    bumpScale: 0.09,
    roughnessMap: barkTex.roughnessMap,
    roughness: 0.9,
    metalness: 0.03,
    wireframe,
  });

  const barkMesh = new THREE.Mesh(finalizeMerged(barkParts), barkMat);
  barkMesh.name = 'bark_trunk_merged';
  barkMesh.castShadow = castShadow;
  barkMesh.receiveShadow = receiveShadow;
  root.add(barkMesh);

  // 2. Base Fieldstone Boulders nestled under arching roots
  const rockParts: THREE.BufferGeometry[] = [];
  const rockConfigs: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; seed: number }> = [
    { x: -1.35, y: 0.3, z: 0.55, sx: 0.48, sy: 0.36, sz: 0.4, seed: 11 },
    { x: -0.65, y: 0.28, z: 0.95, sx: 0.44, sy: 0.34, sz: 0.38, seed: 22 },
    { x: 0.65, y: 0.3, z: 0.92, sx: 0.46, sy: 0.35, sz: 0.38, seed: 33 },
    { x: 1.38, y: 0.32, z: 0.52, sx: 0.5, sy: 0.38, sz: 0.42, seed: 44 },
    { x: -1.25, y: 0.28, z: -0.62, sx: 0.46, sy: 0.34, sz: 0.4, seed: 55 },
    { x: 0.0, y: 0.32, z: -0.98, sx: 0.52, sy: 0.36, sz: 0.42, seed: 66 },
    { x: 1.25, y: 0.28, z: -0.6, sx: 0.46, sy: 0.34, sz: 0.4, seed: 77 },
  ];

  for (const rc of rockConfigs) {
    const boulder = new THREE.IcosahedronGeometry(1, 1);
    const pos = boulder.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const n = 0.82 + hash3(px, py, pz, rc.seed) * 0.34;
      pos.setXYZ(i, px * rc.sx * n, Math.max(-0.28, py * rc.sy * n), pz * rc.sz * n);
    }
    boulder.translate(rc.x, rc.y, rc.z);
    boulder.computeVertexNormals();
    rockParts.push(boulder);
  }

  const rockTex = buildRockTextures(palette, texSize, anisotropy);
  const rockMat = new THREE.MeshStandardMaterial({
    name: 'base_rocks',
    map: rockTex.map,
    bumpMap: rockTex.bumpMap,
    bumpScale: 0.06,
    roughness: 0.88,
    metalness: 0.04,
    wireframe,
  });

  const rockMesh = new THREE.Mesh(finalizeMerged(rockParts), rockMat);
  rockMesh.name = 'base_rocks_merged';
  rockMesh.castShadow = castShadow;
  rockMesh.receiveShadow = receiveShadow;
  root.add(rockMesh);

  // 3. Tiered Shelf Fungi Clusters
  const fungiParts: THREE.BufferGeometry[] = [];
  const fungiConfigs: Array<{ x: number; y: number; z: number; rx: number; rz: number; tilt: number }> = [
    // Left trunk cluster
    { x: -0.96, y: 2.52, z: 0.45, rx: 0.44, rz: 0.34, tilt: 0.1 },
    { x: -1.04, y: 2.68, z: 0.32, rx: 0.3, rz: 0.24, tilt: 0.06 },
    { x: -0.98, y: 2.86, z: 0.22, rx: 0.22, rz: 0.18, tilt: -0.05 },
    { x: -0.92, y: 3.35, z: 0.28, rx: 0.28, rz: 0.22, tilt: 0.08 },
    // Right trunk cluster
    { x: 0.98, y: 2.92, z: 0.38, rx: 0.48, rz: 0.36, tilt: -0.08 },
    { x: 1.06, y: 3.1, z: 0.24, rx: 0.32, rz: 0.25, tilt: -0.04 },
    { x: 0.96, y: 3.28, z: 0.15, rx: 0.22, rz: 0.18, tilt: 0.06 },
    // Lower root cluster
    { x: 1.48, y: 1.05, z: 0.52, rx: 0.36, rz: 0.28, tilt: 0.05 },
    { x: 1.54, y: 1.18, z: 0.44, rx: 0.24, rz: 0.2, tilt: -0.04 },
    // Back trunk cluster
    { x: -0.82, y: 2.68, z: -0.55, rx: 0.4, rz: 0.32, tilt: 0.1 },
    { x: -0.88, y: 2.84, z: -0.45, rx: 0.26, rz: 0.2, tilt: 0.04 },
  ];

  for (const f of fungiConfigs) {
    const disc = new THREE.CylinderGeometry(1, 0.42, 0.13, 12, 1);
    const pos = disc.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const theta = Math.atan2(pz, px);
      const wave = Math.sin(theta * 5) * 0.025;
      pos.setXYZ(i, px * f.rx, py + wave, pz * f.rz);
    }
    disc.rotateZ(f.tilt);
    disc.translate(f.x, f.y, f.z);
    disc.computeVertexNormals();
    fungiParts.push(disc);
  }

  const fungiMat = new THREE.MeshStandardMaterial({
    name: 'shelf_fungi',
    map: buildFungiTexture(palette, texSize, anisotropy),
    roughness: 0.82,
    metalness: 0.02,
    wireframe,
  });

  const fungiMesh = new THREE.Mesh(finalizeMerged(fungiParts), fungiMat);
  fungiMesh.name = 'shelf_fungi_merged';
  fungiMesh.castShadow = castShadow;
  fungiMesh.receiveShadow = receiveShadow;
  root.add(fungiMesh);

  // 4. Sculpted Moss Cushions & Stylized Fern Fronds
  const mossParts: THREE.BufferGeometry[] = [];
  const mossConfigs: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; seed: number }> = [
    { x: -1.15, y: 0.34, z: 0.72, sx: 0.56, sy: 0.24, sz: 0.42, seed: 101 },
    { x: 0.0, y: 0.42, z: 0.98, sx: 0.54, sy: 0.28, sz: 0.4, seed: 102 },
    { x: 1.12, y: 0.35, z: 0.76, sx: 0.58, sy: 0.25, sz: 0.42, seed: 103 },
    { x: -1.52, y: 0.3, z: -0.05, sx: 0.48, sy: 0.22, sz: 0.46, seed: 104 },
    { x: 1.52, y: 0.3, z: -0.05, sx: 0.48, sy: 0.22, sz: 0.46, seed: 105 },
    { x: -0.82, y: 0.32, z: -0.92, sx: 0.52, sy: 0.24, sz: 0.4, seed: 106 },
    { x: 0.82, y: 0.32, z: -0.92, sx: 0.52, sy: 0.24, sz: 0.4, seed: 107 },
    // Upper trunk/root moss pads
    { x: -0.78, y: 1.88, z: 0.58, sx: 0.34, sy: 0.16, sz: 0.28, seed: 108 },
    { x: 0.74, y: 2.08, z: 0.55, sx: 0.36, sy: 0.18, sz: 0.28, seed: 109 },
    { x: 0.45, y: 3.15, z: 0.72, sx: 0.3, sy: 0.22, sz: 0.22, seed: 110 },
  ];

  for (const m of mossConfigs) {
    const mound = new THREE.IcosahedronGeometry(1, 1);
    const pos = mound.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const n = 0.82 + hash3(px, py, pz, m.seed) * 0.36;
      pos.setXYZ(i, px * m.sx * n, py * m.sy * n, pz * m.sz * n);
    }
    mound.translate(m.x, m.y, m.z);
    mound.computeVertexNormals();
    mossParts.push(mound);
  }

  // Stylized fern clusters tucked into root hollows & base edges
  const fernSpots: Array<[number, number, number, number, number]> = [
    [0.05, 0.65, 1.02, 1.15, 0.2],
    [0.62, 0.12, 1.38, 1.05, 0.8],
    [-1.25, 0.12, 0.95, 0.95, -0.5],
    [1.42, 1.15, 0.32, 0.85, 1.2],
    [-0.55, 0.12, -1.35, 0.95, 2.5],
  ];
  for (const [fx, fy, fz, fs, fyaw] of fernSpots) {
    mossParts.push(...createFernCluster(fx, fy, fz, fs, fyaw));
  }

  const mossMat = new THREE.MeshStandardMaterial({
    name: 'moss_foliage',
    map: buildMossTexture(palette, texSize, anisotropy),
    roughness: 0.92,
    metalness: 0.0,
    wireframe,
  });

  const mossMesh = new THREE.Mesh(finalizeMerged(mossParts), mossMat);
  mossMesh.name = 'moss_foliage_merged';
  mossMesh.castShadow = castShadow;
  mossMesh.receiveShadow = receiveShadow;
  root.add(mossMesh);

  // Ground to minY = 0
  const box = new THREE.Box3().setFromObject(root);
  if (Math.abs(box.min.y) > 0.001) {
    root.position.y -= box.min.y;
  }

  return root;
}

export function createWallTreeRootsLookDevLights(mode: 'neutral' | 'grazing' | 'reference' = 'neutral'): THREE.Group {
  const group = new THREE.Group();
  const hemi = new THREE.HemisphereLight('#eef4ff', '#5c5246', mode === 'grazing' ? 0.55 : 0.9);
  group.add(hemi);

  const key = new THREE.DirectionalLight('#fff5e4', mode === 'grazing' ? 2.1 : 1.75);
  key.position.set(mode === 'grazing' ? 7.5 : 5.5, mode === 'grazing' ? 4.2 : 8.5, 6.5);
  key.castShadow = true;
  group.add(key);

  const rim = new THREE.DirectionalLight('#b7d2ff', 0.65);
  rim.position.set(-5.5, 4.5, -5.0);
  group.add(rim);

  return group;
}

export function createWallTreeRootsEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return env;
}

export function configureWallTreeRootsRenderer(renderer: THREE.WebGLRenderer): void {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
}
