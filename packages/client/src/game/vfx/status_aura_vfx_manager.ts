import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Scene,
  ShaderMaterial,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core';
import { createSolidFallbackMaterial } from './burst_vfx_spawner';
import { ItemAuraBatchRenderer } from './item_aura_batch';
import { VfxAssetCache } from './vfx_asset_cache';
import { VfxParticlePool } from './vfx_particle_pool';
import {
  ITEM_BURST_VFX_PRESETS,
  ITEM_STATUS_AURA_PRESETS,
  PROJECTILE_TRAIL_PRESETS,
  resolveBuffAuraPreset,
  resolveElixirAuraKey,
  resolvePotionAuraKey,
  SpellVfxPalette,
  SUMMONER_VFX_PALETTES,
  VfxTextureId,
} from './vfx_presets';
import { VfxRibbonTrail } from './vfx_ribbon_trail';
import {
  ActiveCharmHeartVfx,
  ActiveCurseclawAuraVfx,
  ActiveExhaustVfx,
  ActiveFresnelShellVfx,
  ActiveGhostVfx,
  ActiveIgniteVfx,
  ActiveItemAuraVfx,
} from './vfx_types';

const SPELL_SHIELD_PALETTE: SpellVfxPalette = {
  core: new Color3(0.96, 0.84, 1.0),
  mid: new Color3(0.76, 0.34, 1.0),
  edge: new Color3(0.36, 0.1, 0.68),
  glow: new Color3(0.78, 0.35, 1.0),
};

export class StatusAuraVfxManager {
  private curseclawAuras = new Map<number, ActiveCurseclawAuraVfx>();
  private charmHearts = new Map<number, ActiveCharmHeartVfx>();
  private ignites = new Map<number, ActiveIgniteVfx>();
  private barriers = new Map<number, ActiveFresnelShellVfx>();
  private spellShields = new Map<number, ActiveFresnelShellVfx>();
  private stases = new Map<number, ActiveFresnelShellVfx>();
  private exhausts = new Map<number, ActiveExhaustVfx>();
  private ghosts = new Map<number, ActiveGhostVfx>();
  private itemAuras = new Map<string, ActiveItemAuraVfx>();
  private itemAurasByEntity = new Map<number, ActiveItemAuraVfx[]>();
  private readonly itemAuraBatch: ItemAuraBatchRenderer;
  private readonly scratchMotePos = new Vector3();
  private entitiesWithItemOrShieldAuras = new Set<number>();
  private activeDynamicAuraKeys = new Map<number, Set<string>>();
  private readonly scratchGhostTrailPos = new Vector3();
  private charmHeartTex: DynamicTexture | null = null;
  private charmHeartMat: StandardMaterial | null = null;
  private sharedMaterialsFrozen = false;
  private effectsEnabled = true;

  constructor(
    private readonly scene: Scene,
    private readonly nextId: () => number,
    private readonly onSpawnGhostFootstep: (pos: Vector3) => void,
    private readonly onFadeGhostTrail: (trail: VfxRibbonTrail) => void,
    private readonly assetCache?: VfxAssetCache,
    private readonly particlePool?: VfxParticlePool
  ) {
    this.itemAuraBatch = new ItemAuraBatchRenderer(scene, assetCache);
  }

  public freezeSharedMaterials(): void {
    this.sharedMaterialsFrozen = true;
    this.itemAuraBatch.freezeMaterials();
    if (this.charmHeartMat && !this.charmHeartMat.isFrozen) {
      this.charmHeartMat.freeze();
    }
  }

  private getOrCreateCharmHeartMaterial(): StandardMaterial {
    if (this.charmHeartMat) return this.charmHeartMat;

    const size = 256;
    const texture = new DynamicTexture('charm_heart_shared_tex', size, this.scene, true);
    texture.hasAlpha = true;
    const ctx = texture.getContext();
    ctx.clearRect(0, 0, size, size);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(128, 204);
    ctx.lineTo(64, 110);
    ctx.arc(96, 100, 32, Math.PI, 0, false);
    ctx.arc(160, 100, 32, Math.PI, 0, false);
    ctx.lineTo(128, 204);
    ctx.closePath();

    // Layered glow stroke (avoids slow shadowBlur blur-pass on dynamic canvas)
    ctx.strokeStyle = 'rgba(232, 121, 249, 0.45)';
    ctx.lineWidth = 14;
    ctx.stroke();

    ctx.fillStyle = '#c026d3';
    ctx.fill();

    ctx.lineWidth = 6;
    ctx.strokeStyle = '#f5d0fe';
    ctx.stroke();
    ctx.restore();
    texture.update();

    const mat = new StandardMaterial('charm_heart_shared_mat', this.scene);
    mat.diffuseTexture = texture;
    mat.useAlphaFromDiffuseTexture = true;
    mat.emissiveColor = new Color3(1, 1, 1);
    mat.disableLighting = true;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.alpha = 0.99;
    if (this.sharedMaterialsFrozen) {
      mat.freeze();
    }

    this.charmHeartTex = texture;
    this.charmHeartMat = mat;
    return mat;
  }

