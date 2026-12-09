# Zoonexus Promo Video Generator

Generates a deterministic, **31.5-second** promotional video (`dist/promo/zoonexus_promo.*`) directly from the real Babylon.js client engine, shaders, VFX, audio, and React HUD, without modifying `packages/client/`.

## Prerequisites

1. Harvest Valley arena & props generated:
   ```sh
   pnpm exec playwright install chromium
   pnpm modelgen
   pnpm mapgen
   ```
2. System `ffmpeg` and `ffprobe` available on `PATH` (with `libx264`, `libvpx-vp9`, `libopus`, and `aac` encoders).
3. Local assets in `scripts/promo_video/`:
   - `zoonexus.gif` — transparent animated logo revealed in Scene 6
   - `zoonexus.mp3` — 31.5s background music track (optional; pass `--no-music` to mute music while keeping SFX, or compress a `.wav` via `pnpm compress:audio -- --dir scripts/promo_video`)

## Quick Commands

```sh
# 16:9 High-Quality Master MP4 (1920x1080, 30fps)
pnpm promo:video

# 16:9 Web-Compressed WebM (1920x1080, 30fps, <=10MB VP9+Opus)
pnpm promo:video -- --web

# 9:16 Vertical Master MP4 (1080x1920, 30fps -> dist/promo/zoonexus_promo_9x16.mp4)
pnpm promo:video -- --aspect 9:16

# 9:16 Vertical Web-Compressed WebM (1080x1920, 30fps, <=10MB -> dist/promo/zoonexus_promo_9x16.webm)
pnpm promo:video -- --web --aspect 9:16
```

## All CLI Options

Run `pnpm promo:video -- --help` for the full list:

- `--aspect <16:9|9:16|21:9>`: Resolution preset (`1920x1080`, `1080x1920`, `2560x1080`). Non-`16:9` aspects automatically append `_9x16` or `_21x9` to the default output filename.
- `--size <WxH>`: Override pixel dimensions directly.
- `--fps <n>`: Output FPS (default `30` across both MP4 and `--web`).
- `--render-fps <n>`: Internal stepped simulation/capture FPS before temporal downsampling (defaults to `2 * --fps`, i.e., `60fps -> 30fps`, for clean 2:1 shutter blending without pulldown judder).
- `--format <mp4|webm|both>`: Output container/codec (`mp4` by default, `webm` when `--web` is set).
- `--max-mb <n>`: Target maximum file size in MB via two-pass encoding (`--web` sets `10`).
- `--web`: Preset equivalent to `--format webm --max-mb 10 --fps 30`.
- `--scenes <1,2,...>`: Render only selected scenes (e.g. `--scenes 2,3`).
- `--out <path>`: Custom output file path.
- `--logo <path>` / `--music <path>` / `--no-music` / `--no-audio`: Override or toggle Scene 6 logo and audio layers.
- `--headed` / `--keep-temp`: Show Chrome during capture or keep intermediate clips in `dist/promo/.tmp/`.

## Scene Breakdown (`31.5s` Total)

1. **Scene 1 (`5.0s`)** — Blue base -> Top Lane -> Bramblehorn Pit drone sweep with marching VAT minions (`scene1_top_lane_drone.ts`).
2. **Scene 2 (`7.5s`)** — High top-down linear drone sweep from West Altar across Center Creek & Health Relic to East Altar (`scene2_river_altars.ts`).
3. **Scene 3 (`5.5s`)** — Blue Kikicha vs Red Ignatius 1v1 duel in Top Lane with the live React POV HUD (`scene3_hero_duel.ts`).
4. **Scene 4 (`5.5s`)** — UI-free 3v1 fight against Bramblehorn inside the pit (`scene4_boss_fight.ts`).
5. **Scene 5 (`4.5s`)** — Red Nexus destruction settling onto a clean Victory overlay (`scene5_nexus_victory.ts`).
6. **Scene 6 (`3.5s`)** — Brief pause on the Victory frame, 53-piece radial Voronoi 3D glass shatter, and transparent `zoonexus.gif` emergence (`scene6_glass_shatter_logo.ts`).
