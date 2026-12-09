import {
  Material,
  MaterialDefines,
  MaterialPluginBase,
  Mesh,
  UniformBuffer,
} from '@babylonjs/core';
import { MapDefinition, VisionMapIndex, findContainingBushId } from '@zoonexus/shared';
import { EntityRenderState } from '../entity_types';

export interface BushRustleState {
  id: string;
  baseY: number;
  disturbX: number;
  disturbZ: number;
  disturbRadius: number;
  intensity: number;
  dirX: number;
  dirZ: number;
  time: number;
}

interface TrackedOccupant {
  bushId: string | null;
  x: number;
  z: number;
  seenStamp: number;
}

const BUSH_RUSTLE_DECAY_RATE = 3.4;
const BUSH_DISTURB_RADIUS_METERS = 3.4;
const BUSH_STOP_EPSILON = 0.002;
const BUSH_MOVE_SPEED_THRESHOLD = 0.2;

class BushRustleMaterialPlugin extends MaterialPluginBase {
  private readonly state: BushRustleState;
  private enabled = true;

  constructor(material: Material, state: BushRustleState, enabled: boolean) {
    super(material, 'BushRustle', 150, { BUSH_RUSTLE_ENABLED: enabled }, true, true);
    this.state = state;
    this.enabled = enabled;
  }

  public override getClassName(): string {
    return 'BushRustleMaterialPlugin';
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.markAllDefinesAsDirty();
  }

  public override collectDefines(defines: {
    [name: string]: { type: string; default: unknown };
  }): void {
    defines['BUSH_RUSTLE_ENABLED'] = { type: 'boolean', default: true };
  }

  public override prepareDefines(defines: MaterialDefines): void {
    defines['BUSH_RUSTLE_ENABLED'] = this.enabled;
  }

  public override getUniforms(): {
    ubo: Array<{ name: string; size: number; type: string }>;
  } {
    return {
      ubo: [
        { name: 'bushDisturb', size: 4, type: 'vec4' },
        { name: 'bushMotion', size: 4, type: 'vec4' },
      ],
    };
  }

  public override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    uniformBuffer.updateFloat4(
      'bushDisturb',
      this.state.disturbX,
      this.state.disturbZ,
      this.state.disturbRadius,
      this.state.intensity
    );
    uniformBuffer.updateFloat4(
      'bushMotion',
      this.state.dirX,
      this.state.dirZ,
      this.state.time,
      this.state.baseY
    );
  }

  public override getCustomCode(
    shaderType: string
  ): { [pointName: string]: string } | null {
    if (shaderType !== 'vertex') return null;

    return {
      CUSTOM_VERTEX_UPDATE_WORLDPOS: `
#ifdef BUSH_RUSTLE_ENABLED
  float bushH = clamp((worldPos.y - bushMotion.w) * 0.42, 0.0, 1.0);
  float bushFlex = bushH * bushH;
  float bushTime = bushMotion.z;
  float breezePhase = bushTime * 1.85 + worldPos.x * 0.65 + worldPos.z * 0.55;
  vec2 bushOffset = vec2(sin(breezePhase), cos(breezePhase * 0.87)) * (0.032 * bushFlex);
  float bushDip = 0.0;
  float bushIntensity = bushDisturb.w;
  if (bushIntensity > 0.001) {
    vec2 away = worldPos.xz - bushDisturb.xy;
    float dist = length(away);
    float prox = 1.0 - smoothstep(0.0, max(0.001, bushDisturb.z), dist);
    vec2 radialDir = dist > 0.001 ? away / dist : vec2(0.0, 1.0);
    float shiver = sin(bushTime * 19.0 + dot(worldPos.xz, vec2(3.9, 4.3)));
    float sway = (0.38 * prox + 0.14) * bushIntensity;
    vec2 push = radialDir * (0.52 * prox * bushIntensity) + bushMotion.xy * (0.24 * prox * bushIntensity);
    vec2 rustle = vec2(shiver, cos(bushTime * 16.0 - worldPos.x * 3.5)) * (0.22 * sway);
    bushOffset += (push + rustle) * bushFlex;
    bushDip = (0.14 * prox * bushIntensity) * bushFlex;
  }
  worldPos.xz += bushOffset;
  worldPos.y -= bushDip;
  vPositionW = vec3(worldPos);
#endif`,
    };
  }
}

export function stepBushRustleIntensity(
  state: BushRustleState,
  dt: number,
  entered: boolean,
  unitX: number,
  unitZ: number,
  moveSpeed: number,
  dirX: number,
  dirZ: number
): void {
  state.time += dt;
  state.intensity *= Math.exp(-BUSH_RUSTLE_DECAY_RATE * Math.max(0, dt));

  if (entered) {
    state.disturbX = unitX;
    state.disturbZ = unitZ;
    state.dirX = dirX;
    state.dirZ = dirZ;
    state.intensity = 1.0;
    return;
  }

  if (moveSpeed > BUSH_MOVE_SPEED_THRESHOLD) {
    const follow = Math.min(1, dt * 12);
    state.disturbX += (unitX - state.disturbX) * follow;
    state.disturbZ += (unitZ - state.disturbZ) * follow;
    state.dirX = dirX;
    state.dirZ = dirZ;
    const target = Math.min(1.0, 0.35 + moveSpeed * 0.1);
    if (target > state.intensity) {
      state.intensity = target;
    }
  } else if (state.intensity < BUSH_STOP_EPSILON) {
    state.intensity = 0;
  }
}

