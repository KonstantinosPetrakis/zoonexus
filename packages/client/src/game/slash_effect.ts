import {
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Scene,
  ShaderMaterial,
  ShaderStore,
} from '@babylonjs/core';
import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';

interface ActiveSlash {
  slashX: number;
  slashY: number;
  slashZ: number;
  sparkX: number;
  sparkY: number;
  sparkZ: number;
  createdAt: number;
  duration: number;
  initialRotationY: number;
  sweepAngle: number;
  baseScale: number;
  planeSize: number;
  sparkDiameter: number;
  r: number;
  g: number;
  b: number;
}

const SLASH_SHADER_NAME = 'hvSlashBatch';
const SPARK_SHADER_NAME = 'hvSparkBatch';
let slashShadersRegistered = false;

function ensureSlashShadersRegistered(): void {
  if (slashShadersRegistered) return;
  slashShadersRegistered = true;

  ShaderStore.ShadersStore[`${SLASH_SHADER_NAME}VertexShader`] = `
    precision highp float;
    attribute vec3 position;
    attribute vec2 uv;
    attribute vec4 slashColor;
    uniform mat4 viewProjection;
    #include<instancesDeclaration>
    varying vec2 vUV;
    varying vec4 vColor;
    void main(void) {
      #include<instancesVertex>
      gl_Position = viewProjection * finalWorld * vec4(position, 1.0);
      vUV = uv;
      vColor = slashColor;
    }
  `;

  ShaderStore.ShadersStore[`${SLASH_SHADER_NAME}FragmentShader`] = `
    precision highp float;
    uniform sampler2D slashTex;
    varying vec2 vUV;
    varying vec4 vColor;
    void main(void) {
      vec4 tex = texture2D(slashTex, vUV);
      float alpha = tex.a * vColor.a;
      if (alpha < 0.01) discard;
      gl_FragColor = vec4(mix(vColor.rgb, vec3(1.0), tex.r * 0.45), alpha);
    }
  `;

  ShaderStore.ShadersStore[`${SPARK_SHADER_NAME}VertexShader`] = `
    precision highp float;
    attribute vec3 position;
    attribute vec4 sparkColor;
    uniform mat4 viewProjection;
    #include<instancesDeclaration>
    varying vec4 vColor;
    void main(void) {
      #include<instancesVertex>
      gl_Position = viewProjection * finalWorld * vec4(position, 1.0);
      vColor = sparkColor;
    }
  `;

  ShaderStore.ShadersStore[`${SPARK_SHADER_NAME}FragmentShader`] = `
    precision highp float;
    varying vec4 vColor;
    void main(void) {
      gl_FragColor = vColor;
    }
  `;
}

const COS_TILT_X = Math.cos(Math.PI * 0.45);
const SIN_TILT_X = Math.sin(Math.PI * 0.45);

/**
 * Writes a column-major world matrix for rotationY(ry) * rotationX(0.45*PI) * scale(s) + translation(tx, ty, tz)
 * matching Babylon's Euler XYZ order for plane.rotation.x = Math.PI * 0.45, plane.rotation.y = ry.
 */
function writeSlashMatrix(
  buf: Float32Array,
  index: number,
  ry: number,
  s: number,
  tx: number,
  ty: number,
  tz: number
): void {
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const o = index * 16;
  // Babylon Euler rotation matrix = Ry * Rx (since rz = 0):
  // col0 = (cy, 0, -sy) * s
  // col1 = (sy * sx, cx, cy * sx) * s
  // col2 = (sy * cx, -sx, cy * cx) * s
  buf[o] = cy * s;
  buf[o + 1] = 0;
  buf[o + 2] = -sy * s;
  buf[o + 3] = 0;
  buf[o + 4] = sy * SIN_TILT_X * s;
  buf[o + 5] = COS_TILT_X * s;
  buf[o + 6] = cy * SIN_TILT_X * s;
  buf[o + 7] = 0;
  buf[o + 8] = sy * COS_TILT_X * s;
  buf[o + 9] = -SIN_TILT_X * s;
  buf[o + 10] = cy * COS_TILT_X * s;
  buf[o + 11] = 0;
  buf[o + 12] = tx;
  buf[o + 13] = ty;
  buf[o + 14] = tz;
  buf[o + 15] = 1;
}

