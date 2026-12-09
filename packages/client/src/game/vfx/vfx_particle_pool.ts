import { Color3, Particle, ParticleSystem, Scene, Vector3 } from '@babylonjs/core';
import { VfxAssetCache } from './vfx_asset_cache';
import { VfxTextureId } from './vfx_presets';

export interface RadialBurstOptions {
  position: Vector3;
  textureId: VfxTextureId;
  count: number;
  colorCore: Color3;
  colorEdge: Color3;
  minSize: number;
  maxSize: number;
  minSpeed: number;
  maxSpeed: number;
  minLifeSec: number;
  maxLifeSec: number;
  emitRadius?: number;
  emitHeight?: number;
  gravityY?: number;
  directionUpBias?: number;
  directionMin?: Vector3;
  directionMax?: Vector3;
  angularSpeed?: number;
}

const PARTICLE_TEXTURE_IDS: readonly VfxTextureId[] = [
  'vfx_particle_soft_glow',
  'vfx_particle_spark_shard',
  'vfx_particle_wisp_curl',
  'vfx_particle_flame_ember',
  'vfx_particle_frost_shard',
];

const SHARED_EMITTER_CAPACITY = 384;
const PREWARM_TIMEOUT_MS = 1500;
const NOOP_UPDATE_FUNCTION = (_particles: Particle[]): void => {};

interface SharedEmitter {
  system: ParticleSystem;
  emitterOrigin: Vector3;
  wrappedUpdate: (particles: Particle[]) => void;
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 16);
  });
}

/**
 * Fixed-capacity CPU ParticleSystem pool backed by 5 persistent per-texture
 * shared emitters (1 draw call per sprite texture) with per-particle gravity
 * and zero per-emit heap allocations.
 */
export class VfxParticlePool {
  private readonly sharedEmitters = new Map<VfxTextureId, SharedEmitter>();
  private readonly particleGravityY = new WeakMap<Particle, number>();
  private effectsEnabled = true;
  private prewarmed = false;

  constructor(
    private readonly scene: Scene,
    private readonly assetCache: VfxAssetCache
  ) {}

  public async prewarm(abortSignal?: AbortSignal): Promise<void> {
    if (this.prewarmed || this.scene.isDisposed || abortSignal?.aborted) return;
    this.prewarmed = true;
    this.assetCache.ensureTexturesLoaded();

    for (const textureId of PARTICLE_TEXTURE_IDS) {
      this.getOrCreateSharedEmitter(textureId);
    }

    if (this.scene.getEngine().name === 'NullEngine') return;

    const deadline = Date.now() + PREWARM_TIMEOUT_MS;
    while (Date.now() < deadline && !this.scene.isDisposed && !abortSignal?.aborted) {
      let allReady = true;
      for (const entry of this.sharedEmitters.values()) {
        if (!entry.system.isReady()) {
          allReady = false;
        }
      }
      if (allReady) break;
      await yieldFrame();
    }
  }

  public setEffectsEnabled(enabled: boolean): void {
    if (this.effectsEnabled === enabled) return;
    this.effectsEnabled = enabled;
    if (!enabled) {
      for (const entry of this.sharedEmitters.values()) {
        entry.system.reset();
      }
    }
  }

  public isEffectsEnabled(): boolean {
    return this.effectsEnabled;
  }

  public spawnRadialBurst(options: RadialBurstOptions): void {
    this.emitIntoSharedSystem(options, -2.2);
  }

  public emitMotes(options: RadialBurstOptions): void {
    this.emitIntoSharedSystem(options, 0.55);
  }