  private acquireGround(name: string, diameter: number, renderingGroupId: number): Mesh {
    const mesh = this.assetCache
      ? this.assetCache.meshPool.acquire('unit_ground', { name, renderingGroupId })
      : MeshBuilder.CreateGround(name, { width: 1, height: 1 }, this.scene);
    mesh.isPickable = false;
    mesh.renderingGroupId = renderingGroupId;
    mesh.scaling.set(diameter, 1, diameter);
    return mesh;
  }

  private acquireSphere(name: string, diameter: number, renderingGroupId: number): Mesh {
    const mesh = this.assetCache
      ? this.assetCache.meshPool.acquire('unit_sphere', { name, renderingGroupId })
      : MeshBuilder.CreateSphere(name, { diameter: 1, segments: 24 }, this.scene);
    mesh.isPickable = false;
    mesh.renderingGroupId = renderingGroupId;
    mesh.scaling.set(diameter, diameter, diameter);
    return mesh;
  }

  private acquirePlane(name: string, size: number, renderingGroupId: number): Mesh {
    const mesh = this.assetCache
      ? this.assetCache.meshPool.acquire('unit_plane', {
          name,
          renderingGroupId,
          billboardMode: Mesh.BILLBOARDMODE_ALL,
        })
      : MeshBuilder.CreatePlane(name, { size: 1 }, this.scene);
    mesh.isPickable = false;
    mesh.renderingGroupId = renderingGroupId;
    mesh.billboardMode = Mesh.BILLBOARDMODE_ALL;
    mesh.scaling.set(size, size, 1);
    return mesh;
  }

  private releaseMesh(
    kind: 'unit_ground' | 'unit_sphere' | 'unit_plane',
    mesh: Mesh
  ): void {
    if (this.assetCache) {
      this.assetCache.meshPool.release(kind, mesh);
    } else {
      mesh.dispose();
    }
  }

  private createMaskOrFallbackMat(
    name: string,
    textureId: VfxTextureId,
    color: Color3,
    alpha: number
  ): StandardMaterial {
    return this.assetCache
      ? this.assetCache.getFrozenMaskMaterial(textureId, color, true)
      : createSolidFallbackMaterial(this.scene, name, color, alpha * 0.75);
  }

  private syncFresnelShell(
    map: Map<number, ActiveFresnelShellVfx>,
    keyPrefix: string,
    entityId: number,
    active: boolean,
    centerPos: Vector3,
    groundPos: Vector3,
    options: {
      diameter: number;
      palette: SpellVfxPalette;
      fallbackAlpha: number;
      ringTexture?: VfxTextureId;
      ringDiameter?: number;
      ringAlpha?: number;
    }
  ): void {
    if (!active) {
      const existing = map.get(entityId);
      if (existing) {
        existing.release();
        map.delete(entityId);
      }
      return;
    }

    const cache = this.assetCache;
    let shell = map.get(entityId);
    if (!shell) {
      const fallbackMat = cache
        ? cache.getFrozenSolidMaterial(options.palette.mid)
        : createSolidFallbackMaterial(
            this.scene,
            `${keyPrefix}_fallback_${entityId}`,
            options.palette.mid,
            options.fallbackAlpha
          );
      let shaderMat: ShaderMaterial | null = null;
      const noiseTex = cache?.getTexture('vfx_noise_turbulence_tile');
      if (cache && noiseTex) {
        shaderMat = cache.shaderPool.acquireDome(noiseTex, options.palette, 0.9);
      }

      const mesh = this.acquireSphere(`${keyPrefix}_mesh_${entityId}`, options.diameter, 2);
      const useShader = this.effectsEnabled && shaderMat !== null;
      mesh.material = useShader ? shaderMat : fallbackMat;
      mesh.visibility = !useShader && cache ? options.fallbackAlpha : 1.0;

      let ringMesh: Mesh | null = null;
      let ringMat: StandardMaterial | null = null;
      if (options.ringTexture && options.ringDiameter) {
        ringMat = this.createMaskOrFallbackMat(
          `${keyPrefix}_ring_mat_${entityId}`,
          options.ringTexture,
          options.palette.mid,
          options.ringAlpha ?? 0.85
        );
        ringMesh = this.acquireGround(`${keyPrefix}_ring_${entityId}`, options.ringDiameter, 1);
        ringMesh.material = ringMat;
        ringMesh.visibility = options.ringAlpha ?? 0.85;
      }

      const shellRef: ActiveFresnelShellVfx = {
        mesh,
        shaderMat,
        fallbackMat,
        ringMesh,
        ringMat,
        elapsed: 0,
        moteCooldownSec: 0,
        release: () => {
          this.releaseMesh('unit_sphere', mesh);
          if (ringMesh) this.releaseMesh('unit_ground', ringMesh);
          if (shaderMat) cache?.shaderPool.release('dome', shaderMat);
          if (!cache) {
            fallbackMat.dispose(true, false);
            ringMat?.dispose(true, false);
          }
        },
      };
      shell = shellRef;
      map.set(entityId, shell);
    }

    const pulseScale = options.diameter * (1.0 + Math.sin(shell.elapsed * 4.5) * 0.03);
    shell.mesh.scaling.set(pulseScale, pulseScale, pulseScale);
    shell.mesh.position.set(centerPos.x, centerPos.y, centerPos.z);
    shell.mesh.visibility = !(this.effectsEnabled && shell.shaderMat) && cache ? options.fallbackAlpha : 1.0;
    shell.mesh.setEnabled(true);
    if (shell.ringMesh) {
      shell.ringMesh.position.set(groundPos.x, groundPos.y + 0.06, groundPos.z);
      shell.ringMesh.setEnabled(true);
    }
  }

