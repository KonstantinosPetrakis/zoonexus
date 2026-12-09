import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type WallStoneOptions = {
  variant?: string;
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  textureSize?: number;
  textureAnisotropy?: number;
};

interface WallPalette {
  mortar: string;
  stoneBase: string[];
  stoneHighlight: string;
  capBase: string;
  capHighlight: string;
  capEdge: string;
  mossDeep: string;
  mossMid: string;
  mossTip: string;
}

const PALETTES: Record<string, WallPalette> = {
  neutral: {
    mortar: '#1f1b16',
    stoneBase: ['#7d766a', '#8f8576', '#6b655b', '#a88c66', '#947956', '#615d57'],
    stoneHighlight: '#c4b8a3',
    capBase: '#72706b',
    capHighlight: '#9e9a91',
    capEdge: '#474540',
    mossDeep: '#334715',
    mossMid: '#5c7b20',
    mossTip: '#97b334',
  },
  blue: {
    mortar: '#161d26',
    stoneBase: ['#56687c', '#667b91', '#495869', '#73889e', '#404e5e', '#5d7085'],
    stoneHighlight: '#9eb3c9',
    capBase: '#4f5e70',
    capHighlight: '#8095b0',
    capEdge: '#2e3845',
    mossDeep: '#1d453b',
    mossMid: '#2e6b58',
    mossTip: '#539c7e',
  },
  red: {
    mortar: '#241614',
    stoneBase: ['#8a6054', '#9e705e', '#724e47', '#b08068', '#684843', '#966858'],
    stoneHighlight: '#cca088',
    capBase: '#6b534d',
    capHighlight: '#99796f',
    capEdge: '#3d2c28',
    mossDeep: '#424216',
    mossMid: '#6b6d22',
    mossTip: '#a19d35',
  },
};

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hash2(x: number, y: number, seed: number): number {
  let v = Math.imul(x + seed * 17, 374761393) ^ Math.imul(y + seed * 31, 668265263);
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967295;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbStr(r: number, g: number, b: number, a = 1): string {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  return a < 1 ? `rgba(${cr},${cg},${cb},${a.toFixed(3)})` : `rgb(${cr},${cg},${cb})`;
}

function createCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable');
  return [canvas, ctx];
}

/**
 * Generates a tightly packed angular fieldstone masonry texture with crisp dark
 * mortar crevices, faceted highlights, and clustered moss dabs along joints.
 */
