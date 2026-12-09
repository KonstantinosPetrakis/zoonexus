import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type WallBriarHedgeOptions = {
  variant?: string;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  textureSize?: number;
  textureAnisotropy?: number;
};

interface BriarPalette {
  coreDeep: string;
  coreMid: string;
  coreTwig: string;
  barkDark: string;
  barkMid: string;
  barkLight: string;
  leafDeep: string;
  leafMid: string;
  leafLight: string;
  berryRed: string;
  berryRedHi: string;
  berryPurple: string;
  berryPurpleHi: string;
  blossomBase: string;
  blossomEdge: string;
  blossomCenter: string;
}

const PALETTES: Record<string, BriarPalette> = {
  neutral: {
    coreDeep: '#0d140a',
    coreMid: '#182411',
    coreTwig: '#241810',
    barkDark: '#1c120b',
    barkMid: '#3d281b',
    barkLight: '#61432d',
    leafDeep: '#1b2e12',
    leafMid: '#344d1d',
    leafLight: '#597329',
    berryRed: '#a81c22',
    berryRedHi: '#e04843',
    berryPurple: '#301a47',
    berryPurpleHi: '#613c87',
    blossomBase: '#f7e1e8',
    blossomEdge: '#e8aec2',
    blossomCenter: '#e6a82e',
  },
  flowering: {
    coreDeep: '#0f170b',
    coreMid: '#1c2913',
    coreTwig: '#261a11',
    barkDark: '#1f140d',
    barkMid: '#422c1e',
    barkLight: '#694832',
    leafDeep: '#1f3314',
    leafMid: '#3b5721',
    leafLight: '#63802f',
    berryRed: '#b32026',
    berryRedHi: '#e6504b',
    berryPurple: '#382052',
    berryPurpleHi: '#6c4596',
    blossomBase: '#fff0f4',
    blossomEdge: '#f0b3c7',
    blossomCenter: '#f0b835',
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
  let v =
    Math.imul(Math.round(x * 100) + seed * 17, 374761393) ^
    Math.imul(Math.round(y * 100) + seed * 31, 668265263) ^
    Math.imul(Math.round(z * 100) + seed * 47, 2147483647);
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

function makeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  isColor: boolean,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildCoreTextures(
  palette: BriarPalette,
  size: number,
  anisotropy: number,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const [albedo, aCtx] = createCanvas(size);
  const [bump, bCtx] = createCanvas(size);
  const [rough, rCtx] = createCanvas(size);
  const rng = seededRandom(7301);

  aCtx.fillStyle = palette.coreDeep;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#404040';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#efefef';
  rCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 140; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = size * (0.03 + rng() * 0.055);
    aCtx.fillStyle = rng() > 0.45 ? palette.coreMid : palette.leafDeep;
    aCtx.globalAlpha = 0.55 + rng() * 0.35;
    aCtx.beginPath();
    aCtx.arc(x, y, r, 0, Math.PI * 2);
    aCtx.fill();

    bCtx.fillStyle = '#808080';
    bCtx.globalAlpha = 0.45;
    bCtx.beginPath();
    bCtx.arc(x, y, r * 0.85, 0, Math.PI * 2);
    bCtx.fill();
  }

  aCtx.globalAlpha = 0.9;
  bCtx.globalAlpha = 0.85;
  for (let i = 0; i < 80; i++) {
    const x0 = rng() * size;
    const y0 = rng() * size;
    const ang = (rng() - 0.5) * Math.PI * 1.4;
    const len = size * (0.16 + rng() * 0.32);
    const x1 = x0 + Math.cos(ang) * len;
    const y1 = y0 + Math.sin(ang) * len;
    const lw = Math.max(2, size * (0.012 + rng() * 0.018));

    aCtx.strokeStyle = rng() > 0.35 ? palette.coreTwig : palette.barkDark;
    aCtx.lineWidth = lw;
    aCtx.lineCap = 'round';
    aCtx.beginPath();
    aCtx.moveTo(x0, y0);
    aCtx.lineTo(x1, y1);
    aCtx.stroke();

    bCtx.strokeStyle = '#bcbcbc';
    bCtx.lineWidth = lw * 0.85;
    bCtx.beginPath();
    bCtx.moveTo(x0, y0);
    bCtx.lineTo(x1, y1);
    bCtx.stroke();
  }
  aCtx.globalAlpha = 1;
  bCtx.globalAlpha = 1;

  return {
    map: makeTexture(albedo, anisotropy, true),
    bumpMap: makeTexture(bump, anisotropy, false),
    roughnessMap: makeTexture(rough, anisotropy, false),
  };
}

function buildBarkTextures(
  palette: BriarPalette,
  size: number,
  anisotropy: number,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const [albedo, aCtx] = createCanvas(size);
  const [bump, bCtx] = createCanvas(size);
  const [rough, rCtx] = createCanvas(size);
  const rng = seededRandom(7302);

  aCtx.fillStyle = palette.barkMid;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#dcdcdc';
  rCtx.fillRect(0, 0, size, size);

  const strips = 28;
  for (let i = 0; i < strips; i++) {
    const y0 = (i / strips) * size;
    const h = (size / strips) * (0.45 + rng() * 0.7);
    const dark = i % 2 === 0;
    aCtx.fillStyle = dark ? palette.barkDark : palette.barkLight;
    aCtx.globalAlpha = dark ? 0.68 : 0.42;

    aCtx.beginPath();
    aCtx.moveTo(0, y0);
    for (let s = 0; s <= 8; s++) {
      const px = (s / 8) * size;
      const py = y0 + Math.sin(s * 1.1 + i) * size * 0.014;
      aCtx.lineTo(px, py);
    }
    for (let s = 8; s >= 0; s--) {
      const px = (s / 8) * size;
      const py = y0 + h + Math.sin(s * 1.1 + i) * size * 0.014;
      aCtx.lineTo(px, py);
    }
    aCtx.closePath();
    aCtx.fill();

    bCtx.fillStyle = dark ? '#343434' : '#dedede';
    bCtx.globalAlpha = 0.65;
    bCtx.fillRect(0, y0, size, h * 0.85);

    rCtx.fillStyle = dark ? '#f0f0f0' : '#bdbdbd';
    rCtx.globalAlpha = 0.55;
    rCtx.fillRect(0, y0, size, h);
  }
  aCtx.globalAlpha = 1;
  bCtx.globalAlpha = 1;
  rCtx.globalAlpha = 1;

  return {
    map: makeTexture(albedo, anisotropy, true),
    bumpMap: makeTexture(bump, anisotropy, false),
    roughnessMap: makeTexture(rough, anisotropy, false),
  };
}

function buildFoliageTextures(
  palette: BriarPalette,
  size: number,
  anisotropy: number,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const [albedo, aCtx] = createCanvas(size);
  const [bump, bCtx] = createCanvas(size);
  const [rough, rCtx] = createCanvas(size);
  const rng = seededRandom(7303);

  const grad = aCtx.createLinearGradient(0, size, 0, 0);
  grad.addColorStop(0, palette.leafDeep);
  grad.addColorStop(0.55, palette.leafMid);
  grad.addColorStop(1, palette.leafLight);
  aCtx.fillStyle = grad;
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#7c7c7c';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c8c8c8';
  rCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 45; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const r = size * (0.04 + rng() * 0.08);
    aCtx.fillStyle = rng() > 0.5 ? palette.leafLight : palette.leafDeep;
    aCtx.globalAlpha = 0.25;
    aCtx.beginPath();
    aCtx.arc(cx, cy, r, 0, Math.PI * 2);
    aCtx.fill();
  }
  aCtx.globalAlpha = 1;

  aCtx.strokeStyle = palette.leafLight;
  aCtx.globalAlpha = 0.52;
  aCtx.lineWidth = Math.max(2, size * 0.018);
  aCtx.beginPath();
  aCtx.moveTo(size * 0.5, size);
  aCtx.lineTo(size * 0.5, size * 0.08);
  aCtx.stroke();

  bCtx.strokeStyle = '#dcdcdc';
  bCtx.lineWidth = Math.max(2, size * 0.018);
  bCtx.beginPath();
  bCtx.moveTo(size * 0.5, size);
  bCtx.lineTo(size * 0.5, size * 0.08);
  bCtx.stroke();

  aCtx.lineWidth = Math.max(1.5, size * 0.01);
  bCtx.lineWidth = Math.max(1.5, size * 0.01);
  for (let v = 1; v <= 5; v++) {
    const y = size * (0.85 - v * 0.13);
    const tipY = y - size * 0.11;
    aCtx.beginPath();
    aCtx.moveTo(size * 0.5, y);
    aCtx.lineTo(size * 0.15, tipY);
    aCtx.moveTo(size * 0.5, y);
    aCtx.lineTo(size * 0.85, tipY);
    aCtx.stroke();

    bCtx.beginPath();
    bCtx.moveTo(size * 0.5, y);
    bCtx.lineTo(size * 0.15, tipY);
    bCtx.moveTo(size * 0.5, y);
    bCtx.lineTo(size * 0.85, tipY);
    bCtx.stroke();
  }
  aCtx.globalAlpha = 1;

  return {
    map: makeTexture(albedo, anisotropy, true),
    bumpMap: makeTexture(bump, anisotropy, false),
    roughnessMap: makeTexture(rough, anisotropy, false),
  };
}

