import {
  Camera,
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Scene,
  ShaderMaterial,
  ShaderStore,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex';
import { getEntityWorldMetrics } from '@zoonexus/shared';

interface HealthBarEntry {
  root: Mesh;
  bgMesh: Mesh;
  fillMesh: Mesh;
  width: number;
  height: number;
  yOffset: number;
  shieldMesh?: Mesh;
  tickMesh?: Mesh;
  lastTickKey?: string;
  // Mana Bar (optional, for champions)
  manaBgMesh?: Mesh;
  manaFillMesh?: Mesh;
  // Level Badge (optional, for champions)
  levelMesh?: Mesh;
  lastLevel?: number;
  // Nameplate (optional, for champions)
  nameMesh?: Mesh;
  nameTexture?: DynamicTexture;
  nameMaterial?: StandardMaterial;
  lastNameKey?: string;
}

type BatchedFillBucket = 'blue' | 'red' | 'killable';

interface BatchedBarEntry {
  x: number;
  y: number;
  z: number;
  yOffset: number;
  width: number;
  height: number;
  healthFraction: number;
  shieldFraction: number;
  bucket: BatchedFillBucket;
  visible: boolean;
}

interface ColoredQuadBatch {
  mesh: Mesh;
  matrixBuffer: Float32Array;
  colorBuffer: Float32Array;
  capacity: number;
  count: number;
}

const COLOR_BG = [0.02, 0.025, 0.04, 1.0] as const;
const COLOR_BLUE = [0.2, 0.64, 1.0, 1.0] as const;
const COLOR_RED = [0.95, 0.21, 0.21, 1.0] as const;
const COLOR_KILLABLE = [1.0, 0.85, 0.1, 1.0] as const;
const COLOR_SHIELD = [0.95, 0.97, 1.0, 1.0] as const;

const HB_BATCH_SHADER_NAME = 'hvHealthBarBatch';
let hbBatchShaderRegistered = false;

function ensureHealthBarBatchShaderRegistered(): void {
  if (hbBatchShaderRegistered) return;
  hbBatchShaderRegistered = true;

  ShaderStore.ShadersStore[`${HB_BATCH_SHADER_NAME}VertexShader`] = `
    precision highp float;
    attribute vec3 position;
    attribute vec4 barColor;
    uniform mat4 viewProjection;
    #include<instancesDeclaration>
    varying vec4 vColor;
    void main(void) {
      #include<instancesVertex>
      gl_Position = viewProjection * finalWorld * vec4(position, 1.0);
      vColor = barColor;
    }
  `;

  ShaderStore.ShadersStore[`${HB_BATCH_SHADER_NAME}FragmentShader`] = `
    precision highp float;
    varying vec4 vColor;
    void main(void) {
      gl_FragColor = vColor;
    }
  `;
}

function canCreateCanvasTexture(): boolean {
  return typeof document !== 'undefined' || typeof OffscreenCanvas !== 'undefined';
}

function createTransparentCanvasMaterial(
  scene: Scene,
  name: string,
  tex: DynamicTexture,
  freeze = false
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseTexture = tex;
  mat.emissiveTexture = tex;
  mat.useAlphaFromDiffuseTexture = true;
  mat.disableLighting = true;
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  if (freeze) mat.freeze();
  return mat;
}

export interface HealthBarUpdateParams {
  entityId: number;
  position: Vector3;
  health: { current: number; max: number };
  mana?: { current: number; max: number };
  level?: number;
  team: 'blue' | 'red' | 'neutral';
  entityType?: string;
  isLocal?: boolean;
  isEnemy?: boolean;
  isActive?: boolean;
  isDead?: boolean;
  isKillable?: boolean;
  subType?: string;
  shield?: { current: number; max: number };
  isPracticeDummy?: boolean;
  displayName?: string;
}

function createBarMaterial(scene: Scene, name: string, color: Color3): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.disableLighting = true;
  material.emissiveColor = color;
  return material;
}

