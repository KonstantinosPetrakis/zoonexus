import { Scene, UniversalCamera, Vector3 } from '@babylonjs/core';
import { computeElevation, HARVEST_VALLEY_MAP } from '@zoonexus/shared';
import { AspectPreset } from '../promo_types';

export interface CameraKeyframe {
  t: number; // Normalized 0..1 across scene
  pos: readonly [number, number, number];
  target: readonly [number, number, number];
  fovRad?: number;
}

export interface ShakeBurst {
  startSec: number;
  durationSec: number;
  amplitudeMeters: number;
  frequencyHz?: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleComponent(
  keyframes: readonly CameraKeyframe[],
  pick: (k: CameraKeyframe) => number,
  u: number
): number {
  if (keyframes.length === 0) return 0;
  if (keyframes.length === 1) return pick(keyframes[0]!);

  const clamped = clamp01(u);
  let segIdx = keyframes.length - 2;
  for (let i = 0; i < keyframes.length - 1; i++) {
    if (clamped <= keyframes[i + 1]!.t) {
      segIdx = i;
      break;
    }
  }

  const k0 = keyframes[Math.max(0, segIdx - 1)]!;
  const k1 = keyframes[segIdx]!;
  const k2 = keyframes[Math.min(keyframes.length - 1, segIdx + 1)]!;
  const k3 = keyframes[Math.min(keyframes.length - 1, segIdx + 2)]!;

  const span = Math.max(1e-5, k2.t - k1.t);
  const localT = clamp01((clamped - k1.t) / span);
  return catmullRom(pick(k0), pick(k1), pick(k2), pick(k3), localT);
}

export function getAspectFovMultiplier(aspect: AspectPreset): number {
  if (aspect === '9:16') return 1.24;
  if (aspect === '21:9') return 0.94;
  return 1.0;
}

export function computeGroundY(x: number, z: number): number {
  return computeElevation(x, z, HARVEST_VALLEY_MAP);
}

export class PromoCameraDirector {
  public readonly camera: UniversalCamera;
  private readonly baseFovRad = 0.8;
  private readonly fovMult: number;
  private readonly scratchPos = new Vector3();
  private readonly scratchTarget = new Vector3();
  private shakes: ShakeBurst[] = [];

  constructor(scene: Scene, aspect: AspectPreset) {
    this.fovMult = getAspectFovMultiplier(aspect);
    this.camera = new UniversalCamera('promoCinematicCam', new Vector3(0, 20, -20), scene);
    this.camera.fov = this.baseFovRad * this.fovMult;
    this.camera.minZ = 0.2;
    this.camera.maxZ = 450;
    this.camera.inputs.clear();
    scene.activeCamera = this.camera;
  }

  public setShakes(shakes: readonly ShakeBurst[]): void {
    this.shakes = [...shakes];
  }

  public setPose(
    pos: readonly [number, number, number],
    target: readonly [number, number, number],
    fovRad = this.baseFovRad,
    elapsedSec = 0
  ): void {
    this.scratchPos.set(pos[0], pos[1], pos[2]);
    this.scratchTarget.set(target[0], target[1], target[2]);
    this.applyDeterministicShakes(elapsedSec);
    this.camera.position.copyFrom(this.scratchPos);
    this.camera.setTarget(this.scratchTarget);
    this.camera.fov = fovRad * this.fovMult;
  }

  public applySpline(keyframes: readonly CameraKeyframe[], u: number, elapsedSec: number): void {
    const px = sampleComponent(keyframes, (k) => k.pos[0], u);
    const py = sampleComponent(keyframes, (k) => k.pos[1], u);
    const pz = sampleComponent(keyframes, (k) => k.pos[2], u);
    const tx = sampleComponent(keyframes, (k) => k.target[0], u);
    const ty = sampleComponent(keyframes, (k) => k.target[1], u);
    const tz = sampleComponent(keyframes, (k) => k.target[2], u);
    const fov = sampleComponent(keyframes, (k) => k.fovRad ?? this.baseFovRad, u);
    this.setPose([px, py, pz], [tx, ty, tz], fov, elapsedSec);
  }

  private applyDeterministicShakes(elapsedSec: number): void {
    let ox = 0;
    let oy = 0;
    let oz = 0;
    for (const s of this.shakes) {
      if (elapsedSec < s.startSec || elapsedSec > s.startSec + s.durationSec) continue;
      const p = (elapsedSec - s.startSec) / Math.max(0.01, s.durationSec);
      const decay = Math.pow(1 - p, 1.8);
      const w = (elapsedSec - s.startSec) * (s.frequencyHz ?? 26) * Math.PI * 2;
      ox += Math.sin(w * 1.13) * s.amplitudeMeters * decay;
      oy += Math.cos(w * 1.57) * s.amplitudeMeters * 0.75 * decay;
      oz += Math.sin(w * 0.89 + 1.2) * s.amplitudeMeters * decay;
    }
    this.scratchPos.x += ox;
    this.scratchPos.y += oy;
    this.scratchPos.z += oz;
    this.scratchTarget.x += ox * 0.55;
    this.scratchTarget.y += oy * 0.55;
    this.scratchTarget.z += oz * 0.55;
  }
}