function buildBerryTexture(
  palette: BriarPalette,
  size: number,
  anisotropy: number,
  isFlowering: boolean,
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(size);
  const rng = seededRandom(7304);
  const half = size / 2;

  ctx.fillStyle = palette.berryRed;
  ctx.fillRect(0, 0, half, half);
  ctx.fillStyle = palette.berryPurple;
  ctx.fillRect(half, 0, half, half);

  ctx.fillStyle = isFlowering ? palette.blossomBase : palette.berryRed;
  ctx.fillRect(0, half, half, half);
  ctx.fillStyle = isFlowering ? palette.blossomCenter : palette.berryPurple;
  ctx.fillRect(half, half, half, half);

  for (let i = 0; i < 36; i++) {
    const isRed = i < 18;
    const x = (isRed ? 0 : half) + rng() * half;
    const y = rng() * half;
    const r = size * (0.025 + rng() * 0.03);
    ctx.fillStyle = isRed ? palette.berryRedHi : palette.berryPurpleHi;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  if (isFlowering) {
    ctx.fillStyle = palette.blossomEdge;
    ctx.globalAlpha = 0.45;
    ctx.fillRect(0, half, half, size * 0.12);
    ctx.globalAlpha = 1;
  }

  return makeTexture(canvas, anisotropy, true);
}

/**
 * Applies baked spatial ambient occlusion (vertex colors) based on a callback.
 */
function applyVertexColorAO(
  geom: THREE.BufferGeometry,
  aoFn: (x: number, y: number, z: number, idx: number) => number,
): void {
  const pos = geom.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const ao = THREE.MathUtils.clamp(aoFn(pos.getX(i), pos.getY(i), pos.getZ(i), i), 0.2, 1.15);
    colors[i * 3] = ao;
    colors[i * 3 + 1] = ao;
    colors[i * 3 + 2] = ao;
  }
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function normalizeForMerge(geom: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIndexed = geom.index ? geom.toNonIndexed() : geom.clone();
  if (!nonIndexed.getAttribute('normal')) {
    nonIndexed.computeVertexNormals();
  }
  if (!nonIndexed.getAttribute('uv')) {
    const count = nonIndexed.getAttribute('position').count;
    nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  if (!nonIndexed.getAttribute('color')) {
    const count = nonIndexed.getAttribute('position').count;
    const colors = new Float32Array(count * 3).fill(1);
    nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  return nonIndexed;
}

function safeMerge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map(normalizeForMerge);
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) throw new Error('Failed to merge geometries');
  merged.computeVertexNormals();
  return merged;
}

function createOrganicCore(): THREE.BufferGeometry {
  const geom = new THREE.BoxGeometry(3.35, 3.35, 1.75, 6, 6, 4);
  geom.translate(0, 1.675, 0);
  const pos = geom.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const yNorm = THREE.MathUtils.clamp(y / 3.35, 0, 1);
    const xNorm = Math.abs(x) / 1.675;
    const zNorm = Math.abs(z) / 0.875;

    const crownRound = yNorm > 0.5 ? Math.pow((yNorm - 0.5) / 0.5, 1.35) * 0.55 : 0;
    z *= 1.0 - crownRound;
    if (xNorm > 0.6 && zNorm > 0.45) {
      z *= 0.8;
      x *= 0.92;
    }

    if (yNorm > 0.6) {
      y -= Math.pow((yNorm - 0.6) / 0.4, 1.7) * (xNorm * 0.25 + zNorm * 0.3);
    }

    const n = hash3(x, y, z, 404) - 0.5;
    if (y > 0.15) {
      y += n * 0.2;
      z += n * 0.16;
      if (Math.abs(x) < 1.5) {
        x += n * 0.14;
      }
    }
    pos.setXYZ(i, x, Math.max(0, y), z);
  }
  pos.needsUpdate = true;
  geom.computeVertexNormals();

  // Deep crevice AO on core so interior shadows look rich and moody
  applyVertexColorAO(geom, (_x, y) => 0.38 + THREE.MathUtils.clamp(y / 3.4, 0, 1) * 0.22);
  return geom;
}