function createColoredQuadBatch(scene: Scene, name: string, mat: ShaderMaterial, capacity = 192): ColoredQuadBatch {
  const mesh = MeshBuilder.CreatePlane(name, { width: 1, height: 1 }, scene);
  mesh.material = mat;
  mesh.isPickable = false;
  mesh.renderingGroupId = 1;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.doNotSyncBoundingInfo = true;
  const matrixBuffer = new Float32Array(capacity * 16);
  const colorBuffer = new Float32Array(capacity * 4);
  mesh.thinInstanceSetBuffer('matrix', matrixBuffer, 16, false);
  mesh.thinInstanceSetBuffer('barColor', colorBuffer, 4, false);
  // Keep 1 dummy disabled thin instance at construction so prewarmSceneShaders compiles the
  // THIN_INSTANCES permutation before freezeMaterials(); flush() updates the live count.
  mesh.thinInstanceCount = 1;
  mesh.setEnabled(false);
  return { mesh, matrixBuffer, colorBuffer, capacity, count: 0 };
}

function ensureColoredQuadBatchCapacity(batch: ColoredQuadBatch, needed: number): void {
  if (needed <= batch.capacity) return;
  batch.capacity = Math.max(needed, batch.capacity * 2);
  batch.matrixBuffer = new Float32Array(batch.capacity * 16);
  batch.colorBuffer = new Float32Array(batch.capacity * 4);
  batch.mesh.thinInstanceSetBuffer('matrix', batch.matrixBuffer, 16, false);
  batch.mesh.thinInstanceSetBuffer('barColor', batch.colorBuffer, 4, false);
}

function writeQuadColor(buf: Float32Array, index: number, rgba: readonly [number, number, number, number]): void {
  const o = index * 4;
  buf[o] = rgba[0];
  buf[o + 1] = rgba[1];
  buf[o + 2] = rgba[2];
  buf[o + 3] = rgba[3];
}

function writeBillboardMatrix(
  buf: Float32Array,
  index: number,
  rx: number, ry: number, rz: number,
  ux: number, uy: number, uz: number,
  fx: number, fy: number, fz: number,
  sx: number, sy: number,
  px: number, py: number, pz: number
): void {
  const o = index * 16;
  buf[o] = rx * sx;     buf[o + 1] = ry * sx;  buf[o + 2] = rz * sx;  buf[o + 3] = 0;
  buf[o + 4] = ux * sy; buf[o + 5] = uy * sy;  buf[o + 6] = uz * sy;  buf[o + 7] = 0;
  buf[o + 8] = fx;      buf[o + 9] = fy;       buf[o + 10] = fz;      buf[o + 11] = 0;
  buf[o + 12] = px;     buf[o + 13] = py;      buf[o + 14] = pz;      buf[o + 15] = 1;
}

export class HealthBarRenderer {
  private bars = new Map<number, HealthBarEntry>();
  private batchedBars = new Map<number, BatchedBarEntry>();
  private levelMaterials = new Map<number, { texture: DynamicTexture; material: StandardMaterial }>();
  private tickMaterials = new Map<string, { texture: DynamicTexture; material: StandardMaterial }>();
  private scene: Scene;

  private bgMat: StandardMaterial;
  private manaBgMat: StandardMaterial;
  private blueMat: StandardMaterial;
  private redMat: StandardMaterial;
  private greenMat: StandardMaterial;
  private manaMat: StandardMaterial;
  private killableMat: StandardMaterial;
  private shieldMat: StandardMaterial;
  private batchMat: ShaderMaterial;

  private allBatch: ColoredQuadBatch;
  private materialsFrozen = false;

  constructor(scene: Scene) {
    this.scene = scene;
    ensureHealthBarBatchShaderRegistered();

    this.bgMat = createBarMaterial(scene, 'hb_bg_mat', new Color3(0.02, 0.025, 0.04));
    this.manaBgMat = createBarMaterial(scene, 'hb_mana_bg_mat', new Color3(0.06, 0.09, 0.16));
    this.blueMat = createBarMaterial(scene, 'hb_blue_mat', new Color3(0.2, 0.64, 1.0));
    this.redMat = createBarMaterial(scene, 'hb_red_mat', new Color3(0.95, 0.21, 0.21));
    this.greenMat = createBarMaterial(scene, 'hb_green_mat', new Color3(0.22, 0.88, 0.34));
    this.manaMat = createBarMaterial(scene, 'hb_mana_mat', new Color3(0.18, 0.62, 0.98));
    this.killableMat = createBarMaterial(scene, 'hb_killable_mat', new Color3(1.0, 0.85, 0.1));
    this.shieldMat = new StandardMaterial('hb_shield_mat', scene);
    this.shieldMat.disableLighting = true;
    this.shieldMat.emissiveColor = new Color3(0.95, 0.97, 1.0);
    this.shieldMat.alpha = 0.96;

    this.batchMat = new ShaderMaterial(
      'hb_batch_all_mat',
      scene,
      { vertex: HB_BATCH_SHADER_NAME, fragment: HB_BATCH_SHADER_NAME },
      {
        attributes: ['position', 'barColor'],
        uniforms: ['world', 'viewProjection'],
        needAlphaBlending: false,
      }
    );
    this.batchMat.backFaceCulling = false;

    this.allBatch = createColoredQuadBatch(scene, 'hb_batch_all', this.batchMat, 192);

    // Seed one level + tick canvas material before prewarmSceneShaders() so the shared
    // transparent canvas StandardMaterial shader compiles at load time instead of mid-match.
    this.getOrCreateLevelMaterial(1);
    this.getOrCreateTickMaterial(6, 5);
  }

