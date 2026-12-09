import * as THREE from 'three';
import { atlasKey, atlasSize } from './kikicha.geometry';
import type { AtlasPlacement, KikichaAtlas, Point, Region, Surface } from './kikicha.geometry';

type View = 'front' | 'side' | 'back';
type Color = [r: number, g: number, b: number];
type Reference = { pixels: ImageData; diffuse: ImageData };
type Images = Record<View, Reference>;

const margin = 5;
const palette: Record<Region, Color> = {
  face: [219, 208, 227],
  neck: [202, 186, 206],
  crown: [35, 37, 55],
  mane: [33, 34, 48],
  lock: [35, 36, 52],
  ear: [39, 39, 54],
  bodice: [45, 43, 51],
  corset: [52, 44, 53],
  sleeve: [47, 46, 55],
  hand: [214, 199, 222],
  skirt: [42, 41, 50],
  tights: [65, 51, 62],
  boot: [43, 41, 49],
  tail: [34, 35, 51],
  gem: [133, 29, 211],
};

function canvas2d(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Kikicha atlas requires a 2D canvas');
  return context;
}

async function loadReference(url: string): Promise<Reference> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const { naturalWidth: w, naturalHeight: h } = image;
  if (w !== 2400 || h !== 1792) throw new Error('Expected Kikicha’s 2400 × 1792 turnaround artwork');
  const original = canvas2d(w, h);
  original.drawImage(image, 0, 0);
  const diffuse = canvas2d(w, h);
  // Estimate broad illumination while preserving line art, embroideries and color boundaries.
  diffuse.filter = 'blur(22px)';
  diffuse.drawImage(image, 0, 0);
  return { pixels: original.getImageData(0, 0, w, h), diffuse: diffuse.getImageData(0, 0, w, h) };
}

function pack(surfaces: Surface[]): Map<string, AtlasPlacement> {
  const free: AtlasPlacement[] = [[0, 0, atlasSize, atlasSize]];
  const placed = new Map<string, AtlasPlacement>();
  const patches = surfaces.filter((surface) => !surface.mirrorTexture)
    .sort((a, b) => Math.max(...b.patch) - Math.max(...a.patch));
  for (const surface of patches) {
    const [w, h] = surface.patch;
    const width = w + 2 * margin;
    const height = h + 2 * margin;
    const candidates = free.filter(([, , rw, rh]) => rw >= width && rh >= height);
    candidates.sort((a, b) => a[2] * a[3] - b[2] * b[3]);
    const slot = candidates[0];
    if (!slot) throw new Error('Atlas is full while placing ' + surface.name);
    const [x, y, rw, rh] = slot;
    free.splice(free.indexOf(slot), 1);
    if (rw - width > rh - height) {
      free.push([x + width, y, rw - width, rh], [x, y + height, width, rh - height]);
    } else {
      free.push([x + width, y, rw - width, height], [x, y + height, rw, rh - height]);
    }
    placed.set(surface.name, [x + margin, y + margin, w, h]);
  }
  return placed;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);
const luminance = (r: number, g: number, b: number) => r * 0.24 + g * 0.66 + b * 0.10;

function colorAt(image: ImageData, x: number, y: number): Color {
  const xx = clamp(Math.floor(x), 0, image.width - 2);
  const yy = clamp(Math.floor(y), 0, image.height - 2);
  const tx = clamp(x - xx, 0, 1);
  const ty = clamp(y - yy, 0, 1);
  const offset = 4 * (yy * image.width + xx);
  const bottom = offset + 4 * image.width;
  return [0, 1, 2].map((c) => THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(image.data[offset + c], image.data[offset + c + 4], tx),
    THREE.MathUtils.lerp(image.data[bottom + c], image.data[bottom + c + 4], tx), ty,
  )) as Color;
}

function faceHalfWidth(y: number): number {
  if (y < 195 || y > 363) return 0;
  if (y < 238) return 31 + (y - 195) * 0.95;
  if (y < 291) return 64;
  return Math.sqrt(Math.max(0, 1 - ((y - 291) / 73) ** 2)) * 62;
}

function skinScore(c: Color): number {
  return THREE.MathUtils.smoothstep(luminance(...c), 72, 136)
    * (c[2] >= c[1] - 4 ? 1 : 0.35);
}