  private emitIntoSharedSystem(options: RadialBurstOptions, defaultGravityY: number): void {
    if (!this.effectsEnabled || this.scene.isDisposed || options.count <= 0) return;

    const entry = this.getOrCreateSharedEmitter(options.textureId);
    const ps = entry.system;
    const available = SHARED_EMITTER_CAPACITY - ps.getActiveCount();
    const emitCount = Math.min(available, options.count);
    if (emitCount <= 0) return;

    const r = options.emitRadius ?? 0.2;
    const h = options.emitHeight ?? r * 0.6;
    const upBias = options.directionUpBias ?? 0.35;
    const minDirY = upBias;
    const maxDirY = Math.max(upBias + 0.65, 1.2);

    entry.emitterOrigin.copyFrom(options.position);
    ps.minEmitBox.set(-r, 0, -r);
    ps.maxEmitBox.set(r, h, r);

    if (options.directionMin) {
      ps.direction1.copyFrom(options.directionMin);
    } else {
      ps.direction1.set(-1, minDirY, -1);
    }
    if (options.directionMax) {
      ps.direction2.copyFrom(options.directionMax);
    } else {
      ps.direction2.set(1, maxDirY, 1);
    }

    ps.minSize = options.minSize;
    ps.maxSize = options.maxSize;
    ps.minEmitPower = options.minSpeed;
    ps.maxEmitPower = options.maxSpeed;
    ps.minLifeTime = options.minLifeSec;
    ps.maxLifeTime = options.maxLifeSec;
    ps.minInitialRotation = 0;
    ps.maxInitialRotation = Math.PI * 2;
    const ang = options.angularSpeed ?? 0;
    ps.minAngularSpeed = -ang;
    ps.maxAngularSpeed = ang;

    ps.color1.set(options.colorCore.r, options.colorCore.g, options.colorCore.b, 1.0);
    ps.color2.set(options.colorEdge.r, options.colorEdge.g, options.colorEdge.b, 0.9);
    ps.colorDead.set(
      options.colorEdge.r * 0.4,
      options.colorEdge.g * 0.4,
      options.colorEdge.b * 0.4,
      0.0
    );

    const prevLen = ps.particles.length;
    ps.emitRate = 0;
    ps.manualEmitCount = emitCount;
    ps.updateFunction = NOOP_UPDATE_FUNCTION;
    ps.animate(true);
    ps.updateFunction = entry.wrappedUpdate;

    const gravityY = options.gravityY ?? defaultGravityY;
    for (let i = prevLen; i < ps.particles.length; i++) {
      this.particleGravityY.set(ps.particles[i]!, gravityY);
    }
  }

  private getOrCreateSharedEmitter(textureId: VfxTextureId): SharedEmitter {
    const existing = this.sharedEmitters.get(textureId);
    if (existing) return existing;

    const ps = new ParticleSystem(
      `vfx_shared_emitter_${textureId}`,
      SHARED_EMITTER_CAPACITY,
      this.scene
    );
    const emitterOrigin = new Vector3(0, 0, 0);
    ps.emitter = emitterOrigin;
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;
    ps.updateSpeed = 1 / 60;
    ps.disposeOnStop = false;
    ps.isBillboardBased = true;
    ps.emitRate = 0;
    ps.manualEmitCount = 0;
    ps.gravity.set(0, 0, 0);

    const tex = this.assetCache.getTexture(textureId);
    if (tex) {
      ps.particleTexture = tex;
    }

    const defaultUpdate = ps.updateFunction;
    const wrappedUpdate = (particles: Particle[]): void => {
      if (particles.length === 0) return;
      const dt = Math.min(0.05, this.scene.getEngine().getDeltaTime() * 0.001);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i]!;
        const gy = this.particleGravityY.get(p);
        if (gy !== undefined && gy !== 0) {
          p.direction.y += gy * dt;
        }
      }
      defaultUpdate(particles);
    };
    ps.updateFunction = wrappedUpdate;
    ps.start();

    const entry: SharedEmitter = {
      system: ps,
      emitterOrigin,
      wrappedUpdate,
    };
    this.sharedEmitters.set(textureId, entry);
    return entry;
  }

  public dispose(): void {
    for (const entry of this.sharedEmitters.values()) {
      entry.system.stop();
      entry.system.dispose(false);
    }
    this.sharedEmitters.clear();
  }
}
