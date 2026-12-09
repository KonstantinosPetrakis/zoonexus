import { Color3, Constants, Effect, MeshBuilder, Scene, ShaderMaterial, Texture } from '@babylonjs/core';
import { SpellVfxPalette } from './vfx_presets';

let shadersRegistered = false;

const VFX_VERTEX_SHADER = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 worldViewProjection;
varying vec2 vUV;
varying vec3 vPositionW;
varying vec3 vNormalW;

void main(void) {
  vec4 worldPos = world * vec4(position, 1.0);
  vPositionW = worldPos.xyz;
  vNormalW = normalize(mat3(world) * normal);
  vUV = uv;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;

const SWIRL_POOL_FRAGMENT_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uNoiseSampler;
uniform float uTime;
uniform float uAlpha;
uniform float uSwirlSpeed;
uniform vec3 uColorCore;
uniform vec3 uColorMid;
uniform vec3 uColorEdge;

void main(void) {
  vec2 centered = vUV - vec2(0.5);
  float dist = length(centered) * 2.0;
  if (dist >= 1.0) discard;

  float angle = atan(centered.y, centered.x);
  float radialFade = smoothstep(1.0, 0.48, dist);
  vec2 swirlUvA = vec2(angle / 6.2831853 + dist * 0.45 - uTime * uSwirlSpeed, dist * 1.15 + uTime * 0.45);
  vec2 swirlUvB = vec2(angle / 6.2831853 - dist * 0.35 + uTime * (uSwirlSpeed * 0.6), dist * 0.85 + uTime * 0.28);

  float nA = texture2D(uNoiseSampler, swirlUvA).r;
  float nB = texture2D(uNoiseSampler, swirlUvB).r;
  float energy = clamp((nA * 0.65 + nB * 0.55) * radialFade, 0.0, 1.0);

  vec3 col = mix(uColorEdge, uColorMid, smoothstep(0.15, 0.65, energy));
  col = mix(col, uColorCore, smoothstep(0.68, 0.96, energy));
  float alpha = energy * uAlpha;
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

const ENERGY_COLUMN_FRAGMENT_SHADER = `
precision highp float;
varying vec2 vUV;
varying vec3 vPositionW;
varying vec3 vNormalW;
uniform sampler2D uStreaksSampler;
uniform vec3 cameraPosition;
uniform float uTime;
uniform float uAlpha;
uniform float uProgress;
uniform vec3 uColorCore;
uniform vec3 uColorMid;
uniform vec3 uColorEdge;

void main(void) {
  vec2 uvA = vec2(vUV.x * 2.0 + sin(vUV.y * 3.14159 + uTime * 4.0) * 0.03, vUV.y * 1.4 - uTime * 2.4);
  vec2 uvB = vec2(vUV.x * 3.0 - uTime * 0.35, vUV.y * 1.8 - uTime * 3.1);

  float streakA = texture2D(uStreaksSampler, uvA).r;
  float streakB = texture2D(uStreaksSampler, uvB).r;
  float erosion = max(0.0, (streakA * 0.65 + streakB * 0.55) - uProgress * 0.55);

  float bottomFade = smoothstep(0.0, 0.14, vUV.y);
  float topFade = smoothstep(1.0, 0.28, vUV.y);
  vec3 viewDir = normalize(cameraPosition - vPositionW);
  float viewAlign = pow(clamp(abs(dot(normalize(vNormalW), viewDir)), 0.0, 1.0), 0.7);

  float intensity = erosion * bottomFade * topFade * viewAlign;
  vec3 col = mix(uColorEdge, uColorMid, smoothstep(0.15, 0.55, intensity));
  col = mix(col, uColorCore, smoothstep(0.58, 0.92, intensity));
  float alpha = clamp(intensity * uAlpha, 0.0, 1.0);
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

const FRESNEL_DOME_FRAGMENT_SHADER = `
precision highp float;
varying vec2 vUV;
varying vec3 vPositionW;
varying vec3 vNormalW;
uniform sampler2D uNoiseSampler;
uniform vec3 cameraPosition;
uniform float uTime;
uniform float uAlpha;
uniform vec3 uColorCore;
uniform vec3 uColorMid;
uniform vec3 uColorEdge;

void main(void) {
  vec3 viewDir = normalize(cameraPosition - vPositionW);
  float ndotv = clamp(abs(dot(normalize(vNormalW), viewDir)), 0.0, 1.0);
  float fresnel = pow(1.0 - ndotv, 2.2);

  vec2 noiseUvA = vUV * vec2(2.5, 2.0) + vec2(uTime * 0.45, -uTime * 0.55);
  vec2 noiseUvB = vUV * vec2(1.8, 1.6) - vec2(uTime * 0.35, uTime * 0.3);
  float noise = texture2D(uNoiseSampler, noiseUvA).r * 0.6 + texture2D(uNoiseSampler, noiseUvB).r * 0.4;

  float rimEnergy = clamp(fresnel * (0.65 + noise * 0.75) + 0.08 * noise, 0.0, 1.0);
  vec3 col = mix(uColorEdge, uColorMid, smoothstep(0.15, 0.58, rimEnergy));
  col = mix(col, uColorCore, smoothstep(0.62, 0.95, rimEnergy));
  float alpha = rimEnergy * uAlpha;
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

/**
 * Registers shared custom VFX GLSL shaders into Babylon's Effect.ShadersStore once.
 */
export function ensureVfxShadersRegistered(): void {
  if (shadersRegistered) return;
  shadersRegistered = true;

  Effect.ShadersStore['zoonexusVfxSwirlVertexShader'] = VFX_VERTEX_SHADER;
  Effect.ShadersStore['zoonexusVfxSwirlFragmentShader'] = SWIRL_POOL_FRAGMENT_SHADER;

  Effect.ShadersStore['zoonexusVfxColumnVertexShader'] = VFX_VERTEX_SHADER;
  Effect.ShadersStore['zoonexusVfxColumnFragmentShader'] = ENERGY_COLUMN_FRAGMENT_SHADER;

  Effect.ShadersStore['zoonexusVfxDomeVertexShader'] = VFX_VERTEX_SHADER;
  Effect.ShadersStore['zoonexusVfxDomeFragmentShader'] = FRESNEL_DOME_FRAGMENT_SHADER;

  Effect.ShadersStore['zoonexusVfxFlameConeVertexShader'] = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 worldViewProjection;
uniform float uTime;
varying vec2 vUV;

void main(void) {
  float wave = sin(uv.y * 12.0 - uTime * 15.0 + uv.x * 7.0) * 0.06 * uv.y;
  float lift = cos(uv.y * 9.0 - uTime * 11.0 + uv.x * 5.0) * 0.04 * uv.y;
  vec3 displaced = position + normal * wave + vec3(0.0, lift, 0.0);
  vUV = uv;
  gl_Position = worldViewProjection * vec4(displaced, 1.0);
}
`;

  Effect.ShadersStore['zoonexusVfxFlameConeFragmentShader'] = `
precision highp float;
varying vec2 vUV;
uniform sampler2D uNoiseSampler;
uniform sampler2D uStreaksSampler;
uniform float uTime;
uniform float uAlpha;
uniform vec3 uColorCore;
uniform vec3 uColorMid;
uniform vec3 uColorEdge;

void main(void) {
  float radialEdge = smoothstep(0.0, 0.1, vUV.x) * smoothstep(1.0, 0.9, vUV.x);
  float lengthMask = smoothstep(0.0, 0.04, vUV.y) * smoothstep(1.0, 0.62, vUV.y);

  float flutter = sin(vUV.y * 11.0 - uTime * 13.0 + vUV.x * 16.0) * 0.028 * (0.25 + vUV.y);
  float uFan = vUV.x + flutter;

  // Crisp glowing flame jet lines fanning out along the cone with transparent gaps between them.
  float ribA = pow(max(0.0, abs(sin(uFan * 28.0 + sin(vUV.y * 5.0 - uTime * 7.5) * 0.45))), 6.0);
  float ribB = pow(max(0.0, abs(cos(uFan * 19.0 - uTime * 2.1))), 5.0);

  vec2 uvNoise = vec2(uFan * 2.4, vUV.y * 1.4 - uTime * 4.2);
  vec2 uvStreaks = vec2(uFan * 4.2, vUV.y * 2.2 - uTime * 6.4);
  float nA = texture2D(uNoiseSampler, uvNoise).r;
  float nB = texture2D(uStreaksSampler, uvStreaks).r;

  float streakSignal = (ribA * 0.68 + ribB * 0.48) * (0.55 + nB * 0.75) + smoothstep(0.55, 0.95, nB) * (0.4 + 0.6 * nA) * 0.5;
  float lines = smoothstep(0.28, 0.85, streakSignal) * radialEdge * lengthMask;
  float taperFade = 1.0 - vUV.y * 0.32;
  float energy = clamp(lines * taperFade, 0.0, 1.0);

  vec3 col = mix(uColorEdge, uColorMid, smoothstep(0.1, 0.5, energy));
  col = mix(col, uColorCore, smoothstep(0.52, 0.92, energy));
  float alpha = energy * uAlpha;
  gl_FragColor = vec4(col * alpha, alpha);
}
`;
}

export function createSwirlPoolShaderMaterial(
  name: string,
  scene: Scene,
  noiseTex: Texture,
  palette: SpellVfxPalette
): ShaderMaterial {
  ensureVfxShadersRegistered();
  const mat = new ShaderMaterial(
    name,
    scene,
    { vertex: 'zoonexusVfxSwirl', fragment: 'zoonexusVfxSwirl' },
    {
      attributes: ['position', 'normal', 'uv'],
      uniforms: ['world', 'worldViewProjection', 'uTime', 'uAlpha', 'uSwirlSpeed', 'uColorCore', 'uColorMid', 'uColorEdge'],
      samplers: ['uNoiseSampler'],
      needAlphaBlending: true,
    }
  );
  mat.setTexture('uNoiseSampler', noiseTex);
  mat.setFloat('uTime', 0);
  mat.setFloat('uAlpha', 0.85);
  mat.setFloat('uSwirlSpeed', 0.32);
  mat.setColor3('uColorCore', palette.core);
  mat.setColor3('uColorMid', palette.mid);
  mat.setColor3('uColorEdge', palette.edge);
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.needDepthPrePass = false;
  mat.alphaMode = Constants.ALPHA_ADD;
  return mat;
}

export function createEnergyColumnShaderMaterial(
  name: string,
  scene: Scene,
  streaksTex: Texture,
  palette: SpellVfxPalette
): ShaderMaterial {
  ensureVfxShadersRegistered();
  const mat = new ShaderMaterial(
    name,
    scene,
    { vertex: 'zoonexusVfxColumn', fragment: 'zoonexusVfxColumn' },
    {
      attributes: ['position', 'normal', 'uv'],
      uniforms: [
        'world',
        'worldViewProjection',
        'cameraPosition',
        'uTime',
        'uAlpha',
        'uProgress',
        'uColorCore',
        'uColorMid',
        'uColorEdge',
      ],
      samplers: ['uStreaksSampler'],
      needAlphaBlending: true,
    }
  );
  mat.setTexture('uStreaksSampler', streaksTex);
  mat.setFloat('uTime', 0);
  mat.setFloat('uAlpha', 1.0);
  mat.setFloat('uProgress', 0);
  mat.setColor3('uColorCore', palette.core);
  mat.setColor3('uColorMid', palette.mid);
  mat.setColor3('uColorEdge', palette.edge);
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.needDepthPrePass = false;
  mat.alphaMode = Constants.ALPHA_ADD;
  return mat;
}

export function createFresnelDomeShaderMaterial(
  name: string,
  scene: Scene,
  noiseTex: Texture,
  palette: SpellVfxPalette
): ShaderMaterial {
  ensureVfxShadersRegistered();
  const mat = new ShaderMaterial(
    name,
    scene,
    { vertex: 'zoonexusVfxDome', fragment: 'zoonexusVfxDome' },
    {
      attributes: ['position', 'normal', 'uv'],
      uniforms: [
        'world',
        'worldViewProjection',
        'cameraPosition',
        'uTime',
        'uAlpha',
        'uColorCore',
        'uColorMid',
        'uColorEdge',
      ],
      samplers: ['uNoiseSampler'],
      needAlphaBlending: true,
    }
  );
  mat.setTexture('uNoiseSampler', noiseTex);
  mat.setFloat('uTime', 0);
  mat.setFloat('uAlpha', 0.9);
  mat.setColor3('uColorCore', palette.core);
  mat.setColor3('uColorMid', palette.mid);
  mat.setColor3('uColorEdge', palette.edge);
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.needDepthPrePass = false;
  mat.alphaMode = Constants.ALPHA_ADD;
  return mat;
}

export function createFlameConeShaderMaterial(
  name: string,
  scene: Scene,
  noiseTex: Texture,
  streaksTex: Texture,
  palette: SpellVfxPalette
): ShaderMaterial {
  ensureVfxShadersRegistered();
  const mat = new ShaderMaterial(
    name,
    scene,
    { vertex: 'zoonexusVfxFlameCone', fragment: 'zoonexusVfxFlameCone' },
    {
      attributes: ['position', 'normal', 'uv'],
      uniforms: ['world', 'worldViewProjection', 'uTime', 'uAlpha', 'uColorCore', 'uColorMid', 'uColorEdge'],
      samplers: ['uNoiseSampler', 'uStreaksSampler'],
      needAlphaBlending: true,
    }
  );
  mat.setTexture('uNoiseSampler', noiseTex);
  mat.setTexture('uStreaksSampler', streaksTex);
  mat.setFloat('uTime', 0);
  mat.setFloat('uAlpha', 0.95);
  mat.setColor3('uColorCore', palette.core);
  mat.setColor3('uColorMid', palette.mid);
  mat.setColor3('uColorEdge', palette.edge);
  mat.backFaceCulling = false;
  mat.disableDepthWrite = true;
  mat.needDepthPrePass = false;
  mat.alphaMode = Constants.ALPHA_ADD;
  return mat;
}

export type VfxShaderKind = 'swirl' | 'column' | 'dome' | 'flameCone';

const DEFAULT_PREWARM_PALETTE: SpellVfxPalette = {
  core: new Color3(1, 1, 1),
  mid: new Color3(0.6, 0.7, 1),
  edge: new Color3(0.2, 0.3, 0.8),
  glow: new Color3(0.7, 0.8, 1),
};

const SHADER_PREWARM_COUNTS: Readonly<Record<VfxShaderKind, number>> = {
  swirl: 4,
  column: 4,
  dome: 4,
  flameCone: 2,
};

const SHADER_POOL_CAP = 12;
const SHADER_COMPILE_TIMEOUT_MS = 3000;

export function configureSwirlPoolMaterial(
  mat: ShaderMaterial,
  noiseTex: Texture,
  palette: SpellVfxPalette,
  alpha = 0.85,
  swirlSpeed = 0.32
): void {
  mat.setTexture('uNoiseSampler', noiseTex);
  mat.setFloat('uTime', 0);
  mat.setFloat('uAlpha', alpha);
  mat.setFloat('uSwirlSpeed', swirlSpeed);
  mat.setColor3('uColorCore', palette.core);
  mat.setColor3('uColorMid', palette.mid);
  mat.setColor3('uColorEdge', palette.edge);
}

export function configureEnergyColumnMaterial(
  mat: ShaderMaterial,
  streaksTex: Texture,
  palette: SpellVfxPalette,
  alpha = 1.0
): void {
  mat.setTexture('uStreaksSampler', streaksTex);
  mat.setFloat('uTime', 0);
  mat.setFloat('uAlpha', alpha);
  mat.setFloat('uProgress', 0);
  mat.setColor3('uColorCore', palette.core);
  mat.setColor3('uColorMid', palette.mid);
  mat.setColor3('uColorEdge', palette.edge);
}

export function configureFresnelDomeMaterial(
  mat: ShaderMaterial,
  noiseTex: Texture,
  palette: SpellVfxPalette,
  alpha = 0.9
): void {
  mat.setTexture('uNoiseSampler', noiseTex);
  mat.setFloat('uTime', 0);
  mat.setFloat('uAlpha', alpha);
  mat.setColor3('uColorCore', palette.core);
  mat.setColor3('uColorMid', palette.mid);
  mat.setColor3('uColorEdge', palette.edge);
}

export function configureFlameConeMaterial(
  mat: ShaderMaterial,
  noiseTex: Texture,
  streaksTex: Texture,
  palette: SpellVfxPalette,
  alpha = 0.95
): void {
  mat.setTexture('uNoiseSampler', noiseTex);
  mat.setTexture('uStreaksSampler', streaksTex);
  mat.setFloat('uTime', 0);
  mat.setFloat('uAlpha', alpha);
  mat.setColor3('uColorCore', palette.core);
  mat.setColor3('uColorMid', palette.mid);
  mat.setColor3('uColorEdge', palette.edge);
}

/**
 * Scene-scoped pool of custom VFX ShaderMaterials so WebGL shader programs compile
 * during loading and runtime casts mutate uniforms only without creating/disposing materials.
 */
export class VfxShaderMaterialPool {
  private readonly pools = new Map<VfxShaderKind, ShaderMaterial[]>();
  private nextId = 1;
  private prewarmed = false;

  constructor(private readonly scene: Scene) {
    ensureVfxShadersRegistered();
  }

  public async prewarm(noiseTex: Texture | null, streaksTex: Texture | null): Promise<void> {
    if (this.prewarmed || this.scene.isDisposed || !noiseTex || !streaksTex) return;
    this.prewarmed = true;

    const seeded: Array<{ kind: VfxShaderKind; mat: ShaderMaterial }> = [];
    for (let i = 0; i < SHADER_PREWARM_COUNTS.swirl; i++) {
      const mat = createSwirlPoolShaderMaterial(
        `__vfx_shader_swirl_${this.nextId++}`,
        this.scene,
        noiseTex,
        DEFAULT_PREWARM_PALETTE
      );
      this.getBucket('swirl').push(mat);
      seeded.push({ kind: 'swirl', mat });
    }
    for (let i = 0; i < SHADER_PREWARM_COUNTS.column; i++) {
      const mat = createEnergyColumnShaderMaterial(
        `__vfx_shader_column_${this.nextId++}`,
        this.scene,
        streaksTex,
        DEFAULT_PREWARM_PALETTE
      );
      this.getBucket('column').push(mat);
      seeded.push({ kind: 'column', mat });
    }
    for (let i = 0; i < SHADER_PREWARM_COUNTS.dome; i++) {
      const mat = createFresnelDomeShaderMaterial(
        `__vfx_shader_dome_${this.nextId++}`,
        this.scene,
        noiseTex,
        DEFAULT_PREWARM_PALETTE
      );
      this.getBucket('dome').push(mat);
      seeded.push({ kind: 'dome', mat });
    }
    for (let i = 0; i < SHADER_PREWARM_COUNTS.flameCone; i++) {
      const mat = createFlameConeShaderMaterial(
        `__vfx_shader_flameCone_${this.nextId++}`,
        this.scene,
        noiseTex,
        streaksTex,
        DEFAULT_PREWARM_PALETTE
      );
      this.getBucket('flameCone').push(mat);
      seeded.push({ kind: 'flameCone', mat });
    }

    if (this.scene.getEngine().name === 'NullEngine') return;

    const probe = MeshBuilder.CreatePlane('__vfx_shader_prewarm_probe', { size: 0.1 }, this.scene);
    probe.isVisible = false;
    probe.isPickable = false;
    try {
      // Compile 1 representative per shader kind in parallel (shared Effect program is cached).
      const representatives: ShaderMaterial[] = [];
      for (const kind of ['swirl', 'column', 'dome', 'flameCone'] as const) {
        const first = seeded.find((entry) => entry.kind === kind)?.mat;
        if (first) representatives.push(first);
      }
      await Promise.all(
        representatives.map((mat) => {
          let timerId: ReturnType<typeof setTimeout> | undefined;
          const compile = mat.forceCompilationAsync(probe, { useInstances: false }).catch(() => {});
          const timeout = new Promise<void>((resolve) => {
            timerId = setTimeout(resolve, SHADER_COMPILE_TIMEOUT_MS);
          });
          return Promise.race([compile, timeout]).finally(() => {
            if (timerId !== undefined) clearTimeout(timerId);
          });
        })
      );
    } finally {
      probe.dispose();
    }
  }

  public acquireSwirl(
    noiseTex: Texture,
    palette: SpellVfxPalette,
    alpha?: number,
    swirlSpeed?: number
  ): ShaderMaterial {
    const mat = this.popOrCreate('swirl', () =>
      createSwirlPoolShaderMaterial(`__vfx_shader_swirl_${this.nextId++}`, this.scene, noiseTex, palette)
    );
    configureSwirlPoolMaterial(mat, noiseTex, palette, alpha, swirlSpeed);
    return mat;
  }

  public acquireColumn(
    streaksTex: Texture,
    palette: SpellVfxPalette,
    alpha?: number
  ): ShaderMaterial {
    const mat = this.popOrCreate('column', () =>
      createEnergyColumnShaderMaterial(
        `__vfx_shader_column_${this.nextId++}`,
        this.scene,
        streaksTex,
        palette
      )
    );
    configureEnergyColumnMaterial(mat, streaksTex, palette, alpha);
    return mat;
  }

  public acquireDome(
    noiseTex: Texture,
    palette: SpellVfxPalette,
    alpha?: number
  ): ShaderMaterial {
    const mat = this.popOrCreate('dome', () =>
      createFresnelDomeShaderMaterial(`__vfx_shader_dome_${this.nextId++}`, this.scene, noiseTex, palette)
    );
    configureFresnelDomeMaterial(mat, noiseTex, palette, alpha);
    return mat;
  }

  public acquireFlameCone(
    noiseTex: Texture,
    streaksTex: Texture,
    palette: SpellVfxPalette,
    alpha?: number
  ): ShaderMaterial {
    const mat = this.popOrCreate('flameCone', () =>
      createFlameConeShaderMaterial(
        `__vfx_shader_flameCone_${this.nextId++}`,
        this.scene,
        noiseTex,
        streaksTex,
        palette
      )
    );
    configureFlameConeMaterial(mat, noiseTex, streaksTex, palette, alpha);
    return mat;
  }

  public release(kind: VfxShaderKind, mat: ShaderMaterial): void {
    if (this.scene.isDisposed) return;
    const bucket = this.getBucket(kind);
    if (bucket.includes(mat)) return;
    if (bucket.length < SHADER_POOL_CAP) {
      bucket.push(mat);
    } else {
      mat.dispose();
    }
  }

  private popOrCreate(kind: VfxShaderKind, createFn: () => ShaderMaterial): ShaderMaterial {
    const bucket = this.pools.get(kind);
    const reused = bucket?.pop();
    if (reused) return reused;
    return createFn();
  }

  private getBucket(kind: VfxShaderKind): ShaderMaterial[] {
    let bucket = this.pools.get(kind);
    if (!bucket) {
      bucket = [];
      this.pools.set(kind, bucket);
    }
    return bucket;
  }

  public dispose(): void {
    for (const bucket of this.pools.values()) {
      for (const mat of bucket) mat.dispose();
    }
    this.pools.clear();
  }
}
