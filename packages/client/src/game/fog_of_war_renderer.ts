import {
  FOW_GRID_CELL_SIZE_METERS,
  MapDefinition,
  VisionMapIndex,
  VisionObserver,
  VisionRevealZone,
  buildVisionMapIndex,
  computeVisibilityMaskGrid,
} from '@zoonexus/shared';
import {
  Material,
  MaterialDefines,
  MaterialPluginBase,
  PBRBaseMaterial,
  RawTexture,
  Scene,
  ShaderStore,
  Texture,
  UniformBuffer,
} from '@babylonjs/core';
import { MinimapFogMaskData } from './minimap_types';
import { SurfaceSetting } from './graphics_settings';

// Use Babylon's complete PBR light calculation wherever a lantern contributes.
// glTF falloff is exactly zero outside its range, and fog hides its direct light.
import { pbrPixelShader } from '@babylonjs/core/Shaders/pbr.fragment';
import { pbrVertexShader } from '@babylonjs/core/Shaders/pbr.vertex';
import { lightFragment } from '@babylonjs/core/Shaders/ShadersInclude/lightFragment';

const localLightGuard = '(defined(SPOTLIGHT{X}) || defined(POINTLIGHT{X})) && defined(LIGHT_FALLOFF_GLTF{X})';
ShaderStore.IncludesShadersStore['arenaLightFragment'] = `
#if {X} > 1 && defined(DIRLIGHT{X}) && defined(SHADOW{X}) && defined(DIRLIGHT1) && defined(SHADOWPCF{X}) && defined(SHADOWLOWQUALITY{X})
  shadow = fowVis > 0.0
    ? computeShadowWithPCF1(vPositionFromLight{X}, vDepthMetric{X}, shadowTexture{X}, light{X}.shadowsInfo.x, light{X}.shadowsInfo.w)
    : 1.0;
  float hvActorRatio{X} = light{X}.vLightDiffuse.r / max(light1.vLightDiffuse.r, 1e-4);
  aggShadow += shadow;
  numLights += 1.0;
  diffuseBase += hvMoonDiff * (hvActorRatio{X} * shadow);
  #ifdef SPECULARTERM
    specularBase += hvMoonSpec * (hvActorRatio{X} * shadow);
  #endif
#elif defined(LIGHT{X}) && ${localLightGuard} && !defined(SHADOW{X}) && defined(PBR) && !defined(SHADOWONLY) && !defined(LIGHTMAP) && !defined(PROJECTEDLIGHTTEXTURE{X}) && !defined(IESLIGHTTEXTURE{X})
{
  vec3 lampOffset = light{X}.vLightData.xyz - vPositionW;
  vec4 lampFalloff = light{X}.vLightFalloff;
  float lampDistSq = dot(lampOffset, lampOffset);
  if (fowVis > 0.0 && lampDistSq * lampFalloff.y < 1.0) {
    float lampInvDist = inversesqrt(max(lampDistSq, 1e-6));
    vec3 lampL = lampOffset * lampInvDist;
    float lampNdotL = max(dot(normalW, lampL), 0.0);
    if (lampNdotL > 0.0) {
      float lampAtten = computeDistanceLightFalloff_GLTF(lampDistSq, lampFalloff.y) * fowVis;
      #ifdef SPOTLIGHT{X}
        vec3 lampDir = light{X}.vLightDirection.xyz;
        float lampCone = clamp(dot(-lampDir, lampL) * lampFalloff.z + lampFalloff.w, 0.0, 1.0);
        lampAtten *= lampCone * lampCone;
      #endif
      diffuseBase += light{X}.vLightDiffuse.rgb * (lampAtten * lampNdotL * (1.0 / PI));
    }
  }
}
#else
#if ${localLightGuard}
vec3 lampOffset{X} = light{X}.vLightData.xyz - vPositionW;
float lampDistSq{X} = dot(lampOffset{X}, lampOffset{X});
bool lampActive{X} = fowVis > 0.0 && lampDistSq{X} * light{X}.vLightFalloff.y < 1.0;
#ifdef SPOTLIGHT{X}
lampActive{X} = lampActive{X} && dot(-light{X}.vLightDirection.xyz, lampOffset{X}) * inversesqrt(max(lampDistSq{X}, 1e-6)) * light{X}.vLightFalloff.z + light{X}.vLightFalloff.w > 0.0;
#endif
if (lampActive{X}) {
#endif
${lightFragment.shader}
#if {X} == 1 && defined(DIRLIGHT1)
  hvMoonDiff = info.diffuse;
  #ifdef SPECULARTERM
    hvMoonSpec = info.specular;
  #endif
#endif
#if ${localLightGuard}
}
#endif
#endif
`;
ShaderStore.ShadersStore['arenaPbrVertexShader'] = pbrVertexShader.shader;
ShaderStore.ShadersStore['arenaPbrPixelShader'] = pbrPixelShader.shader.replace(
  '#include<lightFragment>', '#include<arenaLightFragment>'
);