  public freezeMaterials(): void {
    this.materialsFrozen = true;
    const mats: Array<StandardMaterial | ShaderMaterial> = [
      this.bgMat,
      this.manaBgMat,
      this.blueMat,
      this.redMat,
      this.greenMat,
      this.manaMat,
      this.killableMat,
      this.shieldMat,
      this.batchMat,
    ];
    for (const mat of mats) {
      if (!mat.isFrozen) mat.freeze();
    }
    for (const entry of this.levelMaterials.values()) {
      if (!entry.material.isFrozen) entry.material.freeze();
    }
    for (const entry of this.tickMaterials.values()) {
      if (!entry.material.isFrozen) entry.material.freeze();
    }
    for (const entry of this.bars.values()) {
      if (entry.nameMaterial && !entry.nameMaterial.isFrozen) entry.nameMaterial.freeze();
    }
  }

  public updatePosition(
    entityId: number,
    position: Vector3
  ): void {
    const batched = this.batchedBars.get(entityId);
    if (batched) {
      batched.x = position.x;
      batched.y = position.y;
      batched.z = position.z;
      return;
    }
    const entry = this.bars.get(entityId);
    if (!entry || !entry.root.isEnabled()) return;
    entry.root.position.set(position.x, position.y + entry.yOffset, position.z);
  }

  public setBarVisible(entityId: number, visible: boolean): void {
    const batched = this.batchedBars.get(entityId);
    if (batched) {
      batched.visible = visible;
      return;
    }
    const entry = this.bars.get(entityId);
    if (entry && entry.root.isEnabled() !== visible) {
      entry.root.setEnabled(visible);
    }
  }

  public flush(camera: Camera): void {
    if (this.scene.isDisposed) return;
    const total = this.batchedBars.size;
    if (total === 0) {
      this.finalizeBatch(this.allBatch, 0);
      return;
    }

    ensureColoredQuadBatchCapacity(this.allBatch, total * 3);

    const vm = camera.getViewMatrix().m;
    const rx = vm[0]!, ry = vm[4]!, rz = vm[8]!;
    const ux = vm[1]!, uy = vm[5]!, uz = vm[9]!;
    const fx = vm[2]!, fy = vm[6]!, fz = vm[10]!;

    const matBuf = this.allBatch.matrixBuffer;
    const colBuf = this.allBatch.colorBuffer;
    let count = 0;

    for (const bar of this.batchedBars.values()) {
      if (!bar.visible) continue;
      const cx = bar.x;
      const cy = bar.y + bar.yOffset;
      const cz = bar.z;

      writeBillboardMatrix(
        matBuf, count,
        rx, ry, rz, ux, uy, uz, fx, fy, fz,
        bar.width + 0.12, bar.height + 0.09,
        cx, cy, cz
      );
      writeQuadColor(colBuf, count++, COLOR_BG);

      if (bar.healthFraction > 0.001) {
        const fillW = bar.width * bar.healthFraction;
        const offsetX = -((1 - bar.healthFraction) * bar.width) * 0.5;
        const px = cx + rx * offsetX - fx * 0.02;
        const py = cy + ry * offsetX - fy * 0.02;
        const pz = cz + rz * offsetX - fz * 0.02;
        writeBillboardMatrix(matBuf, count, rx, ry, rz, ux, uy, uz, fx, fy, fz, fillW, bar.height, px, py, pz);
        writeQuadColor(
          colBuf,
          count++,
          bar.bucket === 'blue' ? COLOR_BLUE : bar.bucket === 'red' ? COLOR_RED : COLOR_KILLABLE
        );
      }

      if (bar.shieldFraction > 0.001) {
        const shieldW = bar.width * bar.shieldFraction;
        const leftEdge = -bar.width * 0.5;
        const offsetX = leftEdge + (bar.healthFraction + bar.shieldFraction * 0.5) * bar.width;
        const px = cx + rx * offsetX - fx * 0.025;
        const py = cy + ry * offsetX - fy * 0.025;
        const pz = cz + rz * offsetX - fz * 0.025;
        writeBillboardMatrix(matBuf, count, rx, ry, rz, ux, uy, uz, fx, fy, fz, shieldW, bar.height, px, py, pz);
        writeQuadColor(colBuf, count++, COLOR_SHIELD);
      }
    }

    this.finalizeBatch(this.allBatch, count);
  }

