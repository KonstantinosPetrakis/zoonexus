import {
  AbstractMesh,
  BoundingBox,
  BoundingInfo,
  Color3,
  Constants,
  Effect,
  InstancedMesh,
  Light,
  Mesh,
  PointLight,
  Scene,
  ShaderMaterial,
  Vector3,
  Vector4,
  VertexData,
} from '@babylonjs/core';
import type { FogOfWarRenderer } from '../fog_of_war_renderer';

export const METEOR_RADIATION_ANCHOR_NAME = 'Decor_CosmicMeteorRadiation';
export const METEOR_RADIATION_SHADER_NAME = 'zoonexusMeteorRadiation';

const OUTER_RADIUS_METERS = 4.6;
const MOTE_COUNT = 36;
const LIGHT_RANGE_METERS = 12.5;
const LIGHT_BASE_INTENSITY = 25;
const CRYSTAL_CENTER_OFFSET = new Vector3(0.20, 1.32, -0.02);
const LIGHT_OFFSET = new Vector3(0.22, 1.38, -0.02);

const METEOR_VERTEX_SHADER = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec4 radData;
uniform mat4 world;
uniform mat4 worldView;
uniform mat4 projection;
uniform float uTime;
varying vec2 vShape;
varying vec2 vWorldXZ;
varying float vLayer;
varying float vParam;
varying float vOpacity;

void main() {
  float layer = radData.x;
  vLayer = layer;
  vParam = radData.y;
  vec3 local = position;
  vec2 billboardOffset = vec2(0.0);
  float depthBias = 0.0;
  vOpacity = 1.0;

  if (layer < 0.5) {
    vShape = radData.zw;
  } else if (layer < 1.5) {
    vShape = uv * 2.0 - 1.0;
    float isCore = step(0.5, radData.y);
    float pulse = 1.0 + 0.06 * sin(uTime * 2.4 + isCore * 1.3);
    float radius = mix(2.35, 1.35, isCore) * pulse;
    billboardOffset = vShape * radius;
    depthBias = mix(0.42, 0.54, isCore);
  } else {
    vShape = uv * 2.0 - 1.0;
    float seed = radData.y;
    float life = fract(uTime * (0.28 + 0.14 * seed) + seed);
    float angle = 6.2831853 * (seed * 3.0 + 0.28 * life);
    float radialFactor = 0.72 + 0.28 * sin(seed * 41.0);
    float spread = (0.55 + life * 2.15) * radialFactor;
    float sway = 0.14 * sin(uTime * 2.6 + seed * 19.0 + life * 4.0);
    local += vec3(
      cos(angle) * spread + sway,
      0.22 + 2.75 * pow(life, 0.88),
      sin(angle) * spread - sway * 0.6
    );
    vOpacity = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.36, 1.0, life));
    float size = (0.14 + 0.14 * fract(seed * 7.31)) * (1.0 - 0.35 * life);
    billboardOffset = vShape * vec2(size, size * 1.45);
    depthBias = 0.15;
  }

  vWorldXZ = (world * vec4(local, 1.0)).xz;
  vec4 viewPos = worldView * vec4(local, 1.0);
  viewPos.xy += billboardOffset;
  viewPos.z -= depthBias;
  gl_Position = projection * viewPos;
}
`;

const METEOR_FRAGMENT_SHADER = `
precision highp float;
uniform float uTime;
uniform vec4 uFogBounds;
uniform sampler2D uFogMask;
varying vec2 vShape;
varying vec2 vWorldXZ;
varying float vLayer;
varying float vParam;
varying float vOpacity;

float radiationRing(float radius, float angle, float phase) {
  float waveRadius = mix(0.28, 0.94, phase);
  float wobble = 0.024 * sin(angle * 6.0 - uTime * 3.1 + phase * 4.0)
               + 0.012 * cos(angle * 10.0 + uTime * 2.2);
  float band = 1.0 - smoothstep(0.012, 0.095, abs(radius + wobble - waveRadius));
  float envelope = smoothstep(0.0, 0.14, phase) * (1.0 - smoothstep(0.42, 1.0, phase));
  return band * envelope;
}