  public setEffectsEnabled(enabled: boolean): void {
    this.effectsEnabled = enabled;
    for (const shellMap of [this.barriers, this.spellShields, this.stases]) {
      for (const shell of shellMap.values()) {
        if (!enabled && shell.fallbackMat) {
          shell.mesh.material = shell.fallbackMat;
        } else if (enabled && shell.shaderMat) {
          shell.mesh.material = shell.shaderMat;
          shell.mesh.visibility = 1.0;
        }
      }
    }
    if (enabled) return;

    for (const ghost of this.ghosts.values()) {
      if (ghost.trail) {
        ghost.trail.dispose();
        ghost.trail = null;
      }
    }
    for (const ex of this.exhausts.values()) {
      if (ex.shackleMesh) ex.shackleMesh.setEnabled(false);
    }
  }

  public updateCurseclawAuraForEntity(entityId: number, groundPos: Vector3, isActive: boolean): void {
    const existing = this.curseclawAuras.get(entityId);
    if (!isActive) {
      if (existing) {
        existing.release();
        this.curseclawAuras.delete(entityId);
      }
      return;
    }

    const preset = resolveBuffAuraPreset('curseclaw');
    if (!preset) return;

    if (!existing) {
      const cache = this.assetCache;
      const mat = this.createMaskOrFallbackMat(
        `curseclaw_aura_mat_${entityId}`,
        preset.runeTexture,
        preset.color,
        0.78
      );
      const mesh = this.acquireGround(`curseclaw_aura_mesh_${entityId}`, preset.diameterMeters, 2);
      mesh.material = mat;
      mesh.visibility = 0.78;

      this.curseclawAuras.set(entityId, {
        entityId,
        mesh,
        material: mat,
        elapsed: 0,
        moteCooldownSec: 0,
        spinSpeed: preset.spinSpeedRadPerSec,
        moteIntervalSec: preset.moteEmitIntervalSec,
        release: () => {
          this.releaseMesh('unit_ground', mesh);
          if (!cache) mat.dispose(true, false);
        },
      });
    }

    const aura = this.curseclawAuras.get(entityId)!;
    aura.mesh.setEnabled(true);
    aura.mesh.position.set(groundPos.x, groundPos.y + 0.06, groundPos.z);
  }

  public spawnCurseclawActivationBurst(position: Vector3): void {
    if (!this.effectsEnabled || !this.particlePool) return;
    const preset = resolveBuffAuraPreset('curseclaw');
    if (!preset) return;

    this.particlePool.spawnRadialBurst({
      position: new Vector3(position.x, position.y + 0.6, position.z),
      textureId: 'vfx_particle_wisp_curl',
      count: preset.activationBurstCount,
      colorCore: preset.coreColor,
      colorEdge: preset.color,
      minSize: 0.25,
      maxSize: 0.55,
      minSpeed: 1.8,
      maxSpeed: 4.5,
      minLifeSec: 0.25,
      maxLifeSec: 0.45,
      emitRadius: 0.4,
      gravityY: 1.2,
    });
  }

  public updateCharmHeart(entityId: number, position: Vector3, isCharmed: boolean): void {
    if (!isCharmed) {
      this.removeCharmHeart(entityId);
      return;
    }

    let heart = this.charmHearts.get(entityId);
    if (!heart) {
      const mat = this.getOrCreateCharmHeartMaterial();
      const mesh = this.acquirePlane(`charm_heart_mesh_${entityId}`, 1.2, 2);
      mesh.material = mat;
      heart = {
        mesh,
        material: mat,
        elapsed: 0,
        release: () => this.releaseMesh('unit_plane', mesh),
      };
      this.charmHearts.set(entityId, heart);
    }

    const yBob = Math.sin(heart.elapsed * 6) * 0.12;
    const pulseScale = 1.2 * (1.0 + Math.sin(heart.elapsed * 6) * 0.08);
    heart.mesh.scaling.set(pulseScale, pulseScale, 1);
    heart.mesh.position.set(position.x, position.y + yBob, position.z);
    heart.mesh.setEnabled(true);
  }

  public removeCharmHeart(entityId: number): void {
    const heart = this.charmHearts.get(entityId);
    if (heart) {
      heart.release();
      this.charmHearts.delete(entityId);
    }
  }

  public updateIgnite(entityId: number, position: Vector3, isIgnited: boolean): void {
    if (!isIgnited) {
      this.removeIgnite(entityId);
      return;
    }

    let ignite = this.ignites.get(entityId);
    if (!ignite) {
      const cache = this.assetCache;
      const pal = SUMMONER_VFX_PALETTES.ignite;
      const mat = this.createMaskOrFallbackMat(
        `ignite_mat_${entityId}`,
        'vfx_particle_flame_ember',
        pal.mid,
        0.95
      );
      const mesh = this.acquirePlane(`ignite_mesh_${entityId}`, 1.05, 2);
      mesh.material = mat;
      mesh.visibility = 0.95;

      ignite = {
        mesh,
        material: mat,
        elapsed: 0,
        moteCooldownSec: 0,
        release: () => {
          this.releaseMesh('unit_plane', mesh);
          if (!cache) mat.dispose(true, false);
        },
      };
      this.ignites.set(entityId, ignite);
    }

    const yBob = Math.sin(ignite.elapsed * 9) * 0.08;
    const flickerScale = 1.05 * (1.0 + Math.sin(ignite.elapsed * 14) * 0.1);
    ignite.mesh.scaling.set(flickerScale * 0.92, flickerScale * 1.15, 1);
    ignite.mesh.position.set(position.x, position.y + yBob + 0.15, position.z);
    ignite.mesh.setEnabled(true);
  }