class FogOfWarMaterialPlugin extends MaterialPluginBase {
  private readonly owner: FogOfWarRenderer;
  private readonly isPbr: boolean;
  private readonly isMatteCandidate: boolean;
  private readonly isPropAtlas: boolean;
  private surfaceQuality: SurfaceSetting;

  constructor(material: Material, owner: FogOfWarRenderer, surfaceQuality: SurfaceSetting) {
    super(material, 'FogOfWar', 200, { FOW_ENABLED: true, HV_MATTE: false, HV_LAMBERT: false }, true, true);
    this.owner = owner;
    this.isPbr = material instanceof PBRBaseMaterial;
    this.surfaceQuality = surfaceQuality;
    const n = material.name;
    this.isMatteCandidate =
      this.isPbr &&
      !n.includes('Water') &&
      !n.includes('WetStone') &&
      (n.startsWith('bush_mat_') ||
        n.startsWith('Mat_JungleGround') ||
        n.startsWith('Mat_Foundation') ||
        n.startsWith('Mat_CliffRock') ||
        n.startsWith('Mat_TopLane') ||
        n.startsWith('Mat_CropSoil') ||
        n.startsWith('Mat_CreekSilt') ||
        n.startsWith('Mat_BorderWall'));
    this.isPropAtlas = this.isPbr && n.startsWith('Mat_PropAtlas');
    if (this.isPbr) material.customShaderNameResolve = () => 'arenaPbr';
  }

  public setSurfaceQuality(surfaceQuality: SurfaceSetting): void {
    this.surfaceQuality = surfaceQuality;
    this.markAllDefinesAsDirty();
  }

  public override getClassName(): string {
    return 'FogOfWarMaterialPlugin';
  }

  public override collectDefines(defines: {
    [name: string]: { type: string; default: unknown };
  }): void {
    defines['FOW_ENABLED'] = { type: 'boolean', default: true };
    defines['HV_MATTE'] = { type: 'boolean', default: false };
    defines['HV_LAMBERT'] = { type: 'boolean', default: false };
  }

  public override prepareDefines(
    defines: MaterialDefines
  ): void {
    defines['FOW_ENABLED'] = true;
    if (this.surfaceQuality === 'high') {
      defines['HV_MATTE'] = false;
      defines['HV_LAMBERT'] = false;
    } else if (this.surfaceQuality === 'medium') {
      defines['HV_MATTE'] = false;
      defines['HV_LAMBERT'] = this.isMatteCandidate || this.isPropAtlas;
    } else {
      defines['HV_MATTE'] = this.isMatteCandidate;
      defines['HV_LAMBERT'] = !this.isMatteCandidate && this.isPropAtlas;
    }
  }

  public override getSamplers(samplers: string[]): void {
    samplers.push('fowMaskSampler');
  }

  public override getUniforms(): {
    ubo: Array<{ name: string; size: number; type: string }>;
  } {
    return {
      ubo: [
        { name: 'fowBounds', size: 4, type: 'vec4' },
      ],
    };
  }