function reliability(surface: Surface, view: View, p: Point, sx: number, sy: number, color: Color): number {
  const [x, y] = p;
  const inside = 1 - THREE.MathUtils.smoothstep(luminance(...color), 112, 172);
  const region = surface.region;
  if (region === 'face') {
    if (view === 'back') return 0;
    if (view === 'front') {
      const width = faceHalfWidth(sy);
      return THREE.MathUtils.smoothstep(width - Math.abs(x), -4, 5);
    }
    if (sx <= 1075 || sx >= 1175 || y <= 210 || y >= 368) return 0;
    const ink = (y >= 238 && y <= 276 && sx < 1144) || (y >= 313 && y < 338 && sx < 1114);
    return ink && luminance(...color) < 152 ? 0.70 : skinScore(color);
  }
  if (region === 'neck') {
    if (view === 'front') return Math.abs(x) < 46 && sy >= 361 ? 1 : 0;
    if (view === 'side') return sx > 1105 && sx < 1157 && sy > 363 ? 0.52 : 0;
    return 0;
  }
  if (region === 'hand') {
    if (view === 'side') return 0;
    return skinScore(color);
  }
  if (region === 'gem') {
    return view === 'front' && color[2] > color[1] * 1.3 ? 1 : 0;
  }
  if (region === 'bodice') {
    if (view === 'back') return 0;
    if (view === 'front' && (Math.abs(x) < 93 || y > 485)) return 1 - THREE.MathUtils.smoothstep(luminance(...color), 234, 251);
    return Math.abs(x) < 114 && sx < 1175 ? inside : inside * 0.25;
  }
  if (region === 'corset') {
    if (view === 'back' && y < 674) return 0;
    return luminance(...color) < 185 ? 1 : 0;
  }
  if (region === 'sleeve') {
    if (view === 'side') return 0;
    return luminance(...color) < 161 ? 1 : 0;
  }
  if (region === 'boot') return luminance(...color) < 167 ? 1 : 0;
  if (region === 'tail') {
    if (view === 'front' && (x > -137 || sy < 1103)) return 0;
    if (view === 'back' && (sy < 781 || Math.abs(x) < 13)) return 0;
    return inside * (color[2] >= color[0] * 0.98 ? 1 : 0.12);
  }
  if (region === 'crown' || region === 'mane' || region === 'lock') {
    if (view === 'front' && region === 'mane' && Math.abs(x) < 118 && y > 192) return 0;
    if (view === 'side' && sx < 1165 && sy >= 205 && sy < 478) return 0;
    if (view === 'side' && sy > 393 && sy < 552 && sx < 1292) return 0;
    return inside * (color[2] > color[0] + 1 ? 1 : 0.07);
  }
  return inside;
}

function surfaceColor(
  surface: Surface, images: Images, p: Point, n: Point, u: number, v: number,
): Color {
  const [x, y, z] = p;
  const [nx, ny, nz] = n;
  const { region } = surface;
  let gain = 1 + 0.05 * Math.cos(61 * u) * Math.sin(9 * v);
  if (region === 'lock' || region === 'tail') {
    gain *= 1 + 0.15 * Math.cos(37 * u + 2 * v) + 0.09 * Math.cos(71 * u - v);
  }
  if (region === 'skirt') gain *= 0.87 + 0.18 * (0.5 + 0.5 * Math.cos(107 * u + 1.4 * v));
  const fallback = palette[region].map((c) => c * gain) as Color;
  const frontal = Math.abs(nz);
  // Strong camera preference at the face and sleeves preserves fine linework.
  const anglePower = region === 'face' || region === 'sleeve' ? 5 : 3.1;
  const faceWeight = region === 'face' ? Math.max(nz, 0) ** 1.55 * 2.5 : 1;
  const sideWeight = ['bodice', 'skirt', 'mane', 'lock'].includes(region) ? 0.30 : 1;
  const top = Math.abs(ny);
  let backY = y;
  let sideY = y;
  if (region === 'skirt' && surface.accent === 'bottom') {
    backY += Math.max(-nz, 0) * v * 22;
    sideY -= Math.max(0, -z - 40) * 0.17 * v;
  }
  const views: [View, number, number, number][] = [
    [nz >= 0 ? 'front' : 'back', 1200 + Math.sign(nz) * x, nz >= 0 ? y : backY,
      frontal ** anglePower * faceWeight],
    ['side', 1200 - z, sideY, Math.abs(nx) ** anglePower * sideWeight],
  ];
  const fill = region === 'face' && nz > 0.23 ? 0.016 : 0.05 + 0.18 * top ** 2;
  const result = fallback.map((c) => c * fill) as Color;
  let total = fill;
  for (const [view, px, py, direction] of views) {
    if (direction < 0.002) continue;
    const image = images[view];
    const original = colorAt(image.pixels, px, py);
    const use = reliability(surface, view, p, px, py, original);
    if (use <= 0) continue;
    const local = luminance(...colorAt(image.diffuse, px, py));
    const base = luminance(...palette[region]);
    // A conservative luminance-only correction leaves ink and hue separation intact.
    const recovery = clamp(1 + 0.17 * (base - local) / Math.max(base, 45), 0.91, 1.12);
    const weight = direction * use;
    for (let c = 0; c < 3; c++) result[c] += original[c] * recovery * weight;
    total += weight;
  }
  if (region === 'hand' && surface.name.startsWith('Fingers')) {
    const fingerU = (u * 5) % 1;
    const nail = ((fingerU - 0.245) / 0.145) ** 2 + ((v - 0.93) / 0.122) ** 2;
    const blend = 0.92 * (1 - THREE.MathUtils.smoothstep(nail, 0.72, 1.25));
    return result.map((c, channel) => THREE.MathUtils.lerp(c / total, [24, 18, 29][channel], blend)) as Color;
  }
  return result.map((c) => c / total) as Color;
}