  public removeIgnite(entityId: number): void {
    const ignite = this.ignites.get(entityId);
    if (ignite) {
      ignite.release();
      this.ignites.delete(entityId);
    }
  }

  public updateBarrier(entityId: number, position: Vector3, hasBarrier: boolean): void {
    this.syncFresnelShell(this.barriers, 'barrier', entityId, hasBarrier, position, position, {
      diameter: 2.15,
      palette: SUMMONER_VFX_PALETTES.barrier,
      fallbackAlpha: 0.34,
    });
  }

  public removeBarrier(entityId: number): void {
    const barrier = this.barriers.get(entityId);
    if (barrier) {
      barrier.release();
      this.barriers.delete(entityId);
    }
  }

  public updateStasis(
    entityId: number,
    groundPos: Vector3,
    centerPos: Vector3,
    isInStasis: boolean
  ): void {
    this.syncFresnelShell(this.stases, 'stasis', entityId, isInStasis, centerPos, groundPos, {
      diameter: 2.25,
      palette: ITEM_BURST_VFX_PRESETS.stasis!.palette,
      fallbackAlpha: 0.32,
      ringTexture: 'vfx_ring_arcane_outer',
      ringDiameter: 2.3,
      ringAlpha: 0.92,
    });
  }

  public updateExhaust(entityId: number, position: Vector3, isExhausted: boolean): void {
    if (!isExhausted) {
      this.removeExhaust(entityId);
      return;
    }

    let exhaust = this.exhausts.get(entityId);
    if (!exhaust) {
      const cache = this.assetCache;
      const pal = SUMMONER_VFX_PALETTES.exhaust;
      const ringMat = this.createMaskOrFallbackMat(
        `exhaust_ring_mat_${entityId}`,
        'vfx_ring_arcane_outer',
        pal.mid,
        0.88
      );
      const ringMesh = this.acquireGround(`exhaust_ring_${entityId}`, 2.45, 1);
      ringMesh.material = ringMat;
      ringMesh.visibility = 0.88;

      const shackleMat = this.createMaskOrFallbackMat(
        `exhaust_shackle_mat_${entityId}`,
        'vfx_rune_circle_swirl',
        pal.core,
        0.72
      );
      const shackleMesh = this.acquireGround(`exhaust_shackle_${entityId}`, 1.75, 2);
      shackleMesh.material = shackleMat;
      shackleMesh.visibility = 0.72;

      exhaust = {
        ringMesh,
        ringMat,
        shackleMesh,
        shackleMat,
        elapsed: 0,
        moteCooldownSec: 0,
        release: () => {
          this.releaseMesh('unit_ground', ringMesh);
          this.releaseMesh('unit_ground', shackleMesh);
          if (!cache) {
            ringMat.dispose(true, false);
            shackleMat.dispose(true, false);
          }
        },
      };
      this.exhausts.set(entityId, exhaust);
    }

    exhaust.ringMesh.position.set(position.x, position.y - 0.65, position.z);
    exhaust.ringMesh.setEnabled(true);
    if (exhaust.shackleMesh) {
      exhaust.shackleMesh.position.set(position.x, position.y + 0.15, position.z);
      exhaust.shackleMesh.setEnabled(this.effectsEnabled);
    }
  }

  public removeExhaust(entityId: number): void {
    const exhaust = this.exhausts.get(entityId);
    if (exhaust) {
      exhaust.release();
      this.exhausts.delete(entityId);
    }
  }

  public updateGhost(entityId: number, position: Vector3, isGhosted: boolean): void {
    if (!isGhosted) {
      this.removeGhost(entityId);
      return;
    }

    let ghost = this.ghosts.get(entityId);
    if (!ghost) {
      const cache = this.assetCache;
      const pal = SUMMONER_VFX_PALETTES.ghost;
      const mistMat = this.createMaskOrFallbackMat(
        `ghost_mist_mat_${entityId}`,
        'vfx_rune_circle_swirl',
        pal.mid,
        0.86
      );
      const mistMesh = this.acquireGround(`ghost_mist_${entityId}`, 2.36, 1);
      mistMesh.material = mistMat;
      mistMesh.visibility = 0.86;

      let trail: VfxRibbonTrail | null = null;
      const trailPreset = PROJECTILE_TRAIL_PRESETS.summoner_ghost;
      if (this.effectsEnabled && cache && trailPreset) {
        trail = VfxRibbonTrail.acquire(
          this.scene,
          cache,
          trailPreset,
          this.scratchGhostTrailPos.set(position.x, position.y + 0.65, position.z),
          `ghost_trail_${entityId}_${this.nextId()}`
        );
      }

      ghost = {
        mistMesh,
        mistMat,
        trail,
        lastFootprintPos: position.clone(),
        elapsed: 0,
        moteCooldownSec: 0,
        release: () => {
          this.releaseMesh('unit_ground', mistMesh);
          if (!cache) mistMat.dispose(true, false);
        },
      };
      this.ghosts.set(entityId, ghost);
    }

    ghost.mistMesh.position.set(position.x, position.y + 0.06, position.z);
    ghost.mistMesh.setEnabled(true);
  }