  public override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    uniformBuffer.updateFloat4(
      'fowBounds',
      this.owner.boundsMinX,
      this.owner.boundsMinZ,
      this.owner.invGridWidth,
      this.owner.invGridDepth
    );
    uniformBuffer.setTexture('fowMaskSampler', this.owner.maskTexture);
  }

  public override getCustomCode(
    shaderType: string
  ): { [pointName: string]: string } | null {
    if (shaderType !== 'fragment') {
      return null;
    }

    const colorVar = this.isPbr ? 'finalColor' : 'color';
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: 'uniform sampler2D fowMaskSampler;',
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
#ifdef HV_MATTE
  #define diffuseBRDF_Burley(nl, nv, vh, r) (1.0 / PI)
  #define computeSpecularLighting(i, n, r0, r90, g, lc) vec3(0.0)
#elif defined(HV_LAMBERT)
  #define diffuseBRDF_Burley(nl, nv, vh, r) (1.0 / PI)
#endif
  vec3 hvMoonDiff = vec3(0.0);
  vec3 hvMoonSpec = vec3(0.0);
  vec2 fowUv = (vPositionW.xz - fowBounds.xy) * fowBounds.zw;
  float fowInBounds = step(0.0, fowUv.x) * step(fowUv.x, 1.0) * step(0.0, fowUv.y) * step(fowUv.y, 1.0);
  float fowSample = texture2D(fowMaskSampler, clamp(fowUv, 0.0, 1.0)).r;
  float fowVis = mix(1.0, smoothstep(0.08, 0.92, fowSample), fowInBounds);`,
      // Match each expanded light block before its shadow and lighting accumulation.
      // Babylon substitutes each capture once, so repeat the light index captures.
      [String.raw`!#ifdef SHADOW(((\d+)))\s*#ifdef SHADOWCSM\1\s*for`]: `
#if defined(SPOTLIGHT$1) || defined(POINTLIGHT$2)
#ifndef SHADOWONLY
#if !defined(LIGHTMAP) || !defined(LIGHTMAPEXCLUDED$3)
  info.diffuse *= fowVis;
  #ifdef SPECULARTERM
    info.specular *= fowVis;
  #endif
  #ifdef CLEARCOAT
    info.clearCoat *= fowVis;
  #endif
  #ifdef SHEEN
    info.sheen *= fowVis;
  #endif
#endif
#endif
#endif
$0`,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: 'finalEmissive *= fowVis;',
      [String.raw`!#ifdef DIFFUSEFRESNEL\s*float diffuseFresnelTerm`]: 'emissiveColor *= fowVis;\n$0',
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
  float fowLuma = dot(${colorVar}.rgb, vec3(0.299, 0.587, 0.114));
  vec3 fowShadow = mix(${colorVar}.rgb, vec3(fowLuma), 0.32) * vec3(0.58, 0.61, 0.70);
  ${colorVar}.rgb = mix(fowShadow, ${colorVar}.rgb, fowVis);`,
    };
  }
}

/**
 * Renders world-space Fog of War darkening directly onto terrain, walls, bushes,
 * and structures using a low-frequency 2D visibility grid uploaded as a RawTexture.
 */
export class FogOfWarRenderer {
  public readonly boundsMinX: number;
  public readonly boundsMinZ: number;
  public readonly invGridWidth: number;
  public readonly invGridDepth: number;
  public readonly texelStepX: number;
  public readonly texelStepY: number;
  public readonly maskTexture: RawTexture;

  private readonly visionIndex: VisionMapIndex;
  private readonly cols: number;
  private readonly rows: number;
  private readonly cellSize: number;
  private readonly gridBounds: MapDefinition['bounds'];

  private readonly targetMask: Uint8Array;
  private readonly staticMask: Uint8Array;
  private readonly currentMaskFloat: Float32Array;
  private readonly uploadMask: Uint8Array;
  private readonly gpuMask: Uint8Array;

  private readonly attachedMaterials = new Set<Material>();
  private readonly plugins = new Map<Material, FogOfWarMaterialPlugin>();
  private surfaceQuality: SurfaceSetting;
  private hasInitializedMask = false;
  private readonly fadingCells: number[] = [];
  private recomputeTimer = 0;
  private fadeAccumSec = 0;
  private maskVersion = 0;
  private hasStaticMask = false;
  private readonly lastStaticCheck: Array<{ x: number; z: number; r: number; ts: number }> = [];
  private lastStaticCount = 0;
  private readonly lastMobileCheck: Array<{ x: number; z: number; r: number }> = [];
  private lastMobileCount = 0;
  private readonly lastRevealZones: VisionRevealZone[] = [];
  private lastRevealCount = 0;
  private readonly maskSnapshot: MinimapFogMaskData;

  constructor(
    scene: Scene,
    map: MapDefinition,
    materials: readonly Material[],
    surfaceQuality: SurfaceSetting = 'high'
  ) {
    this.surfaceQuality = surfaceQuality;
    this.visionIndex = buildVisionMapIndex(map);
    this.cellSize = FOW_GRID_CELL_SIZE_METERS;
    this.gridBounds = map.bounds;

    const rawWidth = Math.max(1, map.bounds.max.x - map.bounds.min.x);
    const rawDepth = Math.max(1, map.bounds.max.z - map.bounds.min.z);
    this.cols = Math.max(1, Math.ceil(rawWidth / this.cellSize));
    this.rows = Math.max(1, Math.ceil(rawDepth / this.cellSize));

    this.boundsMinX = map.bounds.min.x;
    this.boundsMinZ = map.bounds.min.z;
    this.invGridWidth = 1.0 / (this.cols * this.cellSize);
    this.invGridDepth = 1.0 / (this.rows * this.cellSize);
    this.texelStepX = 0.85 / this.cols;
    this.texelStepY = 0.85 / this.rows;

    const cellCount = this.cols * this.rows;
    this.targetMask = new Uint8Array(cellCount);
    this.staticMask = new Uint8Array(cellCount);
    this.currentMaskFloat = new Float32Array(cellCount);
    this.uploadMask = new Uint8Array(cellCount);
    this.gpuMask = new Uint8Array(cellCount);

    this.maskTexture = RawTexture.CreateLuminanceTexture(
      this.gpuMask,
      this.cols,
      this.rows,
      scene,
      false,
      false,
      Texture.BILINEAR_SAMPLINGMODE
    );
    this.maskTexture.wrapU = Texture.CLAMP_ADDRESSMODE;
    this.maskTexture.wrapV = Texture.CLAMP_ADDRESSMODE;

    this.maskSnapshot = {
      cols: this.cols,
      rows: this.rows,
      boundsMinX: this.boundsMinX,
      boundsMinZ: this.boundsMinZ,
      gridWidthMeters: this.cols * this.cellSize,
      gridDepthMeters: this.rows * this.cellSize,
      data: this.uploadMask,
      version: 0,
    };

    this.attachMaterials(materials);
  }

  public getVisionIndex(): VisionMapIndex {
    return this.visionIndex;
  }

  public needsRecompute(): boolean {
    return !this.hasInitializedMask || this.recomputeTimer <= 0;
  }

  /** Pre-soften the low-res fog grid on CPU so fragments only need one bilinear texture fetch. */
  private syncGpuMask(minRow = 0, maxRow = this.rows - 1, minCol = 0, maxCol = this.cols - 1): void {
    const src = this.uploadMask;
    const dst = this.gpuMask;
    const cols = this.cols;
    const rows = this.rows;
    const r0 = Math.max(0, minRow - 1);
    const r1 = Math.min(rows - 1, maxRow + 1);
    const c0 = Math.max(0, minCol - 1);
    const c1 = Math.min(cols - 1, maxCol + 1);
    for (let r = r0; r <= r1; r++) {
      const rowOffset = r * cols;
      const upOffset = (r > 0 ? r - 1 : 0) * cols;
      const downOffset = (r + 1 < rows ? r + 1 : rows - 1) * cols;
      for (let c = c0; c <= c1; c++) {
        const left = c > 0 ? c - 1 : 0;
        const right = c + 1 < cols ? c + 1 : cols - 1;
        const idx = rowOffset + c;
        dst[idx] =
          (src[idx]! * 4 + src[rowOffset + left]! + src[rowOffset + right]! + src[upOffset + c]! + src[downOffset + c]! + 4) >> 3;
      }
    }
    this.maskTexture.update(dst);
    this.maskVersion++;
  }

  public getMaskSnapshot(): MinimapFogMaskData {
    this.maskSnapshot.version = this.maskVersion;
    return this.maskSnapshot;
  }

  public attachMaterials(materials: readonly Material[]): void {
    for (const mat of materials) {
      if (this.attachedMaterials.has(mat)) continue;
      this.attachedMaterials.add(mat);
      this.plugins.set(mat, new FogOfWarMaterialPlugin(mat, this, this.surfaceQuality));
    }
  }

  public setSurfaceQuality(surfaceQuality: SurfaceSetting): void {
    if (this.surfaceQuality === surfaceQuality) return;
    this.surfaceQuality = surfaceQuality;
    for (const plugin of this.plugins.values()) {
      plugin.setSurfaceQuality(surfaceQuality);
    }
  }

  private areStaticObserversDirty(observers: readonly VisionObserver[]): boolean {
    if (!this.hasStaticMask || observers.length !== this.lastStaticCount) return true;
    for (let i = 0; i < observers.length; i++) {
      const o = observers[i]!;
      const prev = this.lastStaticCheck[i]!;
      const ts = o.trueSightRadius ?? 0;
      if (
        Math.abs(o.position.x - prev.x) > 0.05 ||
        Math.abs(o.position.z - prev.z) > 0.05 ||
        Math.abs(o.visionRadius - prev.r) > 0.05 ||
        Math.abs(ts - prev.ts) > 0.05
      ) {
        return true;
      }
    }
    return false;
  }

  private storeStaticObservers(observers: readonly VisionObserver[]): void {
    this.hasStaticMask = true;
    this.lastStaticCount = observers.length;
    for (let i = 0; i < observers.length; i++) {
      const o = observers[i]!;
      const ts = o.trueSightRadius ?? 0;
      let slot = this.lastStaticCheck[i];
      if (!slot) {
        slot = { x: o.position.x, z: o.position.z, r: o.visionRadius, ts };
        this.lastStaticCheck.push(slot);
      } else {
        slot.x = o.position.x;
        slot.z = o.position.z;
        slot.r = o.visionRadius;
        slot.ts = ts;
      }
    }
  }

  private areMobileObserversDirty(
    mobileObservers: readonly VisionObserver[],
    revealZones: readonly VisionRevealZone[]
  ): boolean {
    if (mobileObservers.length !== this.lastMobileCount) return true;
    if (revealZones.length !== this.lastRevealCount) return true;

    for (let i = 0; i < mobileObservers.length; i++) {
      const obs = mobileObservers[i]!;
      const prev = this.lastMobileCheck[i]!;
      const dx = obs.position.x - prev.x;
      const dz = obs.position.z - prev.z;
      if (dx * dx + dz * dz > 0.0625 || Math.abs(obs.visionRadius - prev.r) > 0.05) {
        return true;
      }
    }

    for (let i = 0; i < revealZones.length; i++) {
      const z = revealZones[i]!;
      const pz = this.lastRevealZones[i]!;
      if (Math.abs(z.x - pz.x) > 0.25 || Math.abs(z.z - pz.z) > 0.25 || Math.abs(z.radius - pz.radius) > 0.1) {
        return true;
      }
    }

    return false;
  }

  /**
   * Recomputes the target visibility mask on the CPU at up to 10Hz (or immediately on first frame),
   * reusing a pre-baked static mask for stationary structures and smooth per-frame GPU blending.
   */
  public updateVisibility(
    staticObservers: readonly VisionObserver[],
    mobileObservers: readonly VisionObserver[],
    revealZones: readonly VisionRevealZone[],
    force = false
  ): void {
    const staticChanged = this.areStaticObserversDirty(staticObservers);

    if (staticChanged) {
      this.storeStaticObservers(staticObservers);
      computeVisibilityMaskGrid(
        this.visionIndex,
        this.gridBounds,
        this.cellSize,
        this.cols,
        this.rows,
        staticObservers,
        [],
        this.staticMask
      );
    }

    if (this.hasInitializedMask && !force && !staticChanged && this.recomputeTimer > 0) {
      return;
    }

    const mobileDirty =
      !this.hasInitializedMask ||
      force ||
      staticChanged ||
      this.areMobileObserversDirty(mobileObservers, revealZones);

    if (!mobileDirty) {
      this.recomputeTimer = 0.1;
      return;
    }

    this.lastMobileCount = mobileObservers.length;
    for (let i = 0; i < mobileObservers.length; i++) {
      const o = mobileObservers[i]!;
      let slot = this.lastMobileCheck[i];
      if (!slot) {
        slot = { x: o.position.x, z: o.position.z, r: o.visionRadius };
        this.lastMobileCheck.push(slot);
      } else {
        slot.x = o.position.x;
        slot.z = o.position.z;
        slot.r = o.visionRadius;
      }
    }
    this.lastRevealCount = revealZones.length;
    for (let i = 0; i < revealZones.length; i++) {
      const z = revealZones[i]!;
      let slot = this.lastRevealZones[i];
      if (!slot) {
        slot = { x: z.x, z: z.z, radius: z.radius };
        this.lastRevealZones.push(slot);
      } else {
        slot.x = z.x;
        slot.z = z.z;
        slot.radius = z.radius;
      }
    }

    computeVisibilityMaskGrid(
      this.visionIndex,
      this.gridBounds,
      this.cellSize,
      this.cols,
      this.rows,
      mobileObservers,
      revealZones,
      this.targetMask,
      this.staticMask,
      this.cellSize
    );
    this.recomputeTimer = 0.1;

    if (!this.hasInitializedMask) {
      this.hasInitializedMask = true;
      for (let i = 0; i < this.targetMask.length; i++) {
        const val = this.targetMask[i]!;
        this.currentMaskFloat[i] = val;
        this.uploadMask[i] = val;
      }
      this.syncGpuMask();
    } else {
      this.fadingCells.length = 0;
      for (let i = 0; i < this.targetMask.length; i++) {
        if (this.currentMaskFloat[i] !== this.targetMask[i]) this.fadingCells.push(i);
      }
    }
  }

  /**
   * Smoothly blends the mask texture every render frame towards targetMask.
   */
  public step(dt: number): void {
    if (this.recomputeTimer > 0) {
      this.recomputeTimer = Math.max(0, this.recomputeTimer - dt);
    }
    if (!this.fadingCells.length) {
      this.fadeAccumSec = 0;
      return;
    }

    // Cap FoW CPU blur + GPU texture upload to 60Hz so 144-240Hz displays don't re-upload redundantly.
    this.fadeAccumSec += Math.max(0, dt);
    if (this.fadeAccumSec < 1 / 60) return;
    const stepDt = this.fadeAccumSec;
    this.fadeAccumSec = 0;

    const blend = Math.min(1, 1 - Math.exp(-14 * stepDt));
    const fading = this.fadingCells;
    const targetMask = this.targetMask;
    const currentMask = this.currentMaskFloat;
    const uploadMask = this.uploadMask;
    const cols = this.cols;
    let remaining = 0;
    let anyByteChanged = false;
    let minRow = this.rows;
    let maxRow = -1;
    let minCol = cols;
    let maxCol = -1;

    for (let k = 0, len = fading.length; k < len; k++) {
      const i = fading[k]!;
      const target = targetMask[i]!;
      const cur = currentMask[i]!;
      const diff = target - cur;
      let nextByte: number;
      if (diff >= -0.5 && diff <= 0.5) {
        currentMask[i] = target;
        nextByte = target;
      } else {
        const next = cur + diff * blend;
        currentMask[i] = next;
        nextByte = next <= 0 ? 0 : next >= 255 ? 255 : (next + 0.5) | 0;
        fading[remaining++] = i;
      }
      if (uploadMask[i] !== nextByte) {
        uploadMask[i] = nextByte;
        anyByteChanged = true;
        const r = (i / cols) | 0;
        const c = i - r * cols;
        if (r < minRow) minRow = r;
        if (r > maxRow) maxRow = r;
        if (c < minCol) minCol = c;
        if (c > maxCol) maxCol = c;
      }
    }

    if (anyByteChanged) {
      this.syncGpuMask(minRow, maxRow, minCol, maxCol);
    }
    fading.length = remaining;
  }

  public dispose(): void {
    this.attachedMaterials.clear();
    this.plugins.clear();
    this.maskTexture.dispose();
  }
}