function buildStoneBodyTextures(
  palette: WallPalette,
  size: number,
  anisotropy: number,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const [albedoCanvas, aCtx] = createCanvas(size);
  const [bumpCanvas, bCtx] = createCanvas(size);
  const [roughCanvas, rCtx] = createCanvas(size);
  const rng = seededRandom(4021);

  aCtx.fillStyle = palette.mortar;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#141414';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#e8e8e8';
  rCtx.fillRect(0, 0, size, size);

  const rows = 6;
  const rowH = size / rows;
  const seam = Math.max(1.5, size * 0.008);

  for (let row = 0; row < rows; row++) {
    const cols = row % 2 === 0 ? 4 : 5;
    let xCursor = (row % 2 === 0 ? 0 : -0.4) * (size / cols);
    const y0 = row * rowH;

    for (let col = 0; col <= cols + 1; col++) {
      const w = (size / cols) * (0.8 + rng() * 0.42);
      const h = rowH * (0.9 + rng() * 0.08);
      const bx = xCursor + seam;
      const by = y0 + seam + (rng() - 0.5) * 2;
      const bw = Math.max(8, w - seam * 2);
      const bh = Math.max(8, h - seam * 2);

      // Angular chiseled 6-vertex stone polygon
      const c = Math.min(bw, bh) * (0.14 + rng() * 0.12);
      const jx = (rng() - 0.5) * bw * 0.08;
      const pts: Array<[number, number]> = [
        [bx + c, by + (rng() - 0.5) * 2],
        [bx + bw - c, by + (rng() - 0.5) * 2],
        [bx + bw, by + c * 0.8],
        [bx + bw + jx * 0.4, by + bh - c],
        [bx + bw - c * 1.1, by + bh],
        [bx + c * 0.9, by + bh + (rng() - 0.5) * 2],
        [bx, by + bh - c * 0.9],
        [bx - jx * 0.4, by + c],
      ];

      const tracePoly = (ctx: CanvasRenderingContext2D) => {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
        ctx.closePath();
      };

      const baseHex = palette.stoneBase[Math.floor(rng() * palette.stoneBase.length)];
      const [br, bg, bb] = hexToRgb(baseHex);
      const [hr, hg, hb] = hexToRgb(palette.stoneHighlight);
      const shade = 0.88 + rng() * 0.24;

      const grad = aCtx.createLinearGradient(bx, by, bx, by + bh);
      grad.addColorStop(0, rgbStr(hr * 0.94, hg * 0.94, hb * 0.94));
      grad.addColorStop(0.24, rgbStr(br * shade, bg * shade, bb * shade));
      grad.addColorStop(1, rgbStr(br * shade * 0.62, bg * shade * 0.62, bb * shade * 0.62));
      tracePoly(aCtx);
      aCtx.fillStyle = grad;
      aCtx.fill();

      // Subtle inner facet plane
      aCtx.save();
      tracePoly(aCtx);
      aCtx.clip();
      aCtx.fillStyle = rng() > 0.5 ? 'rgba(255,250,240,0.08)' : 'rgba(20,16,12,0.10)';
      aCtx.beginPath();
      aCtx.moveTo(bx, by);
      aCtx.lineTo(bx + bw * 0.65, by);
      aCtx.lineTo(bx + bw * 0.35, by + bh);
      aCtx.lineTo(bx, by + bh);
      aCtx.closePath();
      aCtx.fill();
      aCtx.restore();

      // Bump height
      const bVal = 175 + Math.floor(rng() * 65);
      tracePoly(bCtx);
      bCtx.fillStyle = rgbStr(bVal, bVal, bVal);
      bCtx.fill();

      // Roughness variation
      const rVal = 195 + Math.floor(rng() * 40);
      tracePoly(rCtx);
      rCtx.fillStyle = rgbStr(rVal, rVal, rVal);
      rCtx.fill();

      xCursor += w;
    }
  }

  // Crisp painterly stone speckles
  for (let i = 0; i < 480; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const sr = 0.8 + rng() * (size * 0.012);
    aCtx.fillStyle = rng() > 0.5 ? 'rgba(255,248,235,0.09)' : 'rgba(20,18,15,0.14)';
    aCtx.beginPath();
    aCtx.arc(sx, sy, sr, 0, Math.PI * 2);
    aCtx.fill();
  }

  // Textured moss clusters along mortar joints & bottom course (small crisp dabs, no big blurry blobs)
  for (let c = 0; c < 18; c++) {
    const isBottom = c < 10;
    const cx = rng() * size;
    const cy = isBottom ? size * (0.82 + rng() * 0.17) : (Math.floor(rng() * rows) + 0.05) * rowH;
    const count = 8 + Math.floor(rng() * 10);
    for (let k = 0; k < count; k++) {
      const dx = cx + (rng() - 0.5) * size * 0.09;
      const dy = cy + (rng() - 0.5) * size * 0.04;
      const dr = size * (0.008 + rng() * 0.014);
      const pick = rng();
      aCtx.fillStyle = pick > 0.65 ? palette.mossTip : pick > 0.25 ? palette.mossMid : palette.mossDeep;
      aCtx.globalAlpha = 0.72 + rng() * 0.28;
      aCtx.beginPath();
      aCtx.arc(dx, dy, dr, 0, Math.PI * 2);
      aCtx.fill();
    }
  }
  aCtx.globalAlpha = 1;

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.anisotropy = anisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.anisotropy = anisotropy;

  return { map, bumpMap, roughnessMap };
}