  public removeGhost(entityId: number): void {
    const ghost = this.ghosts.get(entityId);
    if (ghost) {
      ghost.release();
      if (ghost.trail) {
        this.onFadeGhostTrail(ghost.trail);
      }
      this.ghosts.delete(entityId);
    }
  }

  public updateAttachedPositions(
    entityId: number,
    headPos: Vector3,
    centerPos: Vector3,
    groundPos: Vector3
  ): void {
    const heart = this.charmHearts.get(entityId);
    if (heart) {
      const yBob = Math.sin(heart.elapsed * 5) * 0.12;
      heart.mesh.position.set(headPos.x, headPos.y + yBob, headPos.z);
    }

    const ignite = this.ignites.get(entityId);
    if (ignite) {
      const yBob = Math.sin(ignite.elapsed * 9) * 0.08;
      ignite.mesh.position.set(headPos.x, headPos.y + yBob + 0.15, headPos.z);
    }

    const barrier = this.barriers.get(entityId);
    if (barrier) {
      barrier.mesh.position.set(centerPos.x, centerPos.y, centerPos.z);
    }

    const spellShield = this.spellShields.get(entityId);
    if (spellShield) {
      spellShield.mesh.position.set(centerPos.x, centerPos.y, centerPos.z);
      spellShield.ringMesh?.position.set(groundPos.x, groundPos.y + 0.05, groundPos.z);
    }

    const stasis = this.stases.get(entityId);
    if (stasis) {
      stasis.mesh.position.set(centerPos.x, centerPos.y, centerPos.z);
      stasis.ringMesh?.position.set(groundPos.x, groundPos.y + 0.06, groundPos.z);
    }

    const exhaust = this.exhausts.get(entityId);
    if (exhaust) {
      exhaust.ringMesh.position.set(groundPos.x, groundPos.y + 0.06, groundPos.z);
      exhaust.shackleMesh?.position.set(centerPos.x, centerPos.y + 0.12, centerPos.z);
    }

    const ghost = this.ghosts.get(entityId);
    if (ghost) {
      ghost.mistMesh.position.set(groundPos.x, groundPos.y + 0.06, groundPos.z);
      if (this.effectsEnabled && ghost.trail) {
        ghost.trail.addPoint(
          this.scratchGhostTrailPos.set(centerPos.x, centerPos.y - 0.1, centerPos.z)
        );
      }
      const dist = Vector3.Distance(groundPos, ghost.lastFootprintPos);
      if (dist >= 0.55) {
        ghost.lastFootprintPos.copyFrom(groundPos);
        this.onSpawnGhostFootstep(groundPos);
      }
    }

    const entAuras = this.itemAurasByEntity.get(entityId);
    if (entAuras) {
      for (let i = 0; i < entAuras.length; i++) {
        const aura = entAuras[i]!;
        const base = aura.anchor === 'center' ? centerPos : groundPos;
        aura.x = base.x;
        aura.y = base.y + aura.yOffset;
        aura.z = base.z;
      }
    }

    const curseclaw = this.curseclawAuras.get(entityId);
    if (curseclaw) {
      curseclaw.mesh.position.set(groundPos.x, groundPos.y + 0.06, groundPos.z);
    }
  }

  private unlinkEntityAura(entityId: number, aura: ActiveItemAuraVfx): void {
    const list = this.itemAurasByEntity.get(entityId);
    if (!list) return;
    const idx = list.indexOf(aura);
    if (idx !== -1) {
      const last = list.pop()!;
      if (idx < list.length) list[idx] = last;
    }
    if (list.length === 0) {
      this.itemAurasByEntity.delete(entityId);
    }
  }