function writeSparkMatrix(
  buf: Float32Array,
  index: number,
  s: number,
  tx: number,
  ty: number,
  tz: number
): void {
  const o = index * 16;
  buf[o] = s;
  buf[o + 1] = 0;
  buf[o + 2] = 0;
  buf[o + 3] = 0;
  buf[o + 4] = 0;
  buf[o + 5] = s;
  buf[o + 6] = 0;
  buf[o + 7] = 0;
  buf[o + 8] = 0;
  buf[o + 9] = 0;
  buf[o + 10] = s;
  buf[o + 11] = 0;
  buf[o + 12] = tx;
  buf[o + 13] = ty;
  buf[o + 14] = tz;
  buf[o + 15] = 1;
}

function createSlashTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const dynamicTexture = new DynamicTexture('white_slash_tex', size, scene, true);
  dynamicTexture.hasAlpha = true;
  const ctx = dynamicTexture.getContext();
  if (typeof CanvasRenderingContext2D !== 'undefined' && ctx instanceof CanvasRenderingContext2D) {
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;
    const cy = size / 2;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 18;

    const grad = ctx.createRadialGradient(0, -10, 10, 0, 0, 110);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.92)');
    grad.addColorStop(0.8, 'rgba(235, 235, 235, 0.72)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 100, -Math.PI * 0.85, -Math.PI * 0.15, false);
    ctx.quadraticCurveTo(0, -35, -100 * Math.cos(-Math.PI * 0.85), 100 * Math.sin(-Math.PI * 0.85));
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.arc(0, 0, 95, -Math.PI * 0.75, -Math.PI * 0.25, false);
    ctx.stroke();

    ctx.restore();
  }
  dynamicTexture.update();
  return dynamicTexture;
}

/**
 * Renders all melee slash arcs and impact sparks across two thin-instanced batches
 * (2 draw calls total regardless of minion wave clash density).
 */
export class SlashEffectSystem {
  private readonly scene: Scene;
  private readonly slashTexture: DynamicTexture;
  private readonly slashMat: ShaderMaterial;
  private readonly sparkMat: ShaderMaterial;
  private readonly slashMesh: Mesh;
  private readonly sparkMesh: Mesh;
  private slashMatrixBuf: Float32Array;
  private slashColorBuf: Float32Array;
  private sparkMatrixBuf: Float32Array;
  private sparkColorBuf: Float32Array;
  private capacity = 64;
  private activeSlashes: ActiveSlash[] = [];

  constructor(scene: Scene) {
    this.scene = scene;
    ensureSlashShadersRegistered();

    this.slashTexture = createSlashTexture(scene);
    this.slashMat = new ShaderMaterial(
      'hv_slash_batch_mat',
      scene,
      { vertex: SLASH_SHADER_NAME, fragment: SLASH_SHADER_NAME },
      {
        attributes: ['position', 'uv', 'slashColor'],
        uniforms: ['world', 'viewProjection'],
        samplers: ['slashTex'],
        needAlphaBlending: true,
      }
    );
    this.slashMat.setTexture('slashTex', this.slashTexture);
    this.slashMat.backFaceCulling = false;
    this.slashMat.disableDepthWrite = true;
    this.slashMat.zOffset = -3;

    this.sparkMat = new ShaderMaterial(
      'hv_spark_batch_mat',
      scene,
      { vertex: SPARK_SHADER_NAME, fragment: SPARK_SHADER_NAME },
      {
        attributes: ['position', 'sparkColor'],
        uniforms: ['world', 'viewProjection'],
        needAlphaBlending: true,
      }
    );
    this.sparkMat.backFaceCulling = true;
    this.sparkMat.disableDepthWrite = true;

    this.slashMatrixBuf = new Float32Array(this.capacity * 16);
    this.slashColorBuf = new Float32Array(this.capacity * 4);
    this.sparkMatrixBuf = new Float32Array(this.capacity * 16);
    this.sparkColorBuf = new Float32Array(this.capacity * 4);

    this.slashMesh = MeshBuilder.CreatePlane('hv_slash_batch', { size: 1 }, scene);
    this.slashMesh.material = this.slashMat;
    this.slashMesh.isPickable = false;
    this.slashMesh.receiveShadows = false;
    this.slashMesh.alwaysSelectAsActiveMesh = true;
    this.slashMesh.doNotSyncBoundingInfo = true;
    this.slashMesh.thinInstanceSetBuffer('matrix', this.slashMatrixBuf, 16, false);
    this.slashMesh.thinInstanceSetBuffer('slashColor', this.slashColorBuf, 4, false);
    // Keep 1 disabled dummy thin instance at construction so prewarmSceneShaders compiles THIN_INSTANCES.
    this.slashMesh.thinInstanceCount = 1;
    this.slashMesh.setEnabled(false);

    this.sparkMesh = MeshBuilder.CreateSphere('hv_spark_batch', { diameter: 1, segments: 6 }, scene);
    this.sparkMesh.material = this.sparkMat;
    this.sparkMesh.isPickable = false;
    this.sparkMesh.receiveShadows = false;
    this.sparkMesh.alwaysSelectAsActiveMesh = true;
    this.sparkMesh.doNotSyncBoundingInfo = true;
    this.sparkMesh.thinInstanceSetBuffer('matrix', this.sparkMatrixBuf, 16, false);
    this.sparkMesh.thinInstanceSetBuffer('sparkColor', this.sparkColorBuf, 4, false);
    this.sparkMesh.thinInstanceCount = 1;
    this.sparkMesh.setEnabled(false);
  }