function createBriarCaneAndThorns(
  points: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  thornCount: number,
  seed: number,
): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const curve = new THREE.CatmullRomCurve3(points);
  const tubularSegs = 7;
  const radialSegs = 5;
  const tube = new THREE.TubeGeometry(curve, tubularSegs, 1.0, radialSegs, false);

  const pos = tube.getAttribute('position');
  const ringVerts = radialSegs + 1;
  for (let s = 0; s <= tubularSegs; s++) {
    const t = s / tubularSegs;
    const center = curve.getPointAt(t);
    const baseR = rStart + (rEnd - rStart) * t;
    for (let r = 0; r < ringVerts; r++) {
      const idx = s * ringVerts + r;
      const vx = pos.getX(idx) - center.x;
      const vy = pos.getY(idx) - center.y;
      const vz = pos.getZ(idx) - center.z;
      const theta = (r / radialSegs) * Math.PI * 2;
      const gnarl = 1.0 + Math.sin(theta * 2 + t * 5.0 + seed) * 0.15;
      const rad = baseR * gnarl;
      pos.setXYZ(idx, center.x + vx * rad, Math.max(0, center.y + vy * rad), center.z + vz * rad);
    }
  }
  pos.needsUpdate = true;
  tube.computeVertexNormals();
  applyVertexColorAO(tube, (_x, y, z) => {
    const depthFactor = THREE.MathUtils.clamp((Math.abs(z) - 0.7) / 0.6, 0, 1);
    const heightFactor = THREE.MathUtils.clamp(y / 3.8, 0, 1);
    return 0.56 + depthFactor * 0.28 + heightFactor * 0.18;
  });
  out.push(tube);

  const rng = seededRandom(seed * 97 + 13);
  for (let i = 0; i < thornCount; i++) {
    const t = 0.12 + (i / Math.max(1, thornCount - 1)) * 0.76;
    const pt = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const outDir = new THREE.Vector3(
      (rng() - 0.5) * 1.4,
      0.35 + rng() * 0.85,
      Math.sign(pt.z || 1) * (0.5 + rng() * 0.7),
    )
      .cross(tangent)
      .normalize();
    if (outDir.lengthSq() < 0.01) outDir.set(0, 1, 0);

    const thornR = rStart * 0.6;
    const thornH = rStart * 2.85;
    const thorn = new THREE.ConeGeometry(thornR, thornH, 3, 2);
    thorn.translate(0, thornH * 0.45, 0);
    const tPos = thorn.getAttribute('position');
    for (let v = 0; v < tPos.count; v++) {
      const py = tPos.getY(v);
      const frac = THREE.MathUtils.clamp(py / thornH, 0, 1);
      tPos.setZ(v, tPos.getZ(v) - frac * frac * thornH * 0.25);
    }
    tPos.needsUpdate = true;
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), outDir);
    thorn.applyQuaternion(q);
    thorn.translate(pt.x, pt.y, pt.z);
    thorn.computeVertexNormals();
    applyVertexColorAO(thorn, (_x, y) => 0.72 + THREE.MathUtils.clamp(y / 4.0, 0, 1) * 0.25);
    out.push(thorn);
  }

  return out;
}