/**
 * Drives interactive vertex-shader rustling on Harvest Valley bushes when
 * visible units enter or move through them, without leaking fogged enemies.
 */
export class BushRustleController {
  private readonly statesByBushId = new Map<string, BushRustleState>();
  private readonly attachedMaterials = new Set<Material>();
  private readonly plugins = new Map<Material, BushRustleMaterialPlugin>();
  private readonly occupants = new Map<number, TrackedOccupant>();
  private readonly touchedBushes = new Set<string>();
  private readonly scratchPos = { x: 0, z: 0 };
  private elapsedTime = 0;
  private stampCounter = 0;
  private enabled = true;

  public setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    for (const plugin of this.plugins.values()) {
      plugin.setEnabled(enabled);
    }
    if (!enabled) {
      for (const state of this.statesByBushId.values()) state.intensity = 0;
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public attachBushMeshes(
    map: MapDefinition,
    bushMeshes: ReadonlyMap<string, Mesh[]>
  ): void {
    const heightById = new Map<string, number>();
    for (const lm of map.landmarks) {
      if (lm.type === 'bush') {
        heightById.set(lm.id, lm.height);
      }
    }

    for (const [bushId, meshes] of bushMeshes.entries()) {
      let state = this.statesByBushId.get(bushId);
      if (!state) {
        state = {
          id: bushId,
          baseY: (heightById.get(bushId) ?? 0) + 0.065,
          disturbX: 0,
          disturbZ: 0,
          disturbRadius: BUSH_DISTURB_RADIUS_METERS,
          intensity: 0,
          dirX: 0,
          dirZ: 0,
          time: this.elapsedTime,
        };
        this.statesByBushId.set(bushId, state);
      }

      for (const mesh of meshes) {
        const mat = mesh.material;
        if (!mat || this.attachedMaterials.has(mat)) continue;
        this.attachedMaterials.add(mat);
        this.plugins.set(mat, new BushRustleMaterialPlugin(mat, state, this.enabled));
      }
    }
  }

  public update(
    dt: number,
    visionIndex: VisionMapIndex | null,
    entities: ReadonlyMap<number, EntityRenderState>
  ): void {
    if (!this.enabled || this.statesByBushId.size === 0 || dt <= 0) return;

    this.elapsedTime += dt;
    this.stampCounter += 1;
    const stamp = this.stampCounter;
    this.touchedBushes.clear();

    if (visionIndex) {
      for (const ent of entities.values()) {
        if (ent.isDead || ent.isFogged) continue;
        const type = ent.entityType ?? 'champion';
        if (type !== 'champion' && type !== 'minion' && type !== 'monster') continue;

        const x = ent.mesh.position.x;
        const z = ent.mesh.position.z;
        this.scratchPos.x = x;
        this.scratchPos.z = z;
        const bushId = findContainingBushId(visionIndex, this.scratchPos);
        const prev = this.occupants.get(ent.id);
        let dirX = 0;
        let dirZ = 0;
        let speed = 0;

        if (prev) {
          const dx = x - prev.x;
          const dz = z - prev.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 1e-4) {
            dirX = dx / dist;
            dirZ = dz / dist;
            speed = dist / dt;
          }
        }

        const entered = bushId !== null && prev?.bushId !== bushId;
        if (prev) {
          prev.bushId = bushId;
          prev.x = x;
          prev.z = z;
          prev.seenStamp = stamp;
        } else {
          this.occupants.set(ent.id, { bushId, x, z, seenStamp: stamp });
        }

        if (!bushId) continue;
        const state = this.statesByBushId.get(bushId);
        if (!state) continue;

        this.touchedBushes.add(bushId);
        stepBushRustleIntensity(state, dt, entered, x, z, speed, dirX, dirZ);
      }
    }

    for (const [id, occ] of this.occupants.entries()) {
      if (occ.seenStamp !== stamp) {
        this.occupants.delete(id);
      }
    }

    const decay = Math.exp(-BUSH_RUSTLE_DECAY_RATE * dt);
    for (const [bushId, state] of this.statesByBushId.entries()) {
      if (this.touchedBushes.has(bushId)) continue;
      state.time = this.elapsedTime;
      state.intensity *= decay;
      if (state.intensity < BUSH_STOP_EPSILON) {
        state.intensity = 0;
      }
    }
  }

  public dispose(): void {
    this.statesByBushId.clear();
    this.attachedMaterials.clear();
    this.plugins.clear();
    this.occupants.clear();
    this.touchedBushes.clear();
  }
}