  public freezeMaterials(): void {
    if (!this.slashMat.isFrozen) this.slashMat.freeze();
    if (!this.sparkMat.isFrozen) this.sparkMat.freeze();
  }

  private ensureCapacity(needed: number): void {
    if (needed <= this.capacity) return;
    this.capacity = Math.max(needed, this.capacity * 2);
    this.slashMatrixBuf = new Float32Array(this.capacity * 16);
    this.slashColorBuf = new Float32Array(this.capacity * 4);
    this.sparkMatrixBuf = new Float32Array(this.capacity * 16);
    this.sparkColorBuf = new Float32Array(this.capacity * 4);
    this.slashMesh.thinInstanceSetBuffer('matrix', this.slashMatrixBuf, 16, false);
    this.slashMesh.thinInstanceSetBuffer('slashColor', this.slashColorBuf, 4, false);
    this.sparkMesh.thinInstanceSetBuffer('matrix', this.sparkMatrixBuf, 16, false);
    this.sparkMesh.thinInstanceSetBuffer('sparkColor', this.sparkColorBuf, 4, false);
  }

  public spawnSlash(
    attackerPos: { x: number; yVisual?: number; z: number },
    targetPos: { x: number; yVisual?: number; z: number },
    team?: 'blue' | 'red' | 'neutral',
    range: number = 1.1
  ): void {
    const dx = targetPos.x - attackerPos.x;
    const dz = targetPos.z - attackerPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) return;

    const dirX = dx / dist;
    const dirZ = dz / dist;
    const forwardAngle = Math.atan2(dx, dz);

    const effectiveRange = Math.max(0.7, range);
    const planeSize = effectiveRange * 1.15;
    const forwardOffset = effectiveRange * 0.45;

    const slashX = attackerPos.x + dirX * forwardOffset;
    const slashZ = attackerPos.z + dirZ * forwardOffset;
    const slashY = (attackerPos.yVisual ?? 0) + Math.min(1.2, Math.max(0.45, effectiveRange * 0.42));
    const sparkY = (targetPos.yVisual ?? 0) + Math.min(1.0, Math.max(0.4, effectiveRange * 0.4));
    const sparkDiameter = Math.min(0.55, Math.max(0.25, effectiveRange * 0.24));

    let r = 0.86;
    let g = 0.9;
    let b = 1.0;
    if (team === 'blue') {
      r = 0.38;
      g = 0.72;
      b = 1.0;
    } else if (team === 'red') {
      r = 1.0;
      g = 0.38;
      b = 0.38;
    }

