export interface EngineLoadProgress {
  /** Monotonically non-decreasing overall percentage in [0, 100]. */
  percent: number;
  /** Human-readable description of the active loading phase. */
  label: string;
}

export interface LoadStageBand {
  readonly start: number;
  readonly end: number;
}

/**
 * Percentage bands [start, end] for each sequential client boot stage.
 *
 * Total = 100%:
 * - `mapData`        (0 -> 5,   5%):  Map JSON fetch + NavGrid/pathfinder build.
 * - `arenaModel`     (5 -> 40,  35%): `harvest_valley.glb` download (0..85% of band) + mesh/collider setup.
 * - `preloadAssets`  (40 -> 70, 30%): Unit GLBs + VFX/projectile models & textures.
 * - `prewarmShaders` (70 -> 95, 25%): WebGL `forceCompilationAsync` across arena, unit, VFX, and bush materials.
 * - `finalize`       (95 -> 100, 5%): `scene.executeWhenReady` + initial frame readiness.
 *
 * Every stage computes its internal 0..1 ratio dynamically from runtime asset/shader
 * counts or download bytes, so adding new champions, projectiles, VFX, or shaders
 * requires zero updates here.
 */
export const LOAD_STAGE_BANDS = {
  mapData: { start: 0, end: 5 },
  arenaModel: { start: 5, end: 40 },
  preloadAssets: { start: 40, end: 70 },
  prewarmShaders: { start: 70, end: 95 },
  finalize: { start: 95, end: 100 },
} as const satisfies Record<string, LoadStageBand>;

/**
 * Maps a stage's local `[0, 1]` completion ratio into its global `[0, 100]` band.
 */
export function interpolateStagePercent(band: LoadStageBand, ratio01: number): number {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio01) ? ratio01 : 0));
  return Math.round(band.start + (band.end - band.start) * clamped);
}

/**
 * Creates a monotonic progress emitter that prevents the bar from jumping backward
 * across async callbacks and skips duplicate `{ percent, label }` notifications.
 */
export function createLoadProgressEmitter(
  onProgress?: (progress: EngineLoadProgress) => void
): (band: LoadStageBand, ratio01: number, label: string) => void {
  let maxPercent = 0;
  let lastLabel = '';

  return (band, ratio01, label) => {
    if (!onProgress) return;
    const nextPercent = Math.max(maxPercent, interpolateStagePercent(band, ratio01));
    if (nextPercent === maxPercent && label === lastLabel) return;
    maxPercent = nextPercent;
    lastLabel = label;
    onProgress({ percent: nextPercent, label });
  };
}
