import {
  DynamicTexture,
  ICanvasRenderingContext,
  Material,
  Mesh,
  MeshBuilder,
  Scene,
  ShaderMaterial,
  ShaderStore,
  Vector3,
} from '@babylonjs/core';
import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { DamageType } from '@zoonexus/shared';

interface FloatingTextPopup {
  active: boolean;
  x: number;
  y: number;
  z: number;
  elapsed: number;
  duration: number;
  line1: string;
  line1Color: readonly [number, number, number];
  line1Scale: number;
  line2: string;
  line2Color: readonly [number, number, number];
  line2Scale: number;
}

const DAMAGE_TYPE_RGB: Record<DamageType, readonly [number, number, number]> = {
  physical: [0.937, 0.267, 0.267], // #ef4444
  magic: [0.753, 0.518, 0.988], // #c084fc
  true: [0.973, 0.98, 0.988], // #f8fafc
};

const GOLD_RGB: readonly [number, number, number] = [0.98, 0.8, 0.082]; // #facc15
const XP_RGB: readonly [number, number, number] = [0.796, 0.835, 0.882]; // #cbd5e1
const MANA_RGB: readonly [number, number, number] = [0.22, 0.741, 0.973]; // #38bdf8

const MAX_POPUPS = 32;
const INITIAL_GLYPH_CAPACITY = 256;
const GLYPHS = '0123456789+!gxp-';
const ATLAS_COLS = 8;
const ATLAS_ROWS = 2;
const CELL_PX = 64;
const ATLAS_W = ATLAS_COLS * CELL_PX;
const ATLAS_H = ATLAS_ROWS * CELL_PX;
const CELL_U = 1 / ATLAS_COLS;
const CELL_V = 1 / ATLAS_ROWS;

const SHADER_NAME = 'hvFloatingTextGlyph';
let shadersRegistered = false;

function ensureFloatingTextShaderRegistered(): void {
  if (shadersRegistered) return;
  shadersRegistered = true;

  ShaderStore.ShadersStore[`${SHADER_NAME}VertexShader`] = `
    precision highp float;
    attribute vec3 position;
    attribute vec2 uv;
    attribute vec4 glyphUv;
    attribute vec4 glyphColor;
    uniform mat4 viewProjection;
    #include<instancesDeclaration>
    varying vec2 vUv;
    varying vec4 vColor;
    void main(void) {
      #include<instancesVertex>
      gl_Position = viewProjection * finalWorld * vec4(position, 1.0);
      vUv = glyphUv.xy + uv * glyphUv.zw;
      vColor = glyphColor;
    }
  `;

  ShaderStore.ShadersStore[`${SHADER_NAME}FragmentShader`] = `
    precision highp float;
    uniform sampler2D atlasSampler;
    varying vec2 vUv;
    varying vec4 vColor;
    void main(void) {
      vec4 tex = texture2D(atlasSampler, vUv);
      float a = tex.a * vColor.a;
      if (a < 0.01) discard;
      gl_FragColor = vec4(tex.rgb * vColor.rgb, a);
    }
  `;
}

interface TextCanvasContext extends ICanvasRenderingContext {
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
}

function isTextCanvasContext(ctx: ICanvasRenderingContext | null | undefined): ctx is TextCanvasContext {
  return ctx != null && 'textAlign' in ctx && 'textBaseline' in ctx;
}

const GLYPH_UV_MAP = new Map<string, readonly [number, number]>();
for (let i = 0; i < GLYPHS.length; i++) {
  const col = i % ATLAS_COLS;
  const row = Math.floor(i / ATLAS_COLS);
  // DynamicTexture defaults to invertY=true, so row 0 (top) sits at v = 0.5..1.0.
  GLYPH_UV_MAP.set(GLYPHS[i]!, [col * CELL_U, (ATLAS_ROWS - 1 - row) * CELL_V]);
}