  private finalizeBatch(batch: ColoredQuadBatch, count: number): void {
    batch.count = count;
    batch.mesh.thinInstanceCount = count;
    if (count > 0) {
      batch.mesh.thinInstanceBufferUpdated('matrix');
      batch.mesh.thinInstanceBufferUpdated('barColor');
      if (!batch.mesh.isEnabled()) batch.mesh.setEnabled(true);
    } else if (batch.mesh.isEnabled()) {
      batch.mesh.setEnabled(false);
    }
  }

  private createHealthBarEntry(
    entityId: number,
    effectiveWidth: number,
    effectiveHpHeight: number,
    yOffset: number,
    renderGroupId: number
  ): HealthBarEntry {
    const root = new Mesh(`hb_root_${entityId}`, this.scene);
    root.billboardMode = Mesh.BILLBOARDMODE_ALL;
    root.isPickable = false;

    const bgMesh = MeshBuilder.CreatePlane(`hb_bg_${entityId}`, { width: 1, height: 1 }, this.scene);
    bgMesh.material = this.bgMat;
    bgMesh.parent = root;
    bgMesh.isPickable = false;
    bgMesh.renderingGroupId = renderGroupId;

    const fillMesh = MeshBuilder.CreatePlane(
      `hb_fill_${entityId}`,
      { width: effectiveWidth, height: effectiveHpHeight },
      this.scene
    );
    fillMesh.position.z = -0.02;
    fillMesh.parent = root;
    fillMesh.isPickable = false;
    fillMesh.renderingGroupId = renderGroupId;

    const entry: HealthBarEntry = {
      root,
      bgMesh,
      fillMesh,
      width: effectiveWidth,
      height: effectiveHpHeight,
      yOffset,
    };
    this.bars.set(entityId, entry);
    return entry;
  }

  private updateBatchedBar(params: {
    entityId: number;
    position: Vector3;
    health: { current: number; max: number };
    shield?: { current: number; max: number };
    team: 'blue' | 'red' | 'neutral';
    isEnemy?: boolean;
    isKillable: boolean;
    yOffset: number;
    barWidth: number;
    barHeight: number;
  }): void {
    const { entityId, position, health, shield, team, isEnemy, isKillable, yOffset, barWidth, barHeight } = params;
    const safeMaxHealth = Math.max(1, health.max);
    const activeShield = shield && shield.current > 0 ? shield.current : 0;
    const effectiveMax = Math.max(safeMaxHealth, health.current + activeShield);
    const healthFraction = Math.max(0, Math.min(1, health.current / effectiveMax));
    const shieldFraction = activeShield > 0 ? Math.min(1 - healthFraction, activeShield / effectiveMax) : 0;
    const treatAsEnemy = isEnemy ?? (team === 'red');
    const bucket: BatchedFillBucket = isKillable ? 'killable' : treatAsEnemy ? 'red' : 'blue';

    const existing = this.batchedBars.get(entityId);
    if (!existing) {
      this.batchedBars.set(entityId, {
        x: position.x,
        y: position.y,
        z: position.z,
        yOffset,
        width: barWidth,
        height: barHeight,
        healthFraction,
        shieldFraction,
        bucket,
        visible: true,
      });
      return;
    }

    existing.x = position.x;
    existing.y = position.y;
    existing.z = position.z;
    existing.yOffset = yOffset;
    existing.width = barWidth;
    existing.height = barHeight;
    existing.healthFraction = healthFraction;
    existing.shieldFraction = shieldFraction;
    existing.bucket = bucket;
    existing.visible = true;
  }

