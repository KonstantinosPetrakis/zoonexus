import {
  Material,
  MaterialDefines,
  MaterialPluginBase,
  PBRBaseMaterial,
  UniformBuffer,
} from '@babylonjs/core';
import { CreekChannel } from './creek_water_channel';

const UNMAPPED_CHANNEL: CreekChannel = { shape: [0, 0, 0, 0], curve: [0, 0, 0, 0] };
const CHANNEL_UNIFORMS = `
uniform vec4 creekShape;
uniform vec4 creekCurve;
uniform float creekTime;
`;

const CHANNEL_GLSL = `
#ifdef CREEK_WATER_ENABLED
// Smooth the current around the channel bends using the fitted shoreline.
float creekAlong(float x) {
  return clamp((x - creekShape.x) * creekShape.y, -2.2, 2.2);
}
float creekCenterZ(float s) {
  return creekShape.z + s * (creekCurve.x + s * (creekCurve.y + s * (creekCurve.z + s * creekCurve.w)));
}
#endif
`;

class CreekWaterMaterialPlugin extends MaterialPluginBase {
  private readonly isPbr: boolean;

  constructor(
    material: Material,
    private readonly clock: { time: number },
    private readonly channel: CreekChannel,
    private enabled: boolean
  ) {
    super(material, 'CreekWater', 150, { CREEK_WATER_ENABLED: true }, true, true);
    this.isPbr = material instanceof PBRBaseMaterial;
  }

  public override getClassName(): string {
    return 'CreekWaterMaterialPlugin';
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.markAllDefinesAsDirty();
  }

  public override prepareDefines(defines: MaterialDefines): void {
    defines['CREEK_WATER_ENABLED'] = this.enabled;
  }

  public override getUniforms(): {
    ubo: Array<{ name: string; size: number; type: string }>;
    fragment: string;
  } {
    return {
      ubo: [
        { name: 'creekShape', size: 4, type: 'vec4' },
        { name: 'creekCurve', size: 4, type: 'vec4' },
        { name: 'creekTime', size: 1, type: 'float' },
      ],
      fragment: CHANNEL_UNIFORMS,
    };
  }

  public override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    if (!this.enabled) return;
    uniformBuffer.updateFloat4('creekShape', ...this.channel.shape);
    uniformBuffer.updateFloat4('creekCurve', ...this.channel.curve);
    uniformBuffer.updateFloat('creekTime', this.clock.time);
  }

  public override getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== 'fragment') return null;

    const albedo = this.isPbr ? 'surfaceAlbedo' : 'baseColor.rgb';
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: CHANNEL_GLSL,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
#ifdef CREEK_WATER_ENABLED
  float creekAcross = vPositionW.z - creekCenterZ(creekAlong(vPositionW.x));
  float creekBank = smoothstep(0.35, 1.28, abs(creekAcross) * creekShape.w);
  float creekBend = sin(vPositionW.x * 0.88 - creekAcross * 1.65);
  float creekRipples = cos(vPositionW.x * 2.64 + creekAcross * 1.35 + creekBend * 1.1 - creekTime * 1.5);
  float creekChop = cos(vPositionW.x * 4.12 - creekAcross * 2.4 - creekBend * 0.8 - creekTime * 2.15);
  vec2 creekSlope = (vec2(0.075, 0.036) * creekRipples + vec2(0.039, -0.052) * creekChop)
    * (0.35 + 0.65 * (1.0 - creekBank));
  normalW = normalize(normalW + vec3(creekSlope.x, 0.0, creekSlope.y) * max(normalW.y, 0.0));
  float creekGrazing = 1.0 - clamp(dot(normalW, viewDirectionW), 0.0, 1.0);
  vec3 creekBedTint = mix(vec3(0.028, 0.066, 0.081), vec3(0.080, 0.106, 0.084), creekBank);
  // A soft sky tint provides a view-dependent cue even when there is no reflection texture.
  vec3 creekSurfaceTint = mix(creekBedTint, vec3(0.16, 0.21, 0.25), 0.9 * creekGrazing * creekGrazing);
  ${albedo} = mix(${albedo}, creekSurfaceTint, 0.85);
#endif`,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
#ifdef CREEK_WATER_ENABLED
  finalEmissive = vec3(0.0);
#endif`,
    };
  }
}

/** Animates the lit creek material upstream of the fog shader. */
export class CreekWaterController {
  private readonly clock = { time: 0 };
  private readonly plugins = new Map<Material, CreekWaterMaterialPlugin>();
  private enabled = true;

  public setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    for (const plugin of this.plugins.values()) plugin.setEnabled(enabled);
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public attachWaterMaterials(materials: readonly Material[], channel = UNMAPPED_CHANNEL): void {
    for (const material of materials) {
      if (this.plugins.has(material)) continue;
      this.plugins.set(material, new CreekWaterMaterialPlugin(material, this.clock, channel, this.enabled));
    }
  }

  public update(dt: number): void {
    if (!this.enabled || dt <= 0) return;
    this.clock.time += dt;
  }

  public dispose(): void {
    this.plugins.clear();
  }
}