function buildCapTextures(
  palette: WallPalette,
  size: number,
  anisotropy: number,
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const [albedoCanvas, aCtx] = createCanvas(size);
  const [bumpCanvas, bCtx] = createCanvas(size);
  const rng = seededRandom(7719);

  aCtx.fillStyle = palette.capBase;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#c8c8c8';
  bCtx.fillRect(0, 0, size, size);

  // Broad painterly chiseled stone mottling (seamless, no border strokeRect)
  for (let i = 0; i < 110; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = size * (0.035 + rng() * 0.09);
    aCtx.fillStyle = rng() > 0.45 ? palette.capHighlight : palette.capEdge;
    aCtx.globalAlpha = 0.14 + rng() * 0.14;
    aCtx.beginPath();
    aCtx.ellipse(x, y, r, r * 0.65, rng() * Math.PI, 0, Math.PI * 2);
    aCtx.fill();

    const bv = rng() > 0.5 ? 215 : 145;
    bCtx.fillStyle = rgbStr(bv, bv, bv, 0.2);
    bCtx.beginPath();
    bCtx.ellipse(x, y, r, r * 0.65, rng() * Math.PI, 0, Math.PI * 2);
    bCtx.fill();
  }
  aCtx.globalAlpha = 1;

  // Hairline rock fractures
  for (let c = 0; c < 7; c++) {
    let cx = rng() * size;
    let cy = rng() * size;
    aCtx.strokeStyle = palette.mortar;
    aCtx.globalAlpha = 0.35;
    aCtx.lineWidth = Math.max(1, size * 0.006);
    aCtx.beginPath();
    aCtx.moveTo(cx, cy);
    for (let s = 0; s < 4; s++) {
      cx += (rng() - 0.5) * size * 0.14;
      cy += (rng() - 0.5) * size * 0.14;
      aCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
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

function buildMossTexture(palette: WallPalette, size: number, anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(size);
  const rng = seededRandom(9931);

  ctx.fillStyle = palette.mossDeep;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 260; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = size * (0.015 + rng() * 0.045);
    const pick = rng();
    ctx.fillStyle = pick > 0.7 ? palette.mossTip : pick > 0.25 ? palette.mossMid : palette.mossDeep;
    ctx.globalAlpha = 0.6 + rng() * 0.4;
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
 * Creates the trapezoidal wall core with vertical planar ±X ends (for seamless 4.0m chaining)
 * and subtle course-by-course stone relief on the ±Z faces.
 */
function createWallCoreGeometry(width: number, baseDepth: number, topDepth: number, height: number): THREE.BufferGeometry {
  const segX = 5;
  const segY = 5;
  const segZ = 1;
  const geo = new THREE.BoxGeometry(width, height, 1, segX, segY, segZ);
  geo.translate(0, height * 0.5, 0);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const t = Math.max(0, Math.min(1, y / height));
    const halfD = (baseDepth + (topDepth - baseDepth) * t) * 0.5;

    // Keep ±X ends strictly planar at ±width/2 so adjacent 4.0m segments tile seamlessly
    const isEnd = Math.abs(Math.abs(x) - width * 0.5) < 0.001;
    const isBottom = y < 0.001;
    let zRelief = 0;
    if (!isEnd && !isBottom && t < 0.98) {
      const ix = Math.round((x + width * 0.5) * 2);
      const iy = Math.round(t * segY);
      zRelief = (hash2(ix, iy, 19) - 0.35) * 0.16;
    }

    const signedZ = z >= 0 ? halfD + zRelief : -(halfD + zRelief);
    pos.setZ(i, signedZ);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a chunky beveled stone block with normalized [0, 1] UVs and optional vertex tint.
 */
function createBeveledStone(w: number, h: number, d: number, bevel = 0.07): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const hw = w * 0.5 - bevel;
  const hh = h * 0.5 - bevel;
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.05, d - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geo.center();

  // Normalize UVs to [0, 1] so single-stone textures never tile or stretch
  const uv = geo.attributes.uv;
  if (uv) {
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (let i = 0; i < uv.count; i++) {
      minU = Math.min(minU, uv.getX(i));
      maxU = Math.max(maxU, uv.getX(i));
      minV = Math.min(minV, uv.getY(i));
      maxV = Math.max(maxV, uv.getY(i));
    }
    const spanU = Math.max(0.001, maxU - minU);
    const spanV = Math.max(0.001, maxV - minV);
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (uv.getX(i) - minU) / spanU, (uv.getY(i) - minV) / spanV);
    }
  }
  return geo;
}

function applyVertexColor(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function finalizeMerged(parts: THREE.BufferGeometry[], withColor = false): THREE.BufferGeometry {
  const normalized = parts.map((g) => {
    const nonIndexed = g.index ? g.toNonIndexed() : g.clone();
    if (!nonIndexed.attributes.uv) {
      const count = nonIndexed.attributes.position.count;
      nonIndexed.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (withColor && !nonIndexed.attributes.color) {
      applyVertexColor(nonIndexed, new THREE.Color('#ffffff'));
    }
    return nonIndexed;
  });
  const merged = mergeGeometries(normalized, false);
  if (!merged) throw new Error('Failed to merge geometries');
  merged.computeVertexNormals();
  return merged;
}

export function createWallStoneSegmentModel(options: WallStoneOptions = {}): THREE.Group {
  const variant = options.variant && PALETTES[options.variant] ? options.variant : 'neutral';
  const palette = PALETTES[variant];
  const texSize = options.textureSize ?? 256;
  const anisotropy = options.textureAnisotropy ?? 4;
  const castShadow = options.castShadow ?? true;
  const receiveShadow = options.receiveShadow ?? true;
  const wireframe = options.wireframe ?? false;

  const root = new THREE.Group();
  root.name = `WallStoneSegment_${variant}`;

  const W = 4.0;
  const BASE_D = 2.52; // Core base depth; protruding stones & moss bring total Z to ~2.80m
  const TOP_D = 1.66;
  const BODY_H = 3.92;
  const CAP_H = 0.58;

  // 1. Stone Body (trapezoidal masonry core)
  const bodyGeo = createWallCoreGeometry(W, BASE_D, TOP_D, BODY_H);
  const bodyTex = buildStoneBodyTextures(palette, texSize, anisotropy);
  const bodyMat = new THREE.MeshStandardMaterial({
    name: 'stone_body',
    map: bodyTex.map,
    bumpMap: bodyTex.bumpMap,
    bumpScale: 0.09,
    roughnessMap: bodyTex.roughnessMap,
    roughness: 0.9,
    metalness: 0.04,
    wireframe,
  });

  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.name = 'stone_body_merged';
  bodyMesh.castShadow = castShadow;
  bodyMesh.receiveShadow = receiveShadow;
  root.add(bodyMesh);

  // 2. Top Capstones + Protruding Hero Fieldstones (single-stone UVs + per-stone tint)
  const capParts: THREE.BufferGeometry[] = [];
  const capConfigs = [
    { x: -1.34, w: 1.32, h: CAP_H, d: 2.04 },
    { x: 0.0, w: 1.32, h: CAP_H + 0.02, d: 2.0 },
    { x: 1.34, w: 1.32, h: CAP_H, d: 2.04 },
  ];
  for (const c of capConfigs) {
    const slab = createBeveledStone(c.w, c.h, c.d, 0.09);
    slab.translate(c.x, BODY_H + c.h * 0.5 - 0.02, 0);
    applyVertexColor(slab, new THREE.Color('#ffffff'));
    capParts.push(slab);
  }

  const heroBlocks: Array<{
    x: number;
    y: number;
    zSign: number;
    w: number;
    h: number;
    d: number;
    ry: number;
    tint: string;
  }> = [
    { x: -1.08, y: 0.95, zSign: 1, w: 0.92, h: 0.68, d: 0.36, ry: 0.03, tint: '#dfd6c8' },
    { x: 0.45, y: 0.68, zSign: 1, w: 0.85, h: 0.62, d: 0.34, ry: -0.03, tint: '#e5ccb0' },
    { x: 1.18, y: 1.65, zSign: 1, w: 0.88, h: 0.66, d: 0.34, ry: -0.04, tint: '#d4ccbf' },
    { x: -0.45, y: 2.25, zSign: 1, w: 0.96, h: 0.62, d: 0.32, ry: 0.03, tint: '#e0c7aa' },
    { x: 0.65, y: 2.85, zSign: 1, w: 0.84, h: 0.56, d: 0.3, ry: -0.03, tint: '#cfc9bf' },
    // Back face (-Z)
    { x: -0.88, y: 0.85, zSign: -1, w: 0.94, h: 0.66, d: 0.34, ry: -0.03, tint: '#d9d0c1' },
    { x: 0.72, y: 0.75, zSign: -1, w: 0.88, h: 0.6, d: 0.34, ry: 0.03, tint: '#e3cab0' },
    { x: -0.1, y: 2.15, zSign: -1, w: 0.92, h: 0.62, d: 0.32, ry: 0.04, tint: '#d1cbc0' },
    { x: 1.05, y: 2.8, zSign: -1, w: 0.84, h: 0.54, d: 0.3, ry: -0.03, tint: '#dec5a8' },
  ];

  for (const b of heroBlocks) {
    const t = b.y / BODY_H;
    const wallHalfD = (BASE_D + (TOP_D - BASE_D) * t) * 0.5;
    const stone = createBeveledStone(b.w, b.h, b.d, 0.07);
    stone.rotateY(b.ry);
    stone.translate(b.x, b.y, b.zSign * (wallHalfD - 0.06));
    applyVertexColor(stone, new THREE.Color(variant === 'neutral' ? b.tint : '#dcdcdc'));
    capParts.push(stone);
  }

  const capTex = buildCapTextures(palette, texSize, anisotropy);
  const capMat = new THREE.MeshStandardMaterial({
    name: 'stone_cap',
    map: capTex.map,
    bumpMap: capTex.bumpMap,
    bumpScale: 0.07,
    roughness: 0.86,
    metalness: 0.05,
    vertexColors: true,
    wireframe,
  });

  const capMesh = new THREE.Mesh(finalizeMerged(capParts, true), capMat);
  capMesh.name = 'stone_cap_merged';
  capMesh.castShadow = castShadow;
  capMesh.receiveShadow = receiveShadow;
  root.add(capMesh);

  // 3. Moss & Grass Tufts (seated snugly along base & horizontal stone shelves)
  const mossParts: THREE.BufferGeometry[] = [];
  const mossPlacements: Array<{ x: number; y: number; zSign: number; rx: number; ry: number; rz: number }> = [
    { x: -1.35, y: 0.14, zSign: 1, rx: 0.44, ry: 0.22, rz: 0.22 },
    { x: -0.25, y: 0.16, zSign: 1, rx: 0.52, ry: 0.25, rz: 0.24 },
    { x: 0.95, y: 0.15, zSign: 1, rx: 0.48, ry: 0.24, rz: 0.22 },
    { x: -1.08, y: 1.3, zSign: 1, rx: 0.34, ry: 0.15, rz: 0.18 },
    { x: 1.18, y: 2.0, zSign: 1, rx: 0.34, ry: 0.14, rz: 0.18 },
    // Back face (-Z)
    { x: -1.05, y: 0.15, zSign: -1, rx: 0.46, ry: 0.23, rz: 0.22 },
    { x: 0.4, y: 0.16, zSign: -1, rx: 0.5, ry: 0.24, rz: 0.24 },
    { x: -0.1, y: 2.48, zSign: -1, rx: 0.32, ry: 0.14, rz: 0.18 },
  ];

  for (const m of mossPlacements) {
    const t = Math.min(1, m.y / BODY_H);
    const wallHalfD = (BASE_D + (TOP_D - BASE_D) * t) * 0.5;
    const tuft = new THREE.IcosahedronGeometry(1, 0);
    tuft.scale(m.rx, m.ry, m.rz);
    tuft.translate(m.x, Math.max(m.ry * 0.65, m.y), m.zSign * (wallHalfD - 0.02));
    mossParts.push(tuft);
  }

  const mossMap = buildMossTexture(palette, texSize, anisotropy);
  const mossMat = new THREE.MeshStandardMaterial({
    name: 'moss_tufts',
    map: mossMap,
    roughness: 0.92,
    metalness: 0.0,
    wireframe,
  });

  const mossMesh = new THREE.Mesh(finalizeMerged(mossParts), mossMat);
  mossMesh.name = 'moss_tufts_merged';
  mossMesh.castShadow = castShadow;
  mossMesh.receiveShadow = receiveShadow;
  root.add(mossMesh);

  // Enforce exact minY = 0 grounding
  const box = new THREE.Box3().setFromObject(root);
  if (Math.abs(box.min.y) > 0.001) {
    root.position.y -= box.min.y;
  }

  return root;
}

export function createWallStoneLookDevLights(mode: 'neutral' | 'grazing' | 'reference' = 'neutral'): THREE.Group {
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

export function createWallStoneEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  return env;
}

export function configureWallStoneRenderer(renderer: THREE.WebGLRenderer): void {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
}