function createSingleLeafBlade(length: number, width: number): THREE.BufferGeometry {
  const positions = new Float32Array([
    0, 0, 0,
    -width * 0.44, 0.04 * length, length * 0.28,
    width * 0.44, 0.04 * length, length * 0.28,
    -width * 0.5, 0.02 * length, length * 0.62,
    0, 0.09 * length, length * 0.56,
    width * 0.5, 0.02 * length, length * 0.62,
    0, -0.14 * length, length,
  ]);
  const uvs = new Float32Array([
    0.5, 0.0,
    0.1, 0.28,
    0.9, 0.28,
    0.05, 0.62,
    0.5, 0.56,
    0.95, 0.62,
    0.5, 1.0,
  ]);
  const indices = [
    0, 1, 4,
    0, 4, 2,
    1, 3, 4,
    4, 5, 2,
    3, 6, 4,
    4, 6, 5,
  ];
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Radiating 4-leaf briar spray (24 tris per spray) with baked AO and y >= 0 clamping.
 */
function createLeafSpray(
  center: THREE.Vector3,
  normalDir: THREE.Vector3,
  scale: number,
  seed: number,
): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const rng = seededRandom(seed * 53 + 7);
  const up = normalDir.clone().normalize();
  const baseQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);

  const count = 4;
  for (let i = 0; i < count; i++) {
    const yaw = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.5;
    const pitch = 0.26 + rng() * 0.34;
    const len = (0.5 + rng() * 0.2) * scale;
    const wid = (0.36 + rng() * 0.12) * scale;
    const blade = createSingleLeafBlade(len, wid);
    blade.rotateX(pitch);
    blade.rotateY(yaw);
    blade.applyQuaternion(baseQuat);
    blade.translate(center.x, Math.max(0.08, center.y), center.z);

    // Clamp all vertices y >= 0 so min.y === 0.0
    const pos = blade.getAttribute('position');
    for (let v = 0; v < pos.count; v++) {
      if (pos.getY(v) < 0) pos.setY(v, 0);
    }
    pos.needsUpdate = true;
    blade.computeVertexNormals();

    applyVertexColorAO(blade, (_x, y, z) => {
      const h = THREE.MathUtils.clamp(y / 3.9, 0, 1);
      const outer = THREE.MathUtils.clamp((Math.abs(z) - 0.6) / 0.7, 0, 1);
      return 0.58 + h * 0.28 + outer * 0.16;
    });
    out.push(blade);
  }
  return out;
}

function setAtlasUv(geom: THREE.BufferGeometry, uMin: number, vMin: number, span = 0.4): void {
  const uv = geom.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uMin + uv.getX(i) * span, vMin + uv.getY(i) * span);
  }
  uv.needsUpdate = true;
}

/**
 * Plump 5-drupelet raspberry/blackberry cluster (40 tris).
 */
function createCompoundBerryCluster(
  center: THREE.Vector3,
  radius: number,
  kind: 'red' | 'purple',
  seed: number,
): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const rng = seededRandom(seed * 31 + 3);
  const uMin = kind === 'red' ? 0.05 : 0.55;
  const vMin = 0.55;

  const offsets: [number, number, number][] = [
    [0, radius * 0.45, 0],
    [radius * 0.65, 0, radius * 0.3],
    [-radius * 0.62, 0.02, radius * 0.32],
    [radius * 0.3, -radius * 0.55, radius * 0.25],
    [-radius * 0.32, -radius * 0.52, radius * 0.22],
  ];
  for (const [ox, oy, oz] of offsets) {
    const drupe = new THREE.OctahedronGeometry(radius * (0.76 + rng() * 0.16), 0);
    setAtlasUv(drupe, uMin, vMin);
    drupe.translate(center.x + ox, center.y + oy, center.z + oz);
    applyVertexColorAO(drupe, (_x, y) => 0.8 + THREE.MathUtils.clamp((y - center.y + radius) / (radius * 2), 0, 1) * 0.25);
    out.push(drupe);
  }
  return out;
}

function createBlossomCluster(
  center: THREE.Vector3,
  normalDir: THREE.Vector3,
  scale: number,
): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const up = normalDir.clone().normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);

  for (let i = 0; i < 5; i++) {
    const petal = createSingleLeafBlade(0.24 * scale, 0.22 * scale);
    setAtlasUv(petal, 0.05, 0.05);
    petal.rotateX(-0.35);
    petal.rotateY((i / 5) * Math.PI * 2);
    petal.applyQuaternion(q);
    petal.translate(center.x, center.y, center.z);
    applyVertexColorAO(petal, () => 0.98);
    out.push(petal);
  }

  const stamen = new THREE.OctahedronGeometry(0.085 * scale, 0);
  setAtlasUv(stamen, 0.55, 0.05);
  stamen.translate(
    center.x + up.x * 0.03 * scale,
    center.y + up.y * 0.03 * scale,
    center.z + up.z * 0.03 * scale,
  );
  applyVertexColorAO(stamen, () => 1.0);
  out.push(stamen);
  return out;
}