function bakeGlyphAtlas(scene: Scene): DynamicTexture {
  const texture = new DynamicTexture(
    'floating_text_glyph_atlas',
    { width: ATLAS_W, height: ATLAS_H },
    scene,
    false
  );
  texture.hasAlpha = true;
  const ctx = texture.getContext();
  if (isTextCanvasContext(ctx)) {
    ctx.clearRect(0, 0, ATLAS_W, ATLAS_H);
    ctx.font = 'bold 46px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < GLYPHS.length; i++) {
      const ch = GLYPHS[i]!;
      const col = i % ATLAS_COLS;
      const row = Math.floor(i / ATLAS_COLS);
      const cx = col * CELL_PX + CELL_PX * 0.5;
      const cy = row * CELL_PX + CELL_PX * 0.52;
      ctx.strokeText(ch, cx, cy);
      ctx.fillText(ch, cx, cy);
    }
  }
  texture.update();
  return texture;
}

/**
 * Single-draw-call thin-instanced glyph-atlas floating combat text renderer.
 * Pre-bakes all numeric/combat glyphs once at startup so combat popups perform
 * zero Canvas2D rasterization and zero WebGL texImage2D uploads per frame.
 */
export class FloatingTextRenderer {
  private readonly scene: Scene;
  private readonly popups: FloatingTextPopup[] = [];
  private readonly atlasTexture: DynamicTexture;
  private readonly material: ShaderMaterial;
  private readonly batchMesh: Mesh;
  private matrixBuffer: Float32Array;
  private uvBuffer: Float32Array;
  private colorBuffer: Float32Array;
  private glyphCapacity = INITIAL_GLYPH_CAPACITY;
  private activeGlyphCount = 0;