  private syncItemAura(
    entityId: number,
    slotKey: string,
    presetKey: string | null,
    groundPos: Vector3,
    centerPos: Vector3
  ): void {
    const key = `${entityId}:${slotKey}`;
    const preset = presetKey ? ITEM_STATUS_AURA_PRESETS[presetKey] : undefined;
    if (!preset || !presetKey) {
      const existing = this.itemAuras.get(key);
      if (existing) {
        this.unlinkEntityAura(entityId, existing);
        this.itemAuras.delete(key);
      }
      return;
    }

    let aura = this.itemAuras.get(key);
    if (!aura) {
      const base = preset.anchor === 'center' ? centerPos : groundPos;
      aura = {
        entityId,
        slotKey,
        presetKey,
        textureId: preset.textureId,
        x: base.x,
        y: base.y + preset.yOffset,
        z: base.z,
        rotationY: 0,
        colorR: preset.color.r,
        colorG: preset.color.g,
        colorB: preset.color.b,
        baseDiameter: preset.diameterMeters,
        elapsed: 0,
        anchor: preset.anchor,
        yOffset: preset.yOffset,
        spinSpeed: preset.spinSpeed,
        pulseAmp: preset.pulseAmp,
        baseAlpha: preset.baseAlpha,
        moteCooldownSec: 0,
        moteIntervalSec: preset.moteIntervalSec,
        moteTexture: preset.moteTexture,
        moteCoreColor: preset.coreColor.clone(),
        moteEdgeColor: preset.color.clone(),
        moteMinSize: preset.moteMinSize,
        moteMaxSize: preset.moteMaxSize,
        moteEmitRadius: preset.moteEmitRadius,
        moteSpeed: preset.moteSpeed,
        moteGravityY: preset.moteGravityY,
        moteUpBias: preset.moteUpBias,
      };
      this.itemAuras.set(key, aura);
      let list = this.itemAurasByEntity.get(entityId);
      if (!list) {
        list = [];
        this.itemAurasByEntity.set(entityId, list);
      }
      list.push(aura);
      return;
    }

    if (aura.presetKey !== presetKey) {
      aura.presetKey = presetKey;
      aura.textureId = preset.textureId;
      aura.colorR = preset.color.r;
      aura.colorG = preset.color.g;
      aura.colorB = preset.color.b;
      aura.baseDiameter = preset.diameterMeters;
      aura.anchor = preset.anchor;
      aura.yOffset = preset.yOffset;
      aura.spinSpeed = preset.spinSpeed;
      aura.pulseAmp = preset.pulseAmp;
      aura.baseAlpha = preset.baseAlpha;
      aura.moteIntervalSec = preset.moteIntervalSec;
      aura.moteTexture = preset.moteTexture;
      aura.moteCoreColor.copyFrom(preset.coreColor);
      aura.moteEdgeColor.copyFrom(preset.color);
      aura.moteMinSize = preset.moteMinSize;
      aura.moteMaxSize = preset.moteMaxSize;
      aura.moteEmitRadius = preset.moteEmitRadius;
      aura.moteSpeed = preset.moteSpeed;
      aura.moteGravityY = preset.moteGravityY;
      aura.moteUpBias = preset.moteUpBias;
    }

    const base = aura.anchor === 'center' ? centerPos : groundPos;
    aura.x = base.x;
    aura.y = base.y + aura.yOffset;
    aura.z = base.z;
  }

  public updateItemAndStatusAuras(
    entityId: number,
    groundPos: Vector3,
    centerPos: Vector3,
    effects?: {
      activePotionItemId?: string;
      activeElixirItemId?: string;
      hasSpellShield?: boolean;
      extraAuraKeys?: readonly string[];
    }
  ): void {
    const hasAnyEffect =
      effects !== undefined &&
      Boolean(
        effects.activePotionItemId ||
        effects.activeElixirItemId ||
        effects.hasSpellShield ||
        (effects.extraAuraKeys && effects.extraAuraKeys.length > 0)
      );
    if (!hasAnyEffect && !this.entitiesWithItemOrShieldAuras.has(entityId)) return;
    if (hasAnyEffect) {
      this.entitiesWithItemOrShieldAuras.add(entityId);
    } else {
      this.entitiesWithItemOrShieldAuras.delete(entityId);
    }

    this.syncItemAura(
      entityId,
      'potion',
      resolvePotionAuraKey(effects?.activePotionItemId),
      groundPos,
      centerPos
    );
    this.syncItemAura(
      entityId,
      'elixir',
      resolveElixirAuraKey(effects?.activeElixirItemId),
      groundPos,
      centerPos
    );
    this.syncFresnelShell(
      this.spellShields,
      'spell_shield',
      entityId,
      Boolean(effects?.hasSpellShield),
      centerPos,
      groundPos,
      {
        diameter: 2.35,
        palette: SPELL_SHIELD_PALETTE,
        fallbackAlpha: 0.3,
        ringTexture: 'vfx_ring_arcane_outer',
        ringDiameter: 2.1,
        ringAlpha: 0.72,
      }
    );

    const prevExtraKeys = this.activeDynamicAuraKeys.get(entityId);
    const nextExtraKeys = new Set<string>();
    if (effects?.extraAuraKeys) {
      for (const auraKey of effects.extraAuraKeys) {
        if (auraKey in ITEM_STATUS_AURA_PRESETS) {
          nextExtraKeys.add(auraKey);
        }
      }
    }
    if (prevExtraKeys) {
      for (const prevKey of prevExtraKeys) {
        if (!nextExtraKeys.has(prevKey)) {
          this.syncItemAura(entityId, `badge:${prevKey}`, null, groundPos, centerPos);
        }
      }
    }
    for (const nextKey of nextExtraKeys) {
      this.syncItemAura(entityId, `badge:${nextKey}`, nextKey, groundPos, centerPos);
    }
    if (nextExtraKeys.size > 0) {
      this.activeDynamicAuraKeys.set(entityId, nextExtraKeys);
    } else {
      this.activeDynamicAuraKeys.delete(entityId);
    }
  }