  public updateBar(params: HealthBarUpdateParams): void {
    const {
      entityId,
      position,
      health,
      mana,
      level,
      team,
      entityType = 'champion',
      isLocal = false,
      isEnemy,
      isActive = true,
      isDead = false,
      isKillable = false,
      subType,
      shield,
      isPracticeDummy = false,
      displayName,
    } = params;
    const isObjective = entityType === 'objective';
    // Disabled objectives or dead entities do not show healthbars (practice dummies stay visible at 0 HP)
    if (isDead || (health.current <= 0 && !isPracticeDummy) || (isObjective && !isActive)) {
      this.removeBar(entityId);
      return;
    }

    const metrics = getEntityWorldMetrics(entityType, subType);
    const barWidth = metrics.healthBarWidth;
    const barHeight = metrics.healthBarHeight;
    const yOffset = metrics.healthBarYOffset;
    if (barWidth <= 0 || barHeight <= 0) {
      this.removeBar(entityId);
      return;
    }

    // Fast thin-instanced path for non-champion health bars (minions, monsters, objectives)
    if (entityType !== 'champion' && !isLocal) {
      this.updateBatchedBar({
        entityId,
        position,
        health,
        shield,
        team,
        isEnemy,
        isKillable,
        yOffset,
        barWidth,
        barHeight,
      });
      return;
    }

    const effectiveWidth = entityType === 'champion' ? Math.max(barWidth, 2.35) : barWidth;
    const effectiveHpHeight = entityType === 'champion' ? Math.max(barHeight, 0.27) : barHeight;
    const manaHeight = 0.115;
    const barGap = 0.04;
    const hasMana = !!mana && entityType === 'champion';
    const hpCenterY = hasMana ? (manaHeight + barGap) * 0.5 : 0;
    const manaCenterY = -((effectiveHpHeight + barGap) * 0.5);
    const frameWidth = effectiveWidth + 0.14;
    const frameHeight = (hasMana ? effectiveHpHeight + barGap + manaHeight : effectiveHpHeight) + 0.12;

    const renderGroupId = isLocal ? 2 : 1;
    let entry = this.bars.get(entityId);

    if (!entry) {
      entry = this.createHealthBarEntry(entityId, effectiveWidth, effectiveHpHeight, yOffset, renderGroupId);
    } else {
      if (!entry.root.isEnabled()) {
        entry.root.setEnabled(true);
      }
      entry.yOffset = yOffset;
      entry.bgMesh.renderingGroupId = renderGroupId;
      entry.fillMesh.renderingGroupId = renderGroupId;
    }

    entry.root.position.set(position.x, position.y + yOffset, position.z);
    entry.root.scaling.setAll(entityType === 'champion' ? 0.8 : 1);
    entry.bgMesh.scaling.set(frameWidth, frameHeight, 1);
    entry.bgMesh.position.y = 0;
    entry.fillMesh.position.y = hpCenterY;

    // Material: Local player is emerald green, killable minions are gold, allies blue, enemies red
    const treatAsEnemy = isEnemy ?? (team === 'red');
    let desiredMat = treatAsEnemy ? this.redMat : this.blueMat;
    if (isLocal) {
      desiredMat = this.greenMat;
    } else if (isKillable) {
      desiredMat = this.killableMat;
    }
    if (entry.fillMesh.material !== desiredMat) {
      entry.fillMesh.material = desiredMat;
    }

    // Scale health & shield proportionally over effectiveMax = max(maxHealth, health + shield)
    const safeMaxHealth = Math.max(1, health.max);
    const activeShield = shield && shield.current > 0 ? shield.current : 0;
    const effectiveMax = Math.max(safeMaxHealth, health.current + activeShield);
    const healthFraction = Math.max(0, Math.min(1, health.current / effectiveMax));
    entry.fillMesh.scaling.x = healthFraction;
    entry.fillMesh.position.x = -((1 - healthFraction) * entry.width) / 2;

    // Handle Absorptive Shield overlay
    if (activeShield > 0) {
      if (!entry.shieldMesh) {
        const shieldMesh = MeshBuilder.CreatePlane(
          `hb_shield_${entityId}`,
          { width: entry.width, height: entry.height },
          this.scene
        );
        shieldMesh.material = this.shieldMat;
        shieldMesh.position.z = -0.025;
        shieldMesh.parent = entry.root;
        shieldMesh.isPickable = false;
        shieldMesh.renderingGroupId = renderGroupId;
        entry.shieldMesh = shieldMesh;
      }

      entry.shieldMesh.renderingGroupId = renderGroupId;
      entry.shieldMesh.position.y = hpCenterY;
      entry.shieldMesh.setEnabled(true);

      const shieldFraction = Math.min(1 - healthFraction, activeShield / effectiveMax);
      entry.shieldMesh.scaling.x = Math.max(0.01, shieldFraction);
      const leftEdge = -entry.width / 2;
      const shieldStart = leftEdge + healthFraction * entry.width;
      entry.shieldMesh.position.x = shieldStart + (shieldFraction * entry.width) / 2;
    } else if (entry.shieldMesh) {
      entry.shieldMesh.setEnabled(false);
    }

    // Segment tick dividers over HP & Shield for instant HP scale readability
    if (entityType === 'champion') {
      const minorStepHp = effectiveMax > 5000 ? 250 : 100;
      const majorEvery = minorStepHp === 250 ? 4 : 5;
      const segments = Math.max(1, Math.min(36, Math.round(effectiveMax / minorStepHp)));
      const tickKey = `${segments}:${majorEvery}`;
      if (!entry.tickMesh) {
        const tickMesh = MeshBuilder.CreatePlane(
          `hb_ticks_${entityId}`,
          { width: entry.width, height: entry.height },
          this.scene
        );
        tickMesh.position.z = -0.032;
        tickMesh.parent = entry.root;
        tickMesh.isPickable = false;
        tickMesh.renderingGroupId = renderGroupId;
        entry.tickMesh = tickMesh;
      }
      entry.tickMesh.setEnabled(segments > 1);
      entry.tickMesh.renderingGroupId = renderGroupId;
      entry.tickMesh.position.y = hpCenterY;
      if (entry.lastTickKey !== tickKey) {
        entry.lastTickKey = tickKey;
        entry.tickMesh.material = this.getOrCreateTickMaterial(segments, majorEvery);
      }
    } else if (entry.tickMesh) {
      entry.tickMesh.setEnabled(false);
    }

    // Handle Mana Bar for champions (clean inset track separated from HP by barGap)
    if (hasMana) {
      if (!entry.manaBgMesh) {
        const manaBgMesh = MeshBuilder.CreatePlane(
          `hb_mana_bg_${entityId}`,
          { width: entry.width, height: manaHeight },
          this.scene
        );
        manaBgMesh.material = this.manaBgMat;
        manaBgMesh.position.y = manaCenterY;
        manaBgMesh.position.z = -0.012;
        manaBgMesh.parent = entry.root;
        manaBgMesh.isPickable = false;
        manaBgMesh.renderingGroupId = renderGroupId;

        const manaFillMesh = MeshBuilder.CreatePlane(
          `hb_mana_fill_${entityId}`,
          { width: entry.width, height: manaHeight },
          this.scene
        );
        manaFillMesh.material = this.manaMat;
        manaFillMesh.position.y = manaCenterY;
        manaFillMesh.position.z = -0.02;
        manaFillMesh.parent = entry.root;
        manaFillMesh.isPickable = false;
        manaFillMesh.renderingGroupId = renderGroupId;

        entry.manaBgMesh = manaBgMesh;
        entry.manaFillMesh = manaFillMesh;
      }

      if (entry.manaBgMesh && entry.manaFillMesh) {
        entry.manaBgMesh.renderingGroupId = renderGroupId;
        entry.manaFillMesh.renderingGroupId = renderGroupId;
        entry.manaBgMesh.position.y = manaCenterY;
        entry.manaFillMesh.position.y = manaCenterY;
        entry.manaBgMesh.setEnabled(true);
        entry.manaFillMesh.setEnabled(true);

        const manaFraction = Math.max(0, Math.min(1, mana.current / Math.max(1, mana.max)));
        entry.manaFillMesh.scaling.x = manaFraction;
        entry.manaFillMesh.position.x = -((1 - manaFraction) * entry.width) / 2;
      }
    } else if (entry.manaBgMesh && entry.manaFillMesh) {
      entry.manaBgMesh.setEnabled(false);
      entry.manaFillMesh.setEnabled(false);
    }

    // Handle Level Badge for champions (larger, high-DPI cached badge flush on the left)
    if (level !== undefined && entityType === 'champion') {
      if (!entry.levelMesh) {
        const levelMesh = MeshBuilder.CreatePlane(
          `hb_lvl_${entityId}`,
          { width: 0.54, height: 0.54 },
          this.scene
        );
        levelMesh.position.set(-entry.width / 2 - 0.42, 0, -0.04);
        levelMesh.parent = entry.root;
        levelMesh.isPickable = false;
        levelMesh.renderingGroupId = renderGroupId;
        entry.levelMesh = levelMesh;
      }

      entry.levelMesh.setEnabled(true);
      entry.levelMesh.renderingGroupId = renderGroupId;
      entry.levelMesh.position.y = 0;

      if (entry.lastLevel !== level) {
        entry.lastLevel = level;
        entry.levelMesh.material = this.getOrCreateLevelMaterial(level);
      }
    } else if (entry.levelMesh) {
      entry.levelMesh.setEnabled(false);
    }

    // Handle Champion Nameplate above the bar (left-aligned to bar edge, no background)
    if (displayName && entityType === 'champion') {
      if (!entry.nameMesh) {
        const nameMesh = MeshBuilder.CreatePlane(
          `hb_name_${entityId}`,
          { width: 3.1, height: 0.46 },
          this.scene
        );
        nameMesh.parent = entry.root;
        nameMesh.isPickable = false;
        nameMesh.renderingGroupId = renderGroupId;
        entry.nameMesh = nameMesh;
      }
      entry.nameMesh.setEnabled(true);
      entry.nameMesh.renderingGroupId = renderGroupId;
      entry.nameMesh.position.set((3.1 - entry.width) * 0.5, frameHeight * 0.5 + 0.18, -0.03);

      if (entry.lastNameKey !== displayName) {
        entry.lastNameKey = displayName;
        this.applyNameplateMaterial(entry, entityId, displayName);
      }
    } else if (entry.nameMesh) {
      entry.nameMesh.setEnabled(false);
    }
  }