export function createWallBriarHedgeModel(options: WallBriarHedgeOptions = {}): THREE.Group {
  const variant = options.variant === 'flowering' ? 'flowering' : 'neutral';
  const palette = PALETTES[variant] ?? PALETTES.neutral;
  const texSize = options.textureSize ?? 256;
  const anisotropy = options.textureAnisotropy ?? 4;
  const wireframe = options.wireframe ?? false;
  const castShadow = options.castShadow ?? true;
  const receiveShadow = options.receiveShadow ?? true;

  const root = new THREE.Group();
  root.name = `wall_briar_hedge_${variant}`;

  const coreTex = buildCoreTextures(palette, texSize, anisotropy);
  const barkTex = buildBarkTextures(palette, texSize, anisotropy);
  const leafTex = buildFoliageTextures(palette, texSize, anisotropy);
  const berryTex = buildBerryTexture(palette, texSize, anisotropy, variant === 'flowering');

  const coreMat = new THREE.MeshStandardMaterial({
    name: 'briar_core',
    map: coreTex.map,
    bumpMap: coreTex.bumpMap,
    bumpScale: 0.07,
    roughnessMap: coreTex.roughnessMap,
    roughness: 0.95,
    metalness: 0.0,
    vertexColors: true,
    wireframe,
  });

  const barkMat = new THREE.MeshStandardMaterial({
    name: 'briar_wood',
    map: barkTex.map,
    bumpMap: barkTex.bumpMap,
    bumpScale: 0.06,
    roughnessMap: barkTex.roughnessMap,
    roughness: 0.88,
    metalness: 0.0,
    vertexColors: true,
    wireframe,
  });

  const leafMat = new THREE.MeshStandardMaterial({
    name: 'briar_foliage',
    map: leafTex.map,
    bumpMap: leafTex.bumpMap,
    bumpScale: 0.04,
    roughnessMap: leafTex.roughnessMap,
    roughness: 0.78,
    metalness: 0.0,
    side: THREE.DoubleSide,
    vertexColors: true,
    wireframe,
  });

  const berryMat = new THREE.MeshStandardMaterial({
    name: 'briar_berries',
    map: berryTex,
    roughness: 0.52,
    metalness: 0.0,
    side: THREE.DoubleSide,
    vertexColors: true,
    wireframe,
  });

  // 1. Recessed deeply-shadowed organic thicket core
  const coreMesh = new THREE.Mesh(createOrganicCore(), coreMat);
  coreMesh.name = 'briar_core_mesh';

  // 2. 27 Gnarled interwoven briar canes + curved thorns
  const woodParts: THREE.BufferGeometry[] = [];
  const caneDefs: Array<{ pts: [number, number, number][]; r0: number; r1: number; thorns: number }> = [
    // Front (+Z) dense crisscrossing lattice (outer + mid layers)
    { pts: [[-1.88, 0.25, 0.94], [-0.8, 1.3, 1.24], [0.4, 2.5, 1.18], [1.55, 3.45, 0.75]], r0: 0.135, r1: 0.03, thorns: 4 },
    { pts: [[1.88, 0.3, 0.92], [0.7, 1.55, 1.26], [-0.45, 2.65, 1.15], [-1.52, 3.48, 0.72]], r0: 0.135, r1: 0.03, thorns: 4 },
    { pts: [[-1.65, 1.15, 1.04], [-0.3, 2.15, 1.24], [0.95, 2.95, 1.1], [1.82, 3.35, 0.68]], r0: 0.115, r1: 0.025, thorns: 3 },
    { pts: [[-0.95, 0.22, 1.08], [0.15, 1.1, 1.28], [1.15, 1.95, 1.2], [1.85, 2.55, 0.85]], r0: 0.115, r1: 0.025, thorns: 3 },
    { pts: [[-1.82, 2.35, 0.92], [-0.7, 3.15, 1.12], [0.55, 3.68, 0.75]], r0: 0.105, r1: 0.025, thorns: 3 },
    { pts: [[1.75, 1.05, 1.08], [0.65, 0.72, 1.24], [-0.65, 0.35, 1.16], [-1.72, 0.18, 0.9]], r0: 0.105, r1: 0.03, thorns: 3 },
    { pts: [[-0.25, 0.25, 1.14], [-0.95, 1.65, 1.2], [-1.6, 2.85, 0.92]], r0: 0.105, r1: 0.03, thorns: 3 },
    { pts: [[-1.4, 0.45, 1.02], [-0.15, 1.85, 1.08], [1.25, 3.1, 0.98]], r0: 0.095, r1: 0.025, thorns: 2 },
    { pts: [[1.45, 0.42, 1.0], [0.25, 1.75, 1.08], [-1.15, 2.95, 0.96]], r0: 0.095, r1: 0.025, thorns: 2 },
    { pts: [[-0.45, 3.25, 0.96], [0.55, 2.35, 1.15], [1.65, 1.45, 1.04]], r0: 0.095, r1: 0.025, thorns: 2 },
    // Back (-Z) dense crisscrossing lattice
    { pts: [[-1.88, 0.28, -0.94], [-0.65, 1.45, -1.24], [0.55, 2.6, -1.16], [1.58, 3.45, -0.75]], r0: 0.135, r1: 0.03, thorns: 4 },
    { pts: [[1.88, 0.32, -0.92], [0.65, 1.6, -1.24], [-0.5, 2.7, -1.14], [-1.55, 3.45, -0.72]], r0: 0.135, r1: 0.03, thorns: 4 },
    { pts: [[-1.6, 1.25, -1.04], [-0.15, 2.25, -1.22], [1.05, 3.0, -1.08], [1.82, 3.32, -0.68]], r0: 0.115, r1: 0.025, thorns: 3 },
    { pts: [[-0.85, 0.24, -1.08], [0.35, 1.15, -1.26], [1.3, 2.1, -1.16], [1.85, 2.68, -0.82]], r0: 0.115, r1: 0.025, thorns: 3 },
    { pts: [[1.75, 1.1, -1.06], [0.55, 0.68, -1.22], [-0.75, 0.35, -1.14], [-1.72, 0.2, -0.88]], r0: 0.105, r1: 0.03, thorns: 3 },
    { pts: [[-1.35, 0.48, -1.0], [-0.1, 1.85, -1.06], [1.25, 3.05, -0.96]], r0: 0.095, r1: 0.025, thorns: 2 },
    { pts: [[1.4, 0.45, -0.98], [0.2, 1.75, -1.06], [-1.2, 2.95, -0.94]], r0: 0.095, r1: 0.025, thorns: 2 },
    // Top crown arching canes
    { pts: [[-1.62, 3.38, 0.52], [-0.55, 3.85, 0.25], [0.65, 3.82, -0.15], [1.62, 3.38, -0.45]], r0: 0.115, r1: 0.035, thorns: 3 },
    { pts: [[-1.52, 3.42, -0.48], [-0.45, 3.8, -0.2], [0.75, 3.86, 0.22], [1.58, 3.38, 0.52]], r0: 0.115, r1: 0.035, thorns: 3 },
    { pts: [[-0.95, 3.35, 0.82], [0.05, 3.76, 0.62], [1.05, 3.38, 0.78]], r0: 0.1, r1: 0.03, thorns: 2 },
    { pts: [[-1.05, 3.32, -0.8], [0.05, 3.74, -0.6], [1.05, 3.35, -0.78]], r0: 0.1, r1: 0.03, thorns: 2 },
    // Modular +/-X end-wrapping canes
    { pts: [[-1.78, 0.35, -0.78], [-1.92, 1.6, -0.15], [-1.88, 2.85, 0.42], [-1.68, 3.38, 0.72]], r0: 0.11, r1: 0.03, thorns: 3 },
    { pts: [[-1.74, 0.38, 0.78], [-1.9, 1.7, 0.12], [-1.82, 2.95, -0.48]], r0: 0.105, r1: 0.03, thorns: 2 },
    { pts: [[-1.76, 1.05, -0.62], [-1.88, 2.25, 0.22], [-1.72, 3.25, 0.62]], r0: 0.095, r1: 0.025, thorns: 2 },
    { pts: [[1.78, 0.35, 0.78], [1.92, 1.6, 0.15], [1.88, 2.85, -0.42], [1.68, 3.38, -0.72]], r0: 0.11, r1: 0.03, thorns: 3 },
    { pts: [[1.74, 0.38, -0.78], [1.9, 1.7, -0.12], [1.82, 2.95, 0.48]], r0: 0.105, r1: 0.03, thorns: 2 },
    { pts: [[1.76, 1.05, 0.62], [1.88, 2.25, -0.22], [1.72, 3.25, -0.62]], r0: 0.095, r1: 0.025, thorns: 2 },
  ];

  caneDefs.forEach((def, idx) => {
    const pts = def.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    woodParts.push(...createBriarCaneAndThorns(pts, def.r0, def.r1, def.thorns, idx + 1));
  });
  const woodMesh = new THREE.Mesh(safeMerge(woodParts), barkMat);
  woodMesh.name = 'briar_wood_mesh';

  // 3. 74 Dense overlapping sculpted 4-leaflet briar sprays
  const leafParts: THREE.BufferGeometry[] = [];
  const sprayDefs: Array<{ pos: [number, number, number]; dir: [number, number, number]; scale: number }> = [
    // Lush top-left canopy (dense focal mass from reference)
    { pos: [-1.55, 3.45, 0.68], dir: [-0.35, 0.75, 0.55], scale: 1.3 },
    { pos: [-1.18, 3.68, 0.48], dir: [-0.15, 0.85, 0.45], scale: 1.25 },
    { pos: [-0.82, 3.55, 0.72], dir: [0.05, 0.75, 0.65], scale: 1.15 },
    { pos: [-1.42, 3.15, 0.88], dir: [-0.3, 0.45, 0.82], scale: 1.15 },
    { pos: [-0.95, 3.22, 0.92], dir: [-0.1, 0.4, 0.9], scale: 1.1 },
    { pos: [-1.48, 3.45, -0.45], dir: [-0.35, 0.75, -0.55], scale: 1.2 },
    { pos: [-1.12, 3.62, -0.52], dir: [-0.15, 0.85, -0.45], scale: 1.15 },
    // Top-center & top-right crown
    { pos: [-0.25, 3.68, 0.35], dir: [0, 0.9, 0.4], scale: 1.2 },
    { pos: [0.35, 3.65, 0.52], dir: [0.1, 0.85, 0.5], scale: 1.15 },
    { pos: [0.88, 3.58, 0.58], dir: [0.2, 0.8, 0.55], scale: 1.15 },
    { pos: [1.35, 3.45, 0.52], dir: [0.35, 0.75, 0.55], scale: 1.2 },
    { pos: [1.45, 3.38, -0.42], dir: [0.35, 0.75, -0.55], scale: 1.2 },
    { pos: [0.75, 3.6, -0.48], dir: [0.15, 0.85, -0.45], scale: 1.15 },
    { pos: [0.05, 3.68, -0.42], dir: [0, 0.9, -0.4], scale: 1.2 },
    { pos: [-0.55, 3.62, -0.48], dir: [-0.1, 0.85, -0.45], scale: 1.15 },
    // Front (+Z) dense mid & upper wall coverage
    { pos: [-1.45, 2.65, 0.98], dir: [-0.25, 0.25, 0.92], scale: 1.05 },
    { pos: [-0.72, 2.72, 1.04], dir: [-0.1, 0.25, 0.95], scale: 1.0 },
    { pos: [-0.08, 2.88, 1.02], dir: [0, 0.3, 0.95], scale: 1.05 },
    { pos: [0.62, 2.82, 1.02], dir: [0.1, 0.3, 0.94], scale: 1.05 },
    { pos: [1.32, 2.68, 0.96], dir: [0.25, 0.25, 0.92], scale: 1.05 },
    { pos: [-1.35, 1.95, 1.04], dir: [-0.2, 0.15, 0.96], scale: 1.0 },
    { pos: [-0.55, 2.05, 1.08], dir: [-0.05, 0.2, 0.96], scale: 1.0 },
    { pos: [0.28, 2.12, 1.08], dir: [0.05, 0.2, 0.96], scale: 1.0 },
    { pos: [1.05, 1.98, 1.04], dir: [0.2, 0.15, 0.96], scale: 1.0 },
    { pos: [-1.25, 1.25, 1.06], dir: [-0.15, 0.15, 0.96], scale: 1.0 },
    { pos: [-0.42, 1.32, 1.1], dir: [0, 0.15, 0.98], scale: 1.0 },
    { pos: [0.45, 1.38, 1.1], dir: [0.05, 0.15, 0.98], scale: 1.0 },
    { pos: [1.28, 1.22, 1.04], dir: [0.2, 0.15, 0.96], scale: 1.0 },
    { pos: [-0.88, 0.78, 1.08], dir: [-0.1, 0.2, 0.96], scale: 1.0 },
    { pos: [0.05, 0.82, 1.12], dir: [0, 0.2, 0.96], scale: 1.0 },
    { pos: [0.92, 0.78, 1.08], dir: [0.1, 0.2, 0.96], scale: 1.0 },
    // Back (-Z) dense mid & upper wall coverage
    { pos: [-1.38, 2.68, -0.98], dir: [-0.2, 0.25, -0.94], scale: 1.05 },
    { pos: [-0.52, 2.78, -1.04], dir: [-0.05, 0.25, -0.95], scale: 1.05 },
    { pos: [0.35, 2.82, -1.02], dir: [0.05, 0.3, -0.94], scale: 1.05 },
    { pos: [1.25, 2.62, -0.98], dir: [0.2, 0.25, -0.92], scale: 1.05 },
    { pos: [-1.25, 1.88, -1.04], dir: [-0.15, 0.15, -0.96], scale: 1.0 },
    { pos: [-0.32, 1.98, -1.08], dir: [0, 0.2, -0.96], scale: 1.0 },
    { pos: [0.55, 1.95, -1.06], dir: [0.1, 0.2, -0.96], scale: 1.0 },
    { pos: [1.32, 1.85, -1.02], dir: [0.2, 0.15, -0.96], scale: 1.0 },
    { pos: [-1.15, 1.15, -1.06], dir: [-0.15, 0.15, -0.96], scale: 1.0 },
    { pos: [-0.15, 1.22, -1.1], dir: [0, 0.15, -0.98], scale: 1.0 },
    { pos: [0.82, 1.18, -1.08], dir: [0.15, 0.15, -0.96], scale: 1.0 },
    { pos: [-0.65, 0.75, -1.08], dir: [-0.1, 0.2, -0.96], scale: 1.0 },
    { pos: [0.45, 0.78, -1.1], dir: [0.1, 0.2, -0.96], scale: 1.0 },
    // Grounding base undergrowth skirt (clamped y >= 0)
    { pos: [-1.52, 0.36, 0.96], dir: [-0.2, 0.65, 0.7], scale: 1.05 },
    { pos: [-0.88, 0.34, 1.02], dir: [-0.1, 0.65, 0.75], scale: 1.05 },
    { pos: [-0.15, 0.34, 1.04], dir: [0, 0.65, 0.75], scale: 1.05 },
    { pos: [0.58, 0.34, 1.04], dir: [0.05, 0.65, 0.75], scale: 1.05 },
    { pos: [1.42, 0.36, 0.96], dir: [0.2, 0.65, 0.7], scale: 1.05 },
    { pos: [-1.42, 0.36, -0.96], dir: [-0.2, 0.65, -0.7], scale: 1.05 },
    { pos: [-0.58, 0.34, -1.04], dir: [-0.05, 0.65, -0.75], scale: 1.05 },
    { pos: [0.22, 0.34, -1.04], dir: [0.05, 0.65, -0.75], scale: 1.05 },
    { pos: [1.35, 0.36, -0.96], dir: [0.2, 0.65, -0.7], scale: 1.05 },
    // Modular +/-X side-face coverage (hides side core planes)
    { pos: [-1.68, 2.75, 0.28], dir: [-0.92, 0.3, 0.25], scale: 1.05 },
    { pos: [-1.68, 2.65, -0.35], dir: [-0.92, 0.3, -0.25], scale: 1.05 },
    { pos: [-1.72, 1.85, 0.05], dir: [-0.95, 0.2, 0.05], scale: 1.1 },
    { pos: [-1.68, 1.05, 0.38], dir: [-0.92, 0.15, 0.3], scale: 1.05 },
    { pos: [-1.68, 0.98, -0.35], dir: [-0.92, 0.15, -0.3], scale: 1.05 },
    { pos: [-1.65, 0.42, 0.0], dir: [-0.85, 0.5, 0], scale: 1.0 },
    { pos: [1.68, 2.75, 0.28], dir: [0.92, 0.3, 0.25], scale: 1.05 },
    { pos: [1.68, 2.65, -0.35], dir: [0.92, 0.3, -0.25], scale: 1.05 },
    { pos: [1.72, 1.85, 0.05], dir: [0.95, 0.2, 0.05], scale: 1.1 },
    { pos: [1.68, 1.05, 0.38], dir: [0.92, 0.15, 0.3], scale: 1.05 },
    { pos: [1.68, 0.98, -0.35], dir: [0.92, 0.15, -0.3], scale: 1.05 },
    { pos: [1.65, 0.42, 0.0], dir: [0.85, 0.5, 0], scale: 1.0 },
  ];

  sprayDefs.forEach((s, idx) => {
    leafParts.push(
      ...createLeafSpray(
        new THREE.Vector3(...s.pos),
        new THREE.Vector3(...s.dir),
        s.scale,
        idx + 1,
      ),
    );
  });
  const leafMesh = new THREE.Mesh(safeMerge(leafParts), leafMat);
  leafMesh.name = 'briar_foliage_mesh';

  // 4. 14 Plump 5-drupelet berry clusters + 10 blossoms (flowering)
  const berryParts: THREE.BufferGeometry[] = [];
  const berryDefs: Array<{ pos: [number, number, number]; r: number; kind: 'red' | 'purple' }> = [
    { pos: [-1.25, 2.55, 1.18], r: 0.105, kind: 'red' },
    { pos: [0.22, 2.92, 1.18], r: 0.115, kind: 'red' },
    { pos: [0.02, 2.68, 1.2], r: 0.105, kind: 'purple' },
    { pos: [1.38, 2.65, 1.12], r: 0.105, kind: 'red' },
    { pos: [0.85, 1.48, 1.22], r: 0.105, kind: 'red' },
    { pos: [-0.92, 1.02, 1.22], r: 0.105, kind: 'purple' },
    { pos: [-0.68, 0.85, 1.2], r: 0.1, kind: 'red' },
    { pos: [-1.12, 2.62, -1.16], r: 0.105, kind: 'red' },
    { pos: [0.28, 2.65, -1.18], r: 0.105, kind: 'purple' },
    { pos: [1.18, 1.85, -1.18], r: 0.105, kind: 'red' },
    { pos: [-0.55, 1.12, -1.2], r: 0.1, kind: 'purple' },
    { pos: [-0.45, 3.82, 0.35], r: 0.105, kind: 'red' },
    { pos: [-1.72, 2.15, 0.18], r: 0.1, kind: 'purple' },
    { pos: [1.72, 2.18, -0.15], r: 0.1, kind: 'red' },
  ];

  berryDefs.forEach((b, idx) => {
    berryParts.push(...createCompoundBerryCluster(new THREE.Vector3(...b.pos), b.r, b.kind, idx + 1));
  });

  if (variant === 'flowering') {
    const blossomDefs: Array<{ pos: [number, number, number]; dir: [number, number, number]; s: number }> = [
      { pos: [-1.18, 3.45, 0.92], dir: [-0.2, 0.5, 0.85], s: 1.1 },
      { pos: [0.42, 3.55, 0.88], dir: [0.1, 0.55, 0.82], s: 1.05 },
      { pos: [1.35, 3.22, 0.88], dir: [0.2, 0.45, 0.86], s: 1.05 },
      { pos: [-0.45, 1.92, 1.24], dir: [0, 0.25, 0.95], s: 1.1 },
      { pos: [1.05, 2.15, 1.16], dir: [0.15, 0.25, 0.95], s: 1.0 },
      { pos: [-0.85, 3.45, -0.92], dir: [-0.2, 0.5, -0.85], s: 1.05 },
      { pos: [0.65, 2.25, -1.18], dir: [0.1, 0.25, -0.95], s: 1.05 },
      { pos: [-0.15, 3.88, 0.05], dir: [0, 1, 0], s: 1.1 },
      { pos: [-1.76, 2.45, -0.15], dir: [-0.95, 0.25, -0.1], s: 1.0 },
      { pos: [1.76, 1.65, 0.15], dir: [0.95, 0.25, 0.1], s: 1.0 },
    ];
    for (const bl of blossomDefs) {
      berryParts.push(
        ...createBlossomCluster(new THREE.Vector3(...bl.pos), new THREE.Vector3(...bl.dir), bl.s),
      );
    }
  }

  const berryMesh = new THREE.Mesh(safeMerge(berryParts), berryMat);
  berryMesh.name = 'briar_berries_mesh';

  for (const m of [coreMesh, woodMesh, leafMesh, berryMesh]) {
    m.castShadow = castShadow;
    m.receiveShadow = receiveShadow;
    root.add(m);
  }

  return root;
}

export function configureWallBriarHedgeRenderer(renderer: THREE.WebGLRenderer): void {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
}

export function createWallBriarHedgeEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return envTex;
}

export function createWallBriarHedgeLookDevLights(mode = 'studio'): THREE.Group {
  const lights = new THREE.Group();
  lights.name = 'WallBriarHedgeLookDevLights';
  const isGrazing = mode === 'grazing';

  const hemi = new THREE.HemisphereLight(0xdce8f5, 0x3b3428, isGrazing ? 0.45 : 0.85);
  lights.add(hemi);

  const key = new THREE.DirectionalLight(0xfff5e4, isGrazing ? 2.6 : 1.9);
  key.position.set(isGrazing ? 8 : 5.5, isGrazing ? 4.5 : 8.5, isGrazing ? 2.5 : 6.0);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 25;
  key.shadow.camera.left = -5;
  key.shadow.camera.right = 5;
  key.shadow.camera.top = 6;
  key.shadow.camera.bottom = -2;
  key.shadow.bias = -0.0005;
  lights.add(key);

  const rim = new THREE.DirectionalLight(0xb8d4f0, 0.7);
  rim.position.set(-5, 6, -6);
  lights.add(rim);

  return lights;
}