function rasterize(surface: Surface, images: Images, w: number, h: number): ImageData {
  const image = new ImageData(w, h);
  const uv = surface.geometry.getAttribute('uv');
  const position = surface.geometry.getAttribute('position');
  const normal = surface.geometry.getAttribute('normal');
  const indices = surface.geometry.getIndex()!;
  for (let face = 0; face < indices.count; face += 3) {
    const ia = indices.getX(face);
    const ib = indices.getX(face + 1);
    const ic = indices.getX(face + 2);
    const ax = uv.getX(ia) * w;
    const ay = uv.getY(ia) * h;
    const bx = uv.getX(ib) * w;
    const by = uv.getY(ib) * h;
    const cx = uv.getX(ic) * w;
    const cy = uv.getY(ic) * h;
    const denominator = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(denominator) < 0.001) continue;
    const maxX = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)));
    const maxY = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= maxY; y++) {
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= maxX; x++) {
        const a = ((by - cy) * (x + 0.5 - cx) + (cx - bx) * (y + 0.5 - cy)) / denominator;
        const b = ((cy - ay) * (x + 0.5 - cx) + (ax - cx) * (y + 0.5 - cy)) / denominator;
        const c = 1 - a - b;
        if (a < -0.00001 || b < -0.00001 || c < -0.00001) continue;
        const interpolate = (attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Point => [
          a * attribute.getX(ia) + b * attribute.getX(ib) + c * attribute.getX(ic),
          a * attribute.getY(ia) + b * attribute.getY(ib) + c * attribute.getY(ic),
          a * attribute.getZ(ia) + b * attribute.getZ(ib) + c * attribute.getZ(ic),
        ];
        const n = interpolate(normal);
        const len = Math.hypot(...n) || 1;
        const rgb = surfaceColor(surface, images, interpolate(position),
          [n[0] / len, n[1] / len, n[2] / len], x / w, y / h);
        const i = 4 * (y * w + x);
        image.data.set([...rgb, 255], i);
      }
    }
  }
  return image;
}

function pad(context: CanvasRenderingContext2D, image: ImageData, placement: AtlasPlacement): void {
  const [x, y, w, h] = placement;
  const padded = context.createImageData(w + 2 * margin, h + 2 * margin);
  for (let row = 0; row < padded.height; row++) {
    for (let column = 0; column < padded.width; column++) {
      const start = 4 * (clamp(row - margin, 0, h - 1) * w + clamp(column - margin, 0, w - 1));
      padded.data.set(image.data.subarray(start, start + 4), 4 * (row * padded.width + column));
    }
  }
  context.putImageData(padded, x - margin, y - margin);
}

/** Bake the three authored turnaround views to glTF-compatible sRGB UVs. */
export async function bakeKikichaAtlas(
  surfaces: Surface[], url: (view: View) => string,
): Promise<KikichaAtlas> {
  const [front, side, back] = await Promise.all(
    (['front', 'side', 'back'] as const).map((view) => loadReference(url(view))),
  );
  const images = { front, side, back };
  const placements = pack(surfaces);
  const context = canvas2d(atlasSize, atlasSize);
  context.fillStyle = '#292631';
  context.fillRect(0, 0, atlasSize, atlasSize);
  for (const surface of surfaces) {
    if (surface.mirrorTexture) continue;
    const placement = placements.get(atlasKey(surface))!;
    const image = rasterize(surface, images, placement[2], placement[3]);
    pad(context, image, placement);
  }
  const texture = new THREE.CanvasTexture(context.canvas);
  texture.name = 'Kikicha | baked base color';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { texture, placements };
}

