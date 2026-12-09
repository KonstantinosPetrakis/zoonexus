import { describe, expect, it } from 'vitest';
import {
  createLoadProgressEmitter,
  EngineLoadProgress,
  interpolateStagePercent,
  LOAD_STAGE_BANDS,
} from '../src/game/load_progress';

describe('load_progress', () => {
  it('defines contiguous stage bands spanning 0 to 100', () => {
    const ordered = [
      LOAD_STAGE_BANDS.mapData,
      LOAD_STAGE_BANDS.arenaModel,
      LOAD_STAGE_BANDS.preloadAssets,
      LOAD_STAGE_BANDS.prewarmShaders,
      LOAD_STAGE_BANDS.finalize,
    ];
    expect(ordered[0].start).toBe(0);
    for (let i = 1; i < ordered.length; i++) {
      expect(ordered[i].start).toBe(ordered[i - 1].end);
      expect(ordered[i].end).toBeGreaterThan(ordered[i].start);
    }
    expect(ordered[ordered.length - 1].end).toBe(100);
  });

  it('clamps stage ratios to [0, 1]', () => {
    expect(interpolateStagePercent(LOAD_STAGE_BANDS.arenaModel, -0.5)).toBe(5);
    expect(interpolateStagePercent(LOAD_STAGE_BANDS.arenaModel, 0.5)).toBe(23);
    expect(interpolateStagePercent(LOAD_STAGE_BANDS.arenaModel, 1.5)).toBe(40);
    expect(interpolateStagePercent(LOAD_STAGE_BANDS.arenaModel, Number.NaN)).toBe(5);
  });

  it('emits monotonic progress and skips duplicate updates', () => {
    const events: EngineLoadProgress[] = [];
    const emit = createLoadProgressEmitter((p) => events.push(p));

    emit(LOAD_STAGE_BANDS.arenaModel, 0.5, 'Loading arena…');
    emit(LOAD_STAGE_BANDS.arenaModel, 0.5, 'Loading arena…');
    emit(LOAD_STAGE_BANDS.arenaModel, 0.2, 'Loading arena…');
    emit(LOAD_STAGE_BANDS.prewarmShaders, 1, 'Compiling shaders…');

    expect(events).toEqual([
      { percent: 23, label: 'Loading arena…' },
      { percent: 95, label: 'Compiling shaders…' },
    ]);
  });
});