  constructor(scene: Scene) {
    this.scene = scene;
    ensureFloatingTextShaderRegistered();

    for (let i = 0; i < MAX_POPUPS; i++) {
      this.popups.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        elapsed: 0,
        duration: 1,
        line1: '',
        line1Color: GOLD_RGB,
        line1Scale: 0.45,
        line2: '',
        line2Color: XP_RGB,
        line2Scale: 0.32,
      });
    }

    this.atlasTexture = bakeGlyphAtlas(scene);
    this.material = new ShaderMaterial(
      'floating_text_batch_mat',
      scene,
      { vertex: SHADER_NAME, fragment: SHADER_NAME },
      {
        attributes: ['position', 'uv', 'glyphUv', 'glyphColor'],
        uniforms: ['world', 'viewProjection'],
        samplers: ['atlasSampler'],
        needAlphaBlending: true,
      }
    );
    this.material.setTexture('atlasSampler', this.atlasTexture);
    this.material.backFaceCulling = false;
    this.material.disableDepthWrite = true;
    this.material.transparencyMode = Material.MATERIAL_ALPHABLEND;

    this.batchMesh = MeshBuilder.CreatePlane('floating_text_batch', { width: 1, height: 1 }, scene);
    this.batchMesh.material = this.material;
    this.batchMesh.isPickable = false;
    this.batchMesh.renderingGroupId = 2;
    this.batchMesh.alwaysSelectAsActiveMesh = true;
    this.batchMesh.doNotSyncBoundingInfo = true;

    this.matrixBuffer = new Float32Array(this.glyphCapacity * 16);
    this.uvBuffer = new Float32Array(this.glyphCapacity * 4);
    this.colorBuffer = new Float32Array(this.glyphCapacity * 4);
    this.batchMesh.thinInstanceSetBuffer('matrix', this.matrixBuffer, 16, false);
    this.batchMesh.thinInstanceSetBuffer('glyphUv', this.uvBuffer, 4, false);
    this.batchMesh.thinInstanceSetBuffer('glyphColor', this.colorBuffer, 4, false);
    // Keep 1 dummy disabled thin instance at load time so prewarmSceneShaders compiles the
    // THIN_INSTANCES permutation before freezeMaterials(); update() resets count to 0 when idle.
    this.batchMesh.thinInstanceCount = 1;
    this.batchMesh.setEnabled(false);
  }

  public freezeMaterials(): void {
    if (!this.material.isFrozen) {
      this.material.freeze();
    }
  }

  private ensureGlyphCapacity(needed: number): void {
    if (needed <= this.glyphCapacity) return;
    this.glyphCapacity = Math.max(needed, this.glyphCapacity * 2);
    this.matrixBuffer = new Float32Array(this.glyphCapacity * 16);
    this.uvBuffer = new Float32Array(this.glyphCapacity * 4);
    this.colorBuffer = new Float32Array(this.glyphCapacity * 4);
    this.batchMesh.thinInstanceSetBuffer('matrix', this.matrixBuffer, 16, false);
    this.batchMesh.thinInstanceSetBuffer('glyphUv', this.uvBuffer, 4, false);
    this.batchMesh.thinInstanceSetBuffer('glyphColor', this.colorBuffer, 4, false);
  }

  private acquirePopup(): FloatingTextPopup {
    for (let i = 0; i < this.popups.length; i++) {
      const p = this.popups[i]!;
      if (!p.active) return p;
    }
    let oldest = this.popups[0]!;
    for (let i = 1; i < this.popups.length; i++) {
      const candidate = this.popups[i]!;
      if (candidate.elapsed > oldest.elapsed) {
        oldest = candidate;
      }
    }
    return oldest;
  }

  public spawn(position: Vector3, gold?: number, xp?: number): void {
    if (this.scene.isDisposed || (gold === undefined && xp === undefined)) return;
    const slot = this.acquirePopup();
    slot.active = true;
    slot.x = position.x;
    slot.y = position.y + 1.8;
    slot.z = position.z;
    slot.elapsed = 0;
    slot.duration = 1.6;

    if (gold !== undefined && xp !== undefined) {
      slot.line1 = `+${gold}g`;
      slot.line1Color = GOLD_RGB;
      slot.line1Scale = 0.44;
      slot.line2 = `+${xp} xp`;
      slot.line2Color = XP_RGB;
      slot.line2Scale = 0.3;
    } else if (gold !== undefined) {
      slot.line1 = `+${gold}g`;
      slot.line1Color = GOLD_RGB;
      slot.line1Scale = 0.48;
      slot.line2 = '';
    } else {
      slot.line1 = `+${xp} xp`;
      slot.line1Color = XP_RGB;
      slot.line1Scale = 0.36;
      slot.line2 = '';
    }
  }

  public spawnDamage(
    position: Vector3,
    amount: number,
    damageType: DamageType,
    isCritical?: boolean
  ): void {
    if (this.scene.isDisposed || amount < 1) return;
    const slot = this.acquirePopup();
    slot.active = true;
    slot.x = position.x + (Math.random() - 0.5) * 0.9;
    slot.y = position.y + 1.9 + Math.random() * 0.35;
    slot.z = position.z + (Math.random() - 0.5) * 0.9;
    slot.elapsed = 0;
    slot.duration = 1.1;
    slot.line1 = isCritical ? `${amount}!` : `${amount}`;
    slot.line1Color = DAMAGE_TYPE_RGB[damageType];
    slot.line1Scale = isCritical ? 0.56 : 0.46;
    slot.line2 = '';
  }

  public spawnMana(position: Vector3, amount: number): void {
    if (this.scene.isDisposed || amount < 1) return;
    const slot = this.acquirePopup();
    slot.active = true;
    slot.x = position.x;
    slot.y = position.y + 2.0;
    slot.z = position.z;
    slot.elapsed = 0;
    slot.duration = 1.2;
    slot.line1 = `+${Math.round(amount)}`;
    slot.line1Color = MANA_RGB;
    slot.line1Scale = 0.44;
    slot.line2 = '';
  }

  public update(dt: number): void {
    if (this.scene.isDisposed) return;

    let neededGlyphs = 0;
    for (let i = 0; i < this.popups.length; i++) {
      const slot = this.popups[i]!;
      if (!slot.active) continue;
      slot.elapsed += dt;
      slot.y += 1.2 * dt;
      if (slot.elapsed >= slot.duration) {
        slot.active = false;
        continue;
      }
      neededGlyphs += slot.line1.length + slot.line2.length;
    }

    if (neededGlyphs === 0) {
      if (this.activeGlyphCount !== 0) {
        this.activeGlyphCount = 0;
        this.batchMesh.thinInstanceCount = 0;
        if (this.batchMesh.isEnabled()) this.batchMesh.setEnabled(false);
      }
      return;
    }

    this.ensureGlyphCapacity(neededGlyphs);

    const camera = this.scene.activeCamera;
    let rx = 1, ry = 0, rz = 0;
    let ux = 0, uy = 1, uz = 0;
    let fx = 0, fy = 0, fz = 1;
    if (camera) {
      const vm = camera.getViewMatrix().m;
      rx = vm[0]!; ry = vm[4]!; rz = vm[8]!;
      ux = vm[1]!; uy = vm[5]!; uz = vm[9]!;
      fx = vm[2]!; fy = vm[6]!; fz = vm[10]!;
    }

    const matBuf = this.matrixBuffer;
    const uvBuf = this.uvBuffer;
    const colBuf = this.colorBuffer;
    let glyphIdx = 0;

    const emitLine = (
      text: string,
      cx: number,
      cy: number,
      cz: number,
      scale: number,
      rgb: readonly [number, number, number],
      alpha: number
    ) => {
      const len = text.length;
      if (len === 0) return;
      const advance = scale * 0.56;
      const startOffset = -((len - 1) * advance) * 0.5;
      for (let c = 0; c < len; c++) {
        const ch = text[c]!;
        if (ch === ' ') continue;
        const uvOrigin = GLYPH_UV_MAP.get(ch);
        if (!uvOrigin) continue;

        const horiz = startOffset + c * advance;
        const px = cx + rx * horiz;
        const py = cy + ry * horiz;
        const pz = cz + rz * horiz;

        const mOff = glyphIdx * 16;
        matBuf[mOff] = rx * scale;      matBuf[mOff + 1] = ry * scale;  matBuf[mOff + 2] = rz * scale;  matBuf[mOff + 3] = 0;
        matBuf[mOff + 4] = ux * scale;  matBuf[mOff + 5] = uy * scale;  matBuf[mOff + 6] = uz * scale;  matBuf[mOff + 7] = 0;
        matBuf[mOff + 8] = fx;          matBuf[mOff + 9] = fy;          matBuf[mOff + 10] = fz;         matBuf[mOff + 11] = 0;
        matBuf[mOff + 12] = px;         matBuf[mOff + 13] = py;         matBuf[mOff + 14] = pz;         matBuf[mOff + 15] = 1;

        const uOff = glyphIdx * 4;
        uvBuf[uOff] = uvOrigin[0];
        uvBuf[uOff + 1] = uvOrigin[1];
        uvBuf[uOff + 2] = CELL_U;
        uvBuf[uOff + 3] = CELL_V;

        colBuf[uOff] = rgb[0];
        colBuf[uOff + 1] = rgb[1];
        colBuf[uOff + 2] = rgb[2];
        colBuf[uOff + 3] = alpha;

        glyphIdx++;
      }
    };

    for (let i = 0; i < this.popups.length; i++) {
      const slot = this.popups[i]!;
      if (!slot.active) continue;
      const fadeStart = slot.duration * 0.4;
      const alpha =
        slot.elapsed > fadeStart
          ? Math.max(0, Math.min(1, (slot.duration - slot.elapsed) / (slot.duration - fadeStart)))
          : 1.0;

      if (slot.line2.length > 0) {
        const topOff = 0.24;
        const botOff = -0.18;
        emitLine(
          slot.line1,
          slot.x + ux * topOff,
          slot.y + uy * topOff,
          slot.z + uz * topOff,
          slot.line1Scale,
          slot.line1Color,
          alpha
        );
        emitLine(
          slot.line2,
          slot.x + ux * botOff,
          slot.y + uy * botOff,
          slot.z + uz * botOff,
          slot.line2Scale,
          slot.line2Color,
          alpha
        );
      } else {
        emitLine(slot.line1, slot.x, slot.y, slot.z, slot.line1Scale, slot.line1Color, alpha);
      }
    }

    this.activeGlyphCount = glyphIdx;
    this.batchMesh.thinInstanceCount = glyphIdx;
    if (glyphIdx > 0) {
      this.batchMesh.thinInstanceBufferUpdated('matrix');
      this.batchMesh.thinInstanceBufferUpdated('glyphUv');
      this.batchMesh.thinInstanceBufferUpdated('glyphColor');
      if (!this.batchMesh.isEnabled()) this.batchMesh.setEnabled(true);
    } else if (this.batchMesh.isEnabled()) {
      this.batchMesh.setEnabled(false);
    }
  }

  public dispose(): void {
    for (const slot of this.popups) {
      slot.active = false;
    }
    this.activeGlyphCount = 0;
    this.batchMesh.dispose(false, false);
    this.material.dispose(true, false);
    this.atlasTexture.dispose();
  }
}