void main() {
  float radius = length(vShape);
  float angle = radius > 0.0001 ? atan(vShape.y, vShape.x) : 0.0;

  vec3 emeraldDeep = vec3(0.14, 0.80, 0.10);
  vec3 neonGreen = vec3(0.42, 0.99, 0.18);
  vec3 hotCore = vec3(0.86, 1.0, 0.56);

  vec3 color = neonGreen;
  float alpha = 0.0;

  if (vLayer < 0.5) {
    float edgeFade = 1.0 - smoothstep(0.76, 1.0, radius);
    float pool = (1.0 - smoothstep(0.22, 0.90, radius))
               * (0.28 + 0.07 * sin(uTime * 2.4 - radius * 6.5));
    float swirl = 0.5 + 0.5 * sin(angle * 5.0 + radius * 10.0 - uTime * 2.0 + 1.3 * sin(angle * 3.0 - radius * 5.0 + uTime * 1.4));
    float wisps = swirl * smoothstep(0.18, 0.42, radius) * edgeFade * 0.24;
    float pulseA = radiationRing(radius, angle, fract(uTime * 0.42));
    float pulseB = radiationRing(radius, angle, fract(uTime * 0.42 + 0.5));
    float pulse = clamp((pulseA + pulseB) * 0.72, 0.0, 0.85) * edgeFade;

    alpha = clamp(pool + wisps + pulse, 0.0, 0.92);
    color = mix(emeraldDeep, neonGreen, clamp(pool * 1.4 + wisps * 1.8, 0.0, 1.0));
    color = mix(color, hotCore, clamp(pulse * 1.15, 0.0, 1.0));
  } else if (vLayer < 1.5) {
    float clamped = clamp(1.0 - radius, 0.0, 1.0);
    if (vParam < 0.5) {
      float halo = pow(clamped, 2.2);
      float breath = 0.34 + 0.08 * sin(uTime * 2.5);
      alpha = halo * breath;
      color = mix(emeraldDeep, neonGreen, halo);
    } else {
      float core = pow(clamped, 3.0);
      float rays = 0.5 + 0.5 * cos(angle * 4.0 + uTime * 1.3) * cos(angle * 3.0 - uTime * 0.9);
      float shimmer = pow(rays, 2.2) * pow(clamped, 1.6);
      alpha = clamp(core * 0.58 + shimmer * 0.34, 0.0, 0.88);
      color = mix(neonGreen, hotCore, clamp(core * 1.2, 0.0, 1.0));
    }
  } else {
    float clamped = clamp(1.0 - radius, 0.0, 1.0);
    float aura = pow(clamped, 2.0);
    float hot = 1.0 - smoothstep(0.0, 0.40, radius);
    alpha = (aura * 0.55 + hot * 0.55) * vOpacity;
    color = mix(neonGreen, hotCore, hot);
  }

  vec2 fogUV = (vWorldXZ - uFogBounds.xy) * uFogBounds.zw;
  float inBounds = step(0.0, fogUV.x) * step(fogUV.x, 1.0) * step(0.0, fogUV.y) * step(fogUV.y, 1.0);
  float fogSample = texture2D(uFogMask, clamp(fogUV, 0.0, 1.0)).r;
  float visibility = mix(1.0, smoothstep(0.08, 0.92, fogSample), inBounds);

  gl_FragColor = vec4(color, alpha * visibility);
}
`;

let shaderRegistered = false;

export function ensureMeteorRadiationShaderRegistered(): void {
  if (shaderRegistered) return;
  shaderRegistered = true;
  Effect.ShadersStore[`${METEOR_RADIATION_SHADER_NAME}VertexShader`] = METEOR_VERTEX_SHADER;
  Effect.ShadersStore[`${METEOR_RADIATION_SHADER_NAME}FragmentShader`] = METEOR_FRAGMENT_SHADER;
}

export interface MeteorRadiationHandle {
  readonly mesh: Mesh;
  readonly light: PointLight;
  setEnabled: (enabled: boolean) => void;
  dispose: () => void;
}

function buildMeteorRadiationGeometry(): {
  positions: number[];
  uvs: number[];
  radData: number[];
  indices: number[];
} {
  const positions: number[] = [];
  const uvs: number[] = [];
  const radData: number[] = [];
  const indices: number[] = [];

  // Layer 0: Concentric sloped ground radiation skirt curving cleanly around meteor crust and above creek bed.
  const segments = 32;
  const rings: ReadonlyArray<{ r: number; y: number }> = [
    { r: 0.0, y: 0.62 },
    { r: 1.05, y: 0.56 },
    { r: 1.85, y: 0.34 },
    { r: 2.85, y: 0.24 },
    { r: 3.85, y: 0.20 },
    { r: OUTER_RADIUS_METERS, y: 0.18 },
  ];
  for (let ringIdx = 0; ringIdx < rings.length; ringIdx++) {
    const ring = rings[ringIdx]!;
    const rNorm = ring.r / OUTER_RADIUS_METERS;
    for (let s = 0; s < segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      const nx = Math.cos(a) * rNorm;
      const nz = Math.sin(a) * rNorm;
      positions.push(ring.r * Math.cos(a), ring.y, ring.r * Math.sin(a));
      uvs.push(0.5 + 0.5 * nx, 0.5 + 0.5 * nz);
      radData.push(0, 0, nx, nz);
    }
  }
  for (let ringIdx = 1; ringIdx < rings.length; ringIdx++) {
    const prevBase = (ringIdx - 1) * segments;
    const currBase = ringIdx * segments;
    for (let s = 0; s < segments; s++) {
      const next = (s + 1) % segments;
      indices.push(prevBase + s, currBase + s, currBase + next);
      indices.push(prevBase + s, currBase + next, prevBase + next);
    }
  }

  const pushBillboardQuad = (cx: number, cy: number, cz: number, layer: number, param: number) => {
    const first = positions.length / 3;
    for (let corner = 0; corner < 4; corner++) {
      positions.push(cx, cy, cz);
      radData.push(layer, param, 0, 0);
    }
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };

  // Layer 1: Outer volumetric halo + bright shimmering core corona around the main emerald crystal.
  pushBillboardQuad(CRYSTAL_CENTER_OFFSET.x, CRYSTAL_CENTER_OFFSET.y, CRYSTAL_CENTER_OFFSET.z, 1, 0);
  pushBillboardQuad(CRYSTAL_CENTER_OFFSET.x, CRYSTAL_CENTER_OFFSET.y, CRYSTAL_CENTER_OFFSET.z, 1, 1);

  // Layer 2: Rising irradiated cosmic motes.
  for (let i = 0; i < MOTE_COUNT; i++) {
    const seed = (0.11 + i * 0.618034) % 1;
    pushBillboardQuad(0, 0.42, 0, 2, seed);
  }

  return { positions, uvs, radData, indices };
}

function excludeOutOfRangeMeshes(light: PointLight, scene: Scene, origin: Vector3, range: number): void {
  const sourceOf = (mesh: AbstractMesh) => (mesh instanceof InstancedMesh ? mesh.sourceMesh : mesh);
  const included = new Set<AbstractMesh>();
  const candidates: AbstractMesh[] = [];

  for (const mesh of scene.meshes) {
    if (!mesh.isVisible || mesh.getTotalVertices() <= 0 || !mesh.material) continue;
    candidates.push(mesh);
    if (mesh.name === 'Border_OrchardBackdrop') continue;
    const bounds = mesh.getBoundingInfo().boundingBox;
    if (BoundingBox.IntersectsSphere(bounds.minimumWorld, bounds.maximumWorld, origin, range)) {
      included.add(sourceOf(mesh));
    }
  }

  light.excludedMeshes = candidates.filter((mesh) => !included.has(sourceOf(mesh)));
}

/**
 * Creates the animated green cosmic radiation shader aura and FoW-safe green
 * shiny PointLight source anchored at `Decor_CosmicMeteorRadiation`.
 */
export function createMeteorRadiation(
  scene: Scene,
  fog: FogOfWarRenderer,
  initiallyEnabled: boolean
): MeteorRadiationHandle | undefined {
  const anchor = scene.getTransformNodeByName(METEOR_RADIATION_ANCHOR_NAME);
  if (!anchor) return undefined;

  anchor.computeWorldMatrix(true);
  const anchorPos = anchor.getAbsolutePosition().clone();

  ensureMeteorRadiationShaderRegistered();

  const geom = buildMeteorRadiationGeometry();
  const mesh = new Mesh('cosmicMeteorRadiation', scene);
  const data = new VertexData();
  data.positions = geom.positions;
  data.uvs = geom.uvs;
  data.indices = geom.indices;
  data.applyToMesh(mesh);
  mesh.setVerticesData('radData', geom.radData, false, 4);
  mesh.position.copyFrom(anchorPos);
  mesh.setBoundingInfo(new BoundingInfo(new Vector3(-4.8, 0, -4.8), new Vector3(4.8, 3.8, 4.8)));
  mesh.freezeWorldMatrix();
  mesh.isPickable = false;

  const material = new ShaderMaterial(
    'cosmicMeteorRadiationMat',
    scene,
    { vertex: METEOR_RADIATION_SHADER_NAME, fragment: METEOR_RADIATION_SHADER_NAME },
    {
      attributes: ['position', 'uv', 'radData'],
      uniforms: ['world', 'worldView', 'projection', 'uTime', 'uFogBounds'],
      samplers: ['uFogMask'],
      needAlphaBlending: true,
    }
  );
  material.alphaMode = Constants.ALPHA_ADD;
  material.backFaceCulling = false;
  material.disableDepthWrite = true;
  material.needDepthPrePass = false;
  material.setTexture('uFogMask', fog.maskTexture);
  material.setVector4('uFogBounds', new Vector4(fog.boundsMinX, fog.boundsMinZ, fog.invGridWidth, fog.invGridDepth));
  material.setFloat('uTime', 0);
  mesh.material = material;

  const lightOrigin = anchorPos.add(LIGHT_OFFSET);
  const light = new PointLight('cosmicMeteorRadiationLight', lightOrigin, scene);
  light.falloffType = Light.FALLOFF_GLTF;
  light.shadowEnabled = false;
  light.range = LIGHT_RANGE_METERS;
  light.diffuse = new Color3(0.32, 1.0, 0.16);
  light.specular = new Color3(0.70, 1.0, 0.38);
  excludeOutOfRangeMeshes(light, scene, lightOrigin, LIGHT_RANGE_METERS);

  let enabled = initiallyEnabled;
  let time = 0;
  let disposed = false;

  const applyEnabledState = () => {
    mesh.setEnabled(enabled);
    // Modulate intensity rather than toggling light.setEnabled so frozen PBR shader defines remain intact.
    light.intensity = enabled ? LIGHT_BASE_INTENSITY : 0;
  };
  applyEnabledState();

  const observer = scene.onBeforeRenderObservable.add(() => {
    if (!enabled || disposed) return;
    time += Math.min(scene.getEngine().getDeltaTime(), 100) * 0.001;
    material.setFloat('uTime', time);
    light.intensity = LIGHT_BASE_INTENSITY + 4.5 * Math.sin(time * 2.4) + 2.2 * Math.sin(time * 5.9);
  });

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    scene.onBeforeRenderObservable.remove(observer);
    light.dispose();
    material.dispose();
    mesh.dispose();
  };

  mesh.onDisposeObservable.addOnce(() => {
    if (!disposed) {
      disposed = true;
      scene.onBeforeRenderObservable.remove(observer);
      light.dispose();
      material.dispose();
    }
  });

  return {
    mesh,
    light,
    setEnabled: (nextEnabled: boolean) => {
      if (enabled === nextEnabled || disposed) return;
      enabled = nextEnabled;
      applyEnabledState();
    },
    dispose,
  };
}