  public removeEntity(entityId: number): void {
    this.removeCharmHeart(entityId);
    this.removeIgnite(entityId);
    this.removeBarrier(entityId);
    this.removeExhaust(entityId);
    this.removeGhost(entityId);

    const spellShield = this.spellShields.get(entityId);
    if (spellShield) {
      spellShield.release();
      this.spellShields.delete(entityId);
    }

    const stasis = this.stases.get(entityId);
    if (stasis) {
      stasis.release();
      this.stases.delete(entityId);
    }

    const cc = this.curseclawAuras.get(entityId);
    if (cc) {
      cc.release();
      this.curseclawAuras.delete(entityId);
    }

    this.entitiesWithItemOrShieldAuras.delete(entityId);
    this.activeDynamicAuraKeys.delete(entityId);
    const entAuras = this.itemAurasByEntity.get(entityId);
    if (entAuras) {
      for (let i = 0; i < entAuras.length; i++) {
        const aura = entAuras[i]!;
        this.itemAuras.delete(`${entityId}:${aura.slotKey}`);
      }
      this.itemAurasByEntity.delete(entityId);
    }
  }

  private stepFresnelShellMap(
    map: Map<number, ActiveFresnelShellVfx>,
    dt: number,
    palette: SpellVfxPalette,
    moteTexture: VfxTextureId,
    moteIntervalSec: number,
    moteMinSize: number,
    moteMaxSize: number
  ): void {
    for (const shell of map.values()) {
      shell.elapsed += dt;
      if (this.effectsEnabled && shell.shaderMat) {
        shell.shaderMat.setFloat('uTime', shell.elapsed * 1.4);
      }
      if (shell.ringMesh) {
        shell.ringMesh.rotation.y += dt * 1.1;
      }
      if (this.effectsEnabled && this.particlePool && moteIntervalSec > 0) {
        shell.moteCooldownSec -= dt;
        if (shell.moteCooldownSec <= 0) {
          shell.moteCooldownSec = moteIntervalSec;
          this.particlePool.emitMotes({
            position: shell.mesh.position,
            textureId: moteTexture,
            count: 1,
            colorCore: palette.core,
            colorEdge: palette.mid,
            minSize: moteMinSize,
            maxSize: moteMaxSize,
            minSpeed: 0.7,
            maxSpeed: 1.5,
            minLifeSec: 0.3,
            maxLifeSec: 0.55,
            emitRadius: 0.72,
            gravityY: 0.65,
            directionUpBias: 0.6,
          });
        }
      }
    }
  }

