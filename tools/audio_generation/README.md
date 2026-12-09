# Zoonexus ElevenLabs Audio Generation Pipeline

Zero-dependency Python 3.10+ CLI that generates all **206 non-music clips** defined in [`music.md`](../../music.md) (**162 SFX + 44 VO/Announcer**) into organized directories under `packages/client/public/audio/`.

Existing music files in `packages/client/public/audio/music/` are never modified.

## 1. Setup

Add your ElevenLabs API key to the repository root `.env` (already gitignored):

```env
ELEVENLABS_API_KEY=sk_...
```

Preview the full plan and live credit balance without spending any credits:

```bash
python tools/audio_generation/generate_audio.py --dry-run
```

## 2. Pin Consistent Voices (`voices.json`)

All 4 speakers (`announcer`, `kikicha`, `lily`, `ignatius`) are pinned in [`voices.json`](voices.json) so every line—across `--sample`, full runs, and future retakes—uses the exact same voice.

**Option A — Generate custom voices from `music.md` descriptions (Voice Design API):**

```bash
# Generates 3 preview MP3s per speaker under .tmp/audio_voice_previews/<speaker>/
python tools/audio_generation/generate_audio.py --design-voices

# Listen to preview_1..3.mp3, then permanently save & pin your favorite:
python tools/audio_generation/generate_audio.py --select-voice announcer 1
python tools/audio_generation/generate_audio.py --select-voice kikicha 2
python tools/audio_generation/generate_audio.py --select-voice lily 1
python tools/audio_generation/generate_audio.py --select-voice ignatius 3
```

**Option B — Use existing voices from your ElevenLabs account / Voice Library (0 design credits):**

```bash
python tools/audio_generation/generate_audio.py --list-voices
```

Then paste your chosen `voice_id` values into [`voices.json`](voices.json).

## 3. Recommended Run Order (`--sample` -> Full Run)

1. **Test 1 clip per subcategory (16 clips, ~600–800 credits):**
   ```bash
   python tools/audio_generation/generate_audio.py --sample --dry-run
   python tools/audio_generation/generate_audio.py --sample
   ```
   Listen to all 4 voices (`ann_welcome`, `vo_kikicha_pick`, `vo_lily_pick`, `vo_ignatius_pick`) and 1 SFX from every subcategory.

2. **Tweak & regenerate any clip you want (optional):**
   Edit [`tts_scripts.json`](tts_scripts.json) or [`voices.json`](voices.json), then re-run just that clip or subcategory:
   ```bash
   python tools/audio_generation/generate_audio.py --clip vo_kikicha_pick --force
   python tools/audio_generation/generate_audio.py --only champions/lily/vo --force
   ```

3. **Generate all remaining 190 clips (resumes automatically):**
   ```bash
   python tools/audio_generation/generate_audio.py
   ```
   Already-generated `.mp3` files are automatically skipped, and every TTS line reuses the exact pinned `voice_id`s from `voices.json`. If interrupted, simply run the same command again to pick up where it left off.

## Useful Flags

- `--max-credits 10000` — Stop cleanly before exceeding a credit cap for the current run.
- `--sfx-only` / `--vo-only` — Generate only SFX or only voice lines.
- `--only items structures` — Generate only selected subcategories.
- `--skip-optional` — Skip `ann_shutdown` and `sfx_brush_crop_rustle`.
- `--no-trim` — Keep raw ElevenLabs audio without `ffmpeg` dead-silence trimming on non-looping clips.
- `--export-catalog` — Emit `tools/audio_generation/audio_catalog.json` with all 206 clip paths, mixer channels, and loop flags for client integration.