  private applyNameplateMaterial(
    entry: HealthBarEntry,
    entityId: number,
    displayName: string
  ): void {
    if (entry.nameMaterial) entry.nameMaterial.dispose();
    if (entry.nameTexture) entry.nameTexture.dispose();
    if (!canCreateCanvasTexture()) {
      entry.nameTexture = undefined;
      entry.nameMaterial = undefined;
      if (entry.nameMesh) entry.nameMesh.material = this.bgMat;
      return;
    }

    const tex = new DynamicTexture(`hb_name_tex_${entityId}`, { width: 384, height: 56 }, this.scene, false);
    tex.hasAlpha = true;

    const ctx = tex.getContext();
    if (typeof CanvasRenderingContext2D !== 'undefined' && ctx instanceof CanvasRenderingContext2D) {
      ctx.clearRect(0, 0, 384, 56);
      ctx.font = 'bold 38px "Segoe UI", Arial, sans-serif';
      const label = displayName.length > 18 ? `${displayName.slice(0, 17)}…` : displayName;

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 7;
      ctx.strokeStyle = '#05070b';
      ctx.strokeText(label, 2, 29);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(label, 2, 29);
    }
    tex.update();

    const mat = createTransparentCanvasMaterial(
      this.scene,
      `hb_name_mat_${entityId}`,
      tex,
      this.materialsFrozen
    );

    entry.nameTexture = tex;
    entry.nameMaterial = mat;
    if (entry.nameMesh) {
      entry.nameMesh.material = mat;
    }
  }

