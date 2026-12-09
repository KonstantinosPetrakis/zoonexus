import { describe, expect, it } from 'vitest';
import {
  computeOverallProgress,
  getVideoAssetPath,
  selectVideoVariant,
} from '../src/hooks/useAssetPreloader';

describe('Asset preloader helpers', () => {
  it('selects 9:16 video on portrait viewports and 16:9 on landscape', () => {
    expect(selectVideoVariant(1920, 1080)).toBe('16x9');
    expect(selectVideoVariant(1280, 720)).toBe('16x9');
    expect(selectVideoVariant(390, 844)).toBe('9x16');
  });

  it('resolves video paths against subpath base URLs', () => {
    expect(getVideoAssetPath('16x9', '/zoonexus/')).toBe(
      '/zoonexus/videos/zoonexus_promo_16x9.webm'
    );
    expect(getVideoAssetPath('9x16', './')).toBe('./videos/zoonexus_promo_9x16.webm');
  });

  it('computes weighted progress accurately', () => {
    expect(computeOverallProgress(0, 0, 3)).toBe(0);
    expect(computeOverallProgress(0.5, 3, 3)).toBe(60);
    expect(computeOverallProgress(1, 3, 3)).toBe(100);
    expect(computeOverallProgress(null, 3, 3)).toBe(20);
  });
});