  public update(dt: number): void {
    if (this.curseclawAuras.size > 0) {
      const curseclawPreset = resolveBuffAuraPreset('curseclaw');
      for (const aura of this.curseclawAuras.values()) {
        aura.elapsed += dt;
        aura.mesh.rotation.y += aura.spinSpeed * dt;
        aura.mesh.visibility = 0.65 + Math.sin(aura.elapsed * 4.5) * 0.14;
        if (this.effectsEnabled && this.particlePool && curseclawPreset) {
          aura.moteCooldownSec -= dt;
          if (aura.moteCooldownSec <= 0) {
            aura.moteCooldownSec = aura.moteIntervalSec;
            this.particlePool.emitMotes({
              position: aura.mesh.position,
              textureId: 'vfx_particle_wisp_curl',
              count: 1,
              colorCore: curseclawPreset.coreColor,
              colorEdge: curseclawPreset.color,
              minSize: 0.18,
              maxSize: 0.34,
              minSpeed: 0.8,
              maxSpeed: 1.8,
              minLifeSec: 0.3,
              maxLifeSec: 0.55,
              emitRadius: 0.65,
              gravityY: 1.0,
              directionUpBias: 0.9,
            });
          }
        }
      }
    }

    for (const heart of this.charmHearts.values()) {
      heart.elapsed += dt;
    }

    if (this.ignites.size > 0) {
      const ignitePal = SUMMONER_VFX_PALETTES.ignite;
      for (const ignite of this.ignites.values()) {
        ignite.elapsed += dt;
        if (this.effectsEnabled && this.particlePool) {
          ignite.moteCooldownSec -= dt;
          if (ignite.moteCooldownSec <= 0) {
            ignite.moteCooldownSec = 0.09;
            this.particlePool.emitMotes({
              position: ignite.mesh.position,
              textureId: 'vfx_particle_flame_ember',
              count: 1,
              colorCore: ignitePal.core,
              colorEdge: ignitePal.mid,
              minSize: 0.24,
              maxSize: 0.48,
              minSpeed: 1.2,
              maxSpeed: 2.6,
              minLifeSec: 0.28,
              maxLifeSec: 0.52,
              emitRadius: 0.38,
              gravityY: 1.1,
              directionUpBias: 1.2,
              angularSpeed: 1.5,
            });
          }
        }
      }
    }

    if (this.barriers.size > 0) {
      this.stepFresnelShellMap(
        this.barriers,
        dt,
        SUMMONER_VFX_PALETTES.barrier,
        'vfx_particle_soft_glow',
        0.22,
        0.16,
        0.3
      );
    }
    if (this.spellShields.size > 0) {
      this.stepFresnelShellMap(
        this.spellShields,
        dt,
        SPELL_SHIELD_PALETTE,
        'vfx_particle_wisp_curl',
        0.28,
        0.16,
        0.3
      );
    }
    if (this.stases.size > 0) {
      this.stepFresnelShellMap(
        this.stases,
        dt,
        ITEM_BURST_VFX_PRESETS.stasis!.palette,
        'vfx_particle_spark_shard',
        0.14,
        0.18,
        0.34
      );
    }

    if (this.exhausts.size > 0) {
      const exPal = SUMMONER_VFX_PALETTES.exhaust;
      for (const exhaust of this.exhausts.values()) {
        exhaust.elapsed += dt;
        exhaust.ringMesh.rotation.y += dt * 1.1;
        if (exhaust.shackleMesh && this.effectsEnabled) {
          const bob = Math.sin(exhaust.elapsed * 5.0) * 0.08;
          const s = (0.95 + bob) * 1.75;
          exhaust.shackleMesh.scaling.set(s, 1, s);
        }
        if (this.effectsEnabled && this.particlePool) {
          exhaust.moteCooldownSec -= dt;
          if (exhaust.moteCooldownSec <= 0) {
            exhaust.moteCooldownSec = 0.16;
            this.particlePool.emitMotes({
              position: exhaust.ringMesh.position,
              textureId: 'vfx_particle_wisp_curl',
              count: 1,
              colorCore: exPal.core,
              colorEdge: exPal.mid,
              minSize: 0.2,
              maxSize: 0.36,
              minSpeed: 0.8,
              maxSpeed: 1.6,
              minLifeSec: 0.32,
              maxLifeSec: 0.55,
              emitRadius: 0.72,
              emitHeight: 1.2,
              gravityY: -0.9,
              directionUpBias: -0.4,
            });
          }
        }
      }
    }

    if (this.ghosts.size > 0) {
      const ghostPal = SUMMONER_VFX_PALETTES.ghost;
      for (const ghost of this.ghosts.values()) {
        ghost.elapsed += dt;
        ghost.mistMesh.rotation.y += dt * 2.8;
        ghost.mistMesh.visibility = 0.72 + Math.sin(ghost.elapsed * 6.0) * 0.12;
        if (this.effectsEnabled && this.particlePool) {
          ghost.moteCooldownSec -= dt;
          if (ghost.moteCooldownSec <= 0) {
            ghost.moteCooldownSec = 0.12;
            this.particlePool.emitMotes({
              position: ghost.mistMesh.position,
              textureId: 'vfx_particle_wisp_curl',
              count: 1,
              colorCore: ghostPal.core,
              colorEdge: ghostPal.mid,
              minSize: 0.22,
              maxSize: 0.42,
              minSpeed: 1.0,
              maxSpeed: 2.2,
              minLifeSec: 0.28,
              maxLifeSec: 0.52,
              emitRadius: 0.62,
              gravityY: 0.8,
              directionUpBias: 0.8,
            });
          }
        }
      }
    }

    this.itemAuraBatch.beginFrame();
    for (const aura of this.itemAuras.values()) {
      aura.elapsed += dt;
      aura.rotationY += aura.spinSpeed * dt;
      const s =
        aura.pulseAmp > 0
          ? aura.baseDiameter * (1 + Math.sin(aura.elapsed * 5) * aura.pulseAmp)
          : aura.baseDiameter;
      const alpha = Math.max(0, Math.min(1, aura.baseAlpha + Math.sin(aura.elapsed * 4.5) * 0.09));
      this.itemAuraBatch.push(
        aura.textureId,
        aura.x,
        aura.y,
        aura.z,
        aura.rotationY,
        s,
        aura.colorR,
        aura.colorG,
        aura.colorB,
        alpha
      );
      if (this.effectsEnabled && this.particlePool && aura.moteIntervalSec > 0) {
        aura.moteCooldownSec -= dt;
        if (aura.moteCooldownSec <= 0) {
          aura.moteCooldownSec = aura.moteIntervalSec;
          this.scratchMotePos.set(aura.x, aura.y, aura.z);
          this.particlePool.emitMotes({
            position: this.scratchMotePos,
            textureId: aura.moteTexture,
            count: 1,
            colorCore: aura.moteCoreColor,
            colorEdge: aura.moteEdgeColor,
            minSize: aura.moteMinSize,
            maxSize: aura.moteMaxSize,
            minSpeed: aura.moteSpeed * 0.7,
            maxSpeed: aura.moteSpeed * 1.25,
            minLifeSec: 0.28,
            maxLifeSec: 0.56,
            emitRadius: aura.moteEmitRadius,
            gravityY: aura.moteGravityY,
            directionUpBias: aura.moteUpBias,
          });
        }
      }
    }
    this.itemAuraBatch.endFrame();
  }

  public dispose(): void {
    for (const aura of this.curseclawAuras.values()) {
      aura.release();
    }
    this.curseclawAuras.clear();

    for (const heart of this.charmHearts.values()) {
      heart.release();
    }
    this.charmHearts.clear();
    this.charmHeartMat?.dispose(true, false);
    this.charmHeartMat = null;
    this.charmHeartTex?.dispose();
    this.charmHeartTex = null;

    for (const ignite of this.ignites.values()) {
      ignite.release();
    }
    this.ignites.clear();

    for (const shellMap of [this.barriers, this.spellShields, this.stases]) {
      for (const shell of shellMap.values()) {
        shell.release();
      }
      shellMap.clear();
    }

    for (const exhaust of this.exhausts.values()) {
      exhaust.release();
    }
    this.exhausts.clear();

    this.itemAuras.clear();
    this.itemAurasByEntity.clear();
    this.itemAuraBatch.dispose();
    this.entitiesWithItemOrShieldAuras.clear();
    this.activeDynamicAuraKeys.clear();

    for (const ghost of this.ghosts.values()) {
      ghost.release();
      ghost.trail?.dispose();
    }
    this.ghosts.clear();
  }
}
