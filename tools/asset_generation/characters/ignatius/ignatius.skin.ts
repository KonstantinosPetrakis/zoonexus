import { BufferGeometry, CanvasTexture, MathUtils, SRGBColorSpace } from 'three';
import { yGround } from './ignatius.geometry';

export type SkinSurface = {
  geometry: BufferGeometry;
  rows: number;
  columns: number;
  kind: 'torso' | 'arm';
};

const sourceCrop = { left: 200, top: 130, width: 450, height: 201, center: 425 };
const atlasWidth = 1024;
const atlasHeight = 512;
const padding = 4;
const layout = [[0, 512], [512, 256], [768, 256]] as const;
const baseSkin = [173, 124, 99] as const;

function canvas(width: number, height: number) {
  const image = document.createElement('canvas');
  image.width = width;
  image.height = height;
  const context = image.getContext('2d');
  if (!context) throw new Error('Ignatius skin projection requires a 2D canvas');
  return { image, context };
}

async function loadSkinReference() {
  const image = new Image();
  image.src = new URL('./ignatius_skin_source.png', import.meta.url).href;
  await image.decode();
  const { width, height } = image;
  const { context } = canvas(width, height);
  context.drawImage(image, 0, 0);
  return { data: context.getImageData(0, 0, width, height).data, width, height: height / 2 };
}

type SkinReference = Awaited<ReturnType<typeof loadSkinReference>>;
type SkinSample = { channels: readonly number[]; alpha: number };
const emptySample: SkinSample = { channels: baseSkin, alpha: 0 };

function referencePixel(source: SkinReference, x: number, y: number, side: 'front' | 'back'): SkinSample {
  const sx = Math.round((sourceCrop.center + (side === 'front' ? x : -x) - sourceCrop.left) *
    (source.width - 1) / sourceCrop.width);
  const sy = Math.round((y - sourceCrop.top) * (source.height - 1) / sourceCrop.height);
  if (sx < 0 || sx >= source.width || sy < 0 || sy >= source.height) return emptySample;
  const offset = 4 * (sx + (sy + (side === 'back' ? source.height : 0)) * source.width);
  const [r, g, b, a] = source.data.subarray(offset, offset + 4);
  // The hand-cut alpha removes pelt and straps. This feather rejects stray cool armor pixels at edges.
  const warm = MathUtils.smoothstep(r - b, 13, 30) * MathUtils.smoothstep(r - g, 4, 17);
  return { channels: [r, g, b], alpha: warm * a / 255 };
}

function sampleSurface(surface: SkinSurface, u: number, t: number) {
  const { geometry, rows, columns } = surface;
  const values = geometry.getAttribute('position');
  const row = Math.min(rows - 1, Math.floor(t * rows));
  const col = Math.min(columns - 1, Math.floor(u * columns));
  const a = row * (columns + 1) + col;
  const b = a + columns + 1;
  const rowFraction = t * rows - row;
  const columnFraction = u * columns - col;
  const x = MathUtils.lerp(MathUtils.lerp(values.getX(a), values.getX(a + 1), columnFraction),
    MathUtils.lerp(values.getX(b), values.getX(b + 1), columnFraction), rowFraction);
  const y = MathUtils.lerp(MathUtils.lerp(values.getY(a), values.getY(a + 1), columnFraction),
    MathUtils.lerp(values.getY(b), values.getY(b + 1), columnFraction), rowFraction);
  return { x, y: yGround - y };
}

function paintRegion({
  surface, reference, target, left, width,
}: {
  surface: SkinSurface; reference: SkinReference; target: ImageData; left: number; width: number;
}) {
  const chartWidth = width - 2 * padding - 1;
  const chartHeight = atlasHeight - 2 * padding - 1;
  for (let row = 0; row < atlasHeight; row++) {
    const t = 1 - MathUtils.clamp((row - padding) / chartHeight, 0, 1);
    for (let col = 0; col < width; col++) {
      const u = MathUtils.clamp((col - padding) / chartWidth, 0, 1);
      const phase = u * Math.PI * 2;
      const direction = surface.kind === 'torso' ? Math.cos(phase) : Math.sin(phase);
      const side = direction >= 0 ? 'front' : 'back';
      const { x, y } = sampleSurface(surface, u, t);
      const visible = MathUtils.smoothstep(Math.abs(direction), 0.30, 0.83);
      const dorsal = side === 'back' ? 0.94 : 1;
      const primary = visible > 0 ? referencePixel(reference, x, y, side) : emptySample;
      const paired = visible > 0 && primary.alpha < 0.996 ? referencePixel(reference, -x, y, side) : emptySample;
      const mirror = (1 - primary.alpha) * paired.alpha * 0.78;
      const offset = 4 * (row * atlasWidth + col + left);
      for (let channel = 0; channel < 3; channel++) {
        const neutral = baseSkin[channel] * (0.945 + Math.abs(direction) * 0.055) * dorsal;
        const direct = visible * primary.alpha * 0.93;
        const reflection = visible * mirror * 0.88;
        target.data[offset + channel] = neutral * (1 - direct - reflection) +
          primary.channels[channel] * direct + paired.channels[channel] * reflection;
      }
      target.data[offset + 3] = 255;
    }
  }
  const uv = surface.geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (left + padding + 0.5 + uv.getX(i) * chartWidth) / atlasWidth,
      (padding + 0.5 + uv.getY(i) * chartHeight) / atlasHeight);
  }
  uv.needsUpdate = true;
}

export async function bakeIgnatiusSkin(surfaces: readonly [SkinSurface, SkinSurface, SkinSurface]) {
  const reference = await loadSkinReference();
  const { image, context } = canvas(atlasWidth, atlasHeight);
  const target = context.createImageData(atlasWidth, atlasHeight);
  for (const [i, surface] of surfaces.entries()) {
    const [left, width] = layout[i];
    paintRegion({ surface, reference, target, left, width });
  }
  context.putImageData(target, 0, 0);
  const texture = new CanvasTexture(image);
  texture.name = 'ignatius_body_albedo';
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