  private getOrCreateTickMaterial(segments: number, majorEvery: number): StandardMaterial {
    const key = `${segments}:${majorEvery}`;
    const existing = this.tickMaterials.get(key);
    if (existing) return existing.material;
    if (!canCreateCanvasTexture()) {
      return this.shieldMat;
    }

    const tex = new DynamicTexture(`hb_ticks_tex_${key}`, { width: 256, height: 32 }, this.scene, false);
    tex.hasAlpha = true;

    const ctx = tex.getContext();
    if (typeof CanvasRenderingContext2D !== 'undefined' && ctx instanceof CanvasRenderingContext2D) {
      ctx.clearRect(0, 0, 256, 32);
      for (let i = 1; i < segments; i++) {
        const x = Math.round((i / segments) * 256);
        const isSuperMajor = i % (majorEvery * 2) === 0;
        const isMajor = i % majorEvery === 0;
        ctx.fillStyle = isSuperMajor
          ? 'rgba(4, 6, 10, 0.94)'
          : isMajor
            ? 'rgba(6, 9, 14, 0.85)'
            : 'rgba(8, 12, 18, 0.65)';
        const lineW = isSuperMajor ? 3 : isMajor ? 2 : 1.5;
        const lineH = isSuperMajor ? 32 : isMajor ? 28 : 17;
        ctx.fillRect(x - lineW * 0.5, 0, lineW, lineH);
      }
    }
    tex.update();

    const mat = createTransparentCanvasMaterial(
      this.scene,
      `hb_ticks_mat_${key}`,
      tex,
      this.materialsFrozen
    );

    this.tickMaterials.set(key, { texture: tex, material: mat });
    return mat;
  }