    this.activeSlashes.push({
      slashX,
      slashY,
      slashZ,
      sparkX: targetPos.x,
      sparkY,
      sparkZ: targetPos.z,
      createdAt: performance.now(),
      duration: 180,
      initialRotationY: forwardAngle,
      sweepAngle: (Math.random() > 0.5 ? 1 : -1) * (Math.PI * 0.22),
      baseScale: 1.15,
      planeSize,
      sparkDiameter,
      r,
      g,
      b,
    });
  }

  public update(): void {
    if (this.scene.isDisposed) return;
    if (this.activeSlashes.length === 0) {
      if (this.slashMesh.isEnabled()) {
        this.slashMesh.thinInstanceCount = 0;
        this.slashMesh.setEnabled(false);
      }
      if (this.sparkMesh.isEnabled()) {
        this.sparkMesh.thinInstanceCount = 0;
        this.sparkMesh.setEnabled(false);
      }
      return;
    }

    const now = performance.now();
    let writeIdx = 0;
    for (let i = 0; i < this.activeSlashes.length; i++) {
      const item = this.activeSlashes[i]!;
      if (now - item.createdAt < item.duration) {
        this.activeSlashes[writeIdx++] = item;
      }
    }
    this.activeSlashes.length = writeIdx;

    if (writeIdx === 0) {
      this.slashMesh.thinInstanceCount = 0;
      this.slashMesh.setEnabled(false);
      this.sparkMesh.thinInstanceCount = 0;
      this.sparkMesh.setEnabled(false);
      return;
    }

    this.ensureCapacity(writeIdx);
    const sMatBuf = this.slashMatrixBuf;
    const sColBuf = this.slashColorBuf;
    const pMatBuf = this.sparkMatrixBuf;
    const pColBuf = this.sparkColorBuf;
    let sparkCount = 0;

    for (let i = 0; i < writeIdx; i++) {
      const item = this.activeSlashes[i]!;
      const t = (now - item.createdAt) / item.duration;
      const scaleEase = 1 - (1 - t) * (1 - t);
      const currentScale = (0.7 + (item.baseScale - 0.7) * scaleEase) * item.planeSize;
      const ry = item.initialRotationY + item.sweepAngle * t;
      const alpha = Math.max(0, 1 - Math.pow(t, 1.5));

      writeSlashMatrix(sMatBuf, i, ry, currentScale, item.slashX, item.slashY, item.slashZ);
      const co = i * 4;
      sColBuf[co] = item.r;
      sColBuf[co + 1] = item.g;
      sColBuf[co + 2] = item.b;
      sColBuf[co + 3] = alpha;

      const sparkAlpha = 1 - t * 1.5;
      if (sparkAlpha > 0.01) {
        const sparkScale = (1 + t * 0.8) * item.sparkDiameter;
        writeSparkMatrix(pMatBuf, sparkCount, sparkScale, item.sparkX, item.sparkY, item.sparkZ);
        const po = sparkCount * 4;
        pColBuf[po] = 1.0;
        pColBuf[po + 1] = 0.94;
        pColBuf[po + 2] = 0.55;
        pColBuf[po + 3] = sparkAlpha;
        sparkCount++;
      }
    }

    this.slashMesh.thinInstanceCount = writeIdx;
    this.slashMesh.thinInstanceBufferUpdated('matrix');
    this.slashMesh.thinInstanceBufferUpdated('slashColor');
    if (!this.slashMesh.isEnabled()) this.slashMesh.setEnabled(true);

    this.sparkMesh.thinInstanceCount = sparkCount;
    if (sparkCount > 0) {
      this.sparkMesh.thinInstanceBufferUpdated('matrix');
      this.sparkMesh.thinInstanceBufferUpdated('sparkColor');
      if (!this.sparkMesh.isEnabled()) this.sparkMesh.setEnabled(true);
    } else if (this.sparkMesh.isEnabled()) {
      this.sparkMesh.setEnabled(false);
    }
  }

  public dispose(): void {
    this.activeSlashes = [];
    this.slashMesh.dispose(false, false);
    this.sparkMesh.dispose(false, false);
    this.slashMat.dispose(true, false);
    this.sparkMat.dispose(true, false);
    this.slashTexture.dispose();
  }
}
