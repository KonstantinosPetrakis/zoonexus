import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALL_AUDIO_CLIP_IDS,
  AUDIO_CATALOG,
  CHAMPION_EMOTE_VO_BY_ID,
  CHAMPION_PICK_VO_BY_ID,
} from '../../src/audio/audio_catalog';

function walkMp3Files(rootDir: string, baseDir = rootDir): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    const full = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkMp3Files(full, baseDir));
    } else if (entry.isFile() && entry.name.endsWith('.mp3')) {
      const rel = path.relative(baseDir, full).replace(/\\/g, '/');
      results.push(`/audio/${rel}`);
    }
  }
  return results.sort();
}

describe('Audio Catalog Parity with Generated MP3s', () => {
  const publicAudioDir = path.resolve(__dirname, '../../public/audio');

  it('has exact 1-to-1 parity between all 210 generated mp3 files and AUDIO_CATALOG', () => {
    const diskPaths = walkMp3Files(publicAudioDir);
    const catalogPaths = ALL_AUDIO_CLIP_IDS.map((id) => AUDIO_CATALOG[id].path).sort();

    expect(diskPaths).toHaveLength(210);
    expect(ALL_AUDIO_CLIP_IDS).toHaveLength(210);
    expect(new Set(ALL_AUDIO_CLIP_IDS).size).toBe(210);
    expect(catalogPaths).toEqual(diskPaths);
  });

  it('configures seamless loop flags and valid mixer channels cleanly', () => {
    const expectedLoops = new Set([
      'mus_champ_select',
      'mus_main_game',
      'sfx_well_capture_loop',
      'sfx_item_immolate_aura',
      'sfx_ignatius_q_loop',
      'sfx_ignatius_w_zone_loop',
      'vo_kikicha_ctrl3',
      'vo_lily_ctrl3',
      'vo_ignatius_ctrl3',
    ]);

    const actualLoops = new Set(
      ALL_AUDIO_CLIP_IDS.filter((id) => AUDIO_CATALOG[id].loop).map((id) => String(id))
    );
    expect(actualLoops).toEqual(expectedLoops);

    for (const id of ALL_AUDIO_CLIP_IDS) {
      const meta = AUDIO_CATALOG[id];
      expect(['music', 'sfx', 'announcer', 'ui']).toContain(meta.channel);
      expect(meta.volumeTrim).toBeGreaterThan(0);
      expect(meta.maxConcurrent).toBeGreaterThanOrEqual(1);
    }
  });

  it('maps champion pick and emote VO clips cleanly', () => {
    expect(CHAMPION_PICK_VO_BY_ID.kikicha).toBe('vo_kikicha_pick');
    expect(CHAMPION_PICK_VO_BY_ID.lily).toBe('vo_lily_pick');
    expect(CHAMPION_PICK_VO_BY_ID.ignatius).toBe('vo_ignatius_pick');

    expect(CHAMPION_EMOTE_VO_BY_ID.kikicha?.dance).toBe('vo_kikicha_ctrl3');
    expect(CHAMPION_EMOTE_VO_BY_ID.lily?.dance).toBe('vo_lily_ctrl3');
    expect(CHAMPION_EMOTE_VO_BY_ID.ignatius?.dance).toBe('vo_ignatius_ctrl3');
  });
});