  private getOrCreateLevelMaterial(level: number): StandardMaterial {
    const existing = this.levelMaterials.get(level);
    if (existing) return existing.material;
    if (!canCreateCanvasTexture()) {
      return this.bgMat;
    }

    const levelTexture = new DynamicTexture(
      `hb_lvl_tex_${level}`,
      { width: 128, height: 128 },
      this.scene,
      false
    );
    levelTexture.hasAlpha = true;

    const ctx = levelTexture.getContext();
    if (typeof CanvasRenderingContext2D !== 'undefined' && ctx instanceof CanvasRenderingContext2D) {
      ctx.clearRect(0, 0, 128, 128);

      ctx.beginPath();
      ctx.roundRect(9, 9, 110, 110, 10);
      ctx.lineWidth = 14;
      ctx.strokeStyle = '#05070b';
      ctx.stroke();

      ctx.font = 'bold 82px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 9;
      ctx.strokeStyle = '#05070b';
      ctx.strokeText(level.toString(), 64, 67);
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(level.toString(), 64, 67);
    }
    levelTexture.update();

    const levelMaterial = createTransparentCanvasMaterial(
      this.scene,
      `hb_lvl_mat_${level}`,
      levelTexture,
      this.materialsFrozen
    );

    this.levelMaterials.set(level, { texture: levelTexture, material: levelMaterial });
    return levelMaterial;
  }

  public removeBar(entityId: number): void {
    this.batchedBars.delete(entityId);
    const entry = this.bars.get(entityId);
    if (entry) {
      if (entry.shieldMesh) entry.shieldMesh.dispose();
      if (entry.tickMesh) entry.tickMesh.dispose();
      if (entry.manaBgMesh) entry.manaBgMesh.dispose();
      if (entry.manaFillMesh) entry.manaFillMesh.dispose();
      if (entry.levelMesh) entry.levelMesh.dispose();
      if (entry.nameMesh) entry.nameMesh.dispose();
      if (entry.nameMaterial) entry.nameMaterial.dispose();
      if (entry.nameTexture) entry.nameTexture.dispose();
      entry.bgMesh.dispose();
      entry.fillMesh.dispose();
      entry.root.dispose();
      this.bars.delete(entityId);
    }
  }

  public dispose(): void {
    this.batchedBars.clear();
    this.allBatch.mesh.dispose(false, false);
    for (const id of Array.from(this.bars.keys())) {
      this.removeBar(id);
    }
    for (const cached of this.levelMaterials.values()) {
      cached.material.dispose();
      cached.texture.dispose();
    }
    this.levelMaterials.clear();
    for (const cached of this.tickMaterials.values()) {
      cached.material.dispose();
      cached.texture.dispose();
    }
    this.tickMaterials.clear();
    this.bgMat.dispose();
    this.manaBgMat.dispose();
    this.blueMat.dispose();
    this.redMat.dispose();
    this.greenMat.dispose();
    this.manaMat.dispose();
    this.killableMat.dispose();
    this.shieldMat.dispose();
    this.batchMat.dispose();
  }
}
