# Zoonexus Developer Setup, Scripts & Profiling

This guide covers environment prerequisites, asset/map generation, development scripts, `.env` testing modes, and Harvest Valley profiling.

---

## Prerequisites

- [Node.js](https://nodejs.org/) (22 LTS recommended)
- [pnpm](https://pnpm.io/) (`>= 10.3.0`)
- Blender **5.2.2 LTS** on `PATH` for `pnpm mapgen`. Check it with `blender --version`.
- **FFmpeg** (system dependency, with `libmp3lame`) on `PATH` for `pnpm compress:audio`. Check it with `ffmpeg -version`.
- Playwright Chromium for model export. Install it after `pnpm install`.

## Installation

```bash
# Clone the repository
git clone https://github.com/your-username/zoonexus.git
cd zoonexus

# Install dependencies across all workspace packages
pnpm install
```

## Generate the Arena and Props

```sh
pnpm exec playwright install chromium
pnpm modelgen
pnpm mapgen
```

`modelgen` generates the reusable prop library under `tools/map_generation/harvest_valley/`, projectiles under `packages/client/public/models/projectiles/`, and accessory drafts beside their factories under `tools/asset_generation/accessories/`. `mapgen` combines the props with the terrain and exports the baked arena to `packages/client/public/models/harvest_valley.glb`. It also exports the gameplay map JSON from the region labels. Regenerate the ignored GLBs locally before packaging the full map.

If an older checkout still has standalone prop GLBs under `packages/client/public/models/harvest_valley/`, move them to the new directory before building the client.

Run `pnpm championgen kikicha` to export Kikicha’s unrigged T-pose beside its factory under `tools/asset_generation/characters/`, or omit the ID to export all character drafts. Commit game-ready champions under `packages/client/public/models/champions/`. See the [ground texture guide](../tools/map_generation/textures/harvest_valley/harvest_valley_textures.md) for ground material authoring.

---

## Development Scripts

| Command | Action |
| --- | --- |
| `pnpm dev` | Starts the client development server (Vite) |
| `pnpm dev:app` | Starts the Neutralinojs desktop app in dev mode with Vite HMR |
| `pnpm dev:hitch` | Launches an interactive Chrome session that records freezes and FPS drops (`< 100 FPS`) with V8 call stacks, WebGL stalls, and source-mapped reports in `.tmp/hitch-reports/latest.md` |
| `pnpm dev:profile` | Profiles a Harvest Valley practice match in Chrome with GPU and CPU controls |
| `pnpm dev:server` | Starts the authoritative game server with hot reload |
| `pnpm dev:website` | Starts the `@zoonexus/website` promotional landing site (Vite) |
| `pnpm promo:video` | Renders the 31.5s Zoonexus promotional video using the live client engine and assets |
| `pnpm test` | Runs the Vitest suites across packages |
| `pnpm build` | Typechecks all packages (`tsc -b`) and packages the web bundle into `dist/zoonexus-web.zip` |
| `pnpm build:web` | Builds the raw Vite client web bundle (`dist/web/`) |
| `pnpm build:website` | Builds the `@zoonexus/website` static site (`packages/website/dist/`) |
| `pnpm build:app` | Packages desktop release archives (`.zip` / `.tar.gz`) + `zoonexus-web.zip` and cleans raw client files (`--app [win\|linux\|mac\|all]`) |
| `pnpm build:client` | Packages `dist/zoonexus-web.zip` and desktop release archives for Windows, Linux, and macOS |
| `pnpm build:server` | Builds Node SEA standalone server executables (`--server [win\|linux\|mac\|all]`; also `:win`, `:linux` for x64+arm64, `:mac`) |
| `pnpm build:all` | Builds everything (`build:client` + `build:server` for Windows, Linux, and macOS) |
| `pnpm typecheck` | Typechecks monorepo packages and tooling scripts |
| `pnpm modelgen [asset-id]` | Generates all prop, projectile, and accessory GLBs, or the GLBs for a selected asset |
| `pnpm championgen [asset-id]` | Generates character drafts beside their authoring files |
| `pnpm compress:asset-images` | Replaces eligible model reference PNGs with quality-70 JPEGs and updates the specs |
| `pnpm compress:audio` | Recursively converts audio files in `packages/client/public/audio` to MP3 (requires system `ffmpeg` on `PATH`) |
| `pnpm mapgen` | Regenerates `harvest_valley.glb` and `harvest_valley.json` via headless Blender |
| `pnpm clean` | Removes stray compiled artifacts and cache |
| `pnpm version:bump <target>` | Updates `"version"` in lockstep across root `package.json`, all 5 `packages/*/package.json`, and `neutralino.config.json` (`patch`, `minor`, `major`, or explicit SemVer) |
| `pnpm version:check` | Verifies all 7 version manifests match root `package.json` (enforced in CI) |
| `pnpm verify` | **Full CI validation**: `tsc -b && vitest run && pnpm --filter @zoonexus/client build` |

---

## Profile Harvest Valley

With Google Chrome installed and the arena generated, run `pnpm dev:profile` and choose a numbered GPU and CPU slowdown multiplier. The command starts a local Vite client (enforcing `High` graphics + native MSAA), an isolated Level-18 practice server (`4v4` bot-lane minion waves + clash sustain), and a headless Red Kikicha WebSocket bot (`scripts/profile_bot.ts`). The default 40-second capture runs **Scene 1** (20s: mid-river walk through `mid_bush_1`, center creek, and `mid_bush_2`, then rapid camera shaking across lanes) followed by **Scene 2** (20s: 56 clashing bot-lane minions + Blue Ignatius and Red Kikicha exchanging ability combos and attacks on the same view).

Playwright injects the temporary measurement function into the loaded development tab for each scene, sampling Babylon frame and GPU timers plus client network telemetry, and reports combined stats, per-scene stats, `minFps`, and `<60 FPS` frame drops (`> 16.67 ms`). The profiler lives in `scripts/`, outside the shipped client bundle. Use `--scene 1` or `--scene 2` to isolate a scene, or `--manual` to control the champion and camera yourself.

```sh
pnpm dev:profile --list-gpus
pnpm --silent dev:profile --gpu 2 --cpu 3 --headless --uncapped --size 1920x1080 --json
```

Use a number from your machine's GPU list. `--gpu 0` uses Chrome's default adapter, and direct adapter selection is supported on Windows. `--cpu 1` runs without CPU throttling. Headless runs default to 1920×1080. Use `--size` to match another display or set the same resolution across runs, and compare the reported render resolution and capture duration. For ongoing client work, `--url http://localhost:5180` reuses an existing Vite client.

### Interactive Hitch & Freeze Recorder (`pnpm dev:hitch`)

When investigating intermittent freezes, shader stalls, GC pauses, or FPS drops that are hard to reproduce in a scripted benchmark, run `pnpm dev:hitch` and play for as long as needed. Stop recording at any time by pressing **Enter**, **Ctrl+C**, or closing Chrome.

```sh
# Standalone (starts a local Vite client + local game server automatically)
pnpm dev:hitch

# Practice / Level-18 server, or attach to an already-running Vite client
pnpm dev:hitch --practice --level-18
pnpm dev:hitch --url http://localhost:5180

# Custom FPS floor, GPU selection, uncapped VSync, or zero-CDP-profiler mode
pnpm dev:hitch --min-fps 100 --gpu 1 --uncapped
pnpm dev:hitch --no-cpu-profile
```

- **Flat memory for long sessions**: rotates rolling `60s` V8 CPU profiler chunks (`2000 µs` sampling, configurable via `--chunk-seconds`), discards clean chunks immediately, and suppresses probe recording across the rotation boundary so rotations never self-trigger.
- **Full attribution**: injects a plain-JS browser probe (`scripts/hitch_browser_probe.js`) that coalesces consecutive slow frames (`>= 10 ms` / `< 100 FPS` by default, configurable via `--min-fps` / `--threshold`) into episodes and records Babylon frame/GPU/mesh-delta counters, slow WebGL calls (`compileShader`, `linkProgram`, `texImage2D`, `bufferData`, `readPixels`, `finish`, `flush`), JS heap deltas, Long Animation Frame (`LoAF`) entries, and V8 call stacks.
- **Source-mapped reports**: post-processes frames at exit via Node's built-in `SourceMap` (mapping `.ts`/`.tsx` lines and Vite `deps/chunk-*.js` bundles to original source files with zero gameplay overhead) and writes severity-sorted outputs (in-arena freezes -> severe `<= 30 FPS` -> moderate `<= 60 FPS` -> minor `<= 100 FPS`) to `.tmp/hitch-reports/`:
  - `latest.md` / `hitch-report-<timestamp>.md` — human- and agent-readable summary
  - `latest.json` / `hitch-report-<timestamp>.json` — full structured telemetry
  - `hitch-<timestamp>-*.cpuprofile` — raw Chrome DevTools CPU profiles for the top 3 worst in-arena incidents

---

## Generate Promotional Video (`pnpm promo:video`)

`pnpm promo:video` drives the real Babylon.js Harvest Valley renderer, VFX pools, React HUD, and FFmpeg stitching pipeline from an isolated script directory (`scripts/promo_video/`) without modifying `packages/client/`. Requires Chrome/Playwright Chromium, system `ffmpeg`/`ffprobe`, and generated Harvest Valley assets (`pnpm modelgen && pnpm mapgen`).

### Common Commands

```sh
# 16:9 High-Quality Master MP4 (1920x1080, 30fps from 60fps capture -> dist/promo/zoonexus_promo.mp4)
pnpm promo:video

# 16:9 Web-Ready Compressed WebM (1920x1080, 30fps, <=10MB VP9+Opus -> dist/promo/zoonexus_promo.webm)
pnpm promo:video -- --web

# 9:16 Vertical Master MP4 & Web-Ready WebM (1080x1920, 30fps)
pnpm promo:video -- --aspect 9:16
pnpm promo:video -- --web --aspect 9:16
```

### Useful Options

| Flag | Default | Notes |
| --- | --- | --- |
| `--aspect <16:9\|9:16\|21:9>` | `16:9` | Output aspect preset (`9:16` -> `dist/promo/zoonexus_promo_9x16.*`) |
| `--fps <n>` | `30` | Final output FPS after temporal downsample (defaults to `30` for both MP4 and `--web`) |
| `--render-fps <n>` | `2x --fps` | Internal capture FPS (`60fps -> 30fps` avoids fractional pulldown judder) |
| `--web` | `false` | Two-pass `libvpx-vp9` + `libopus` WebM encode capped at `10 MB` (`30fps`) |
| `--format <mp4\|webm\|both>` | `mp4` | Output container/codec (`webm` with `--web`) |
| `--max-mb <n>` | unset (`10` w/ `--web`) | Enables two-pass bitrate targeting to fit under `<n>` MB |
| `--scenes <1..6>` | `1,2,3,4,5,6` | Render a subset of scenes |
| `--logo <path>` | `scripts/promo_video/zoonexus.gif` | Transparent animated Zoonexus logo for Scene 6 meteor shatter reveal |
| `--music <path>` / `--no-music` | `scripts/promo_video/zoonexus.mp3` | Background music track (mixed under sidechain-ducked SFX & Victory announcer) |

See [scripts/promo_video/README.md](../scripts/promo_video/README.md) for scene breakdowns and audio/asset customization details.

---

## Server Configuration, CLI Flags & Testing Modes

Configuration precedence (highest to lowest): **CLI flags > process environment variables > `.env` file > built-in defaults**.
When running as a standalone Node SEA executable, `.env` discovery checks `process.cwd()` (up to 4 parents) and falls back to the directory containing the executable.

| CLI Flag | `.env` Variable | Default | Description |
| --- | --- | --- | --- |
| `-p, --port <n>` | `PORT` / `DEV_SERVER_PORT` | `3000` | HTTP & WebSocket listen port |
| `--host <addr>` | `HOST` | all interfaces | Bind hostname or IP address |
| `-r, --rooms <n>` / `--room-count <n>` | `ROOM_COUNT` | `3` | Number of concurrent lobby/match rooms |
| `-t, --empty-timeout <s>` | `EMPTY_MATCH_TIMEOUT_SECONDS` | `60` | Grace period before empty match shutdown |
| `-s, --speed <n>` | `GAME_SPEED_MULTIPLIER` | `1` | Simulation tick speed multiplier (`>= 0.1`) |
| `--practice` / `--no-practice` | `PRACTICE_MODE` | `false` | Grants `100,000` starting gold, spawns immortal dummies, and fast-forwards to `03:00` |
| `--wave-clash` / `--no-wave-clash` | `PRACTICE_WAVE_CLASH` | `false` | Spawns 2v2 bot-lane minion waves (requires practice mode) |
| `--level-18` / `--no-level-18` | `START_AT_LEVEL_18` | `false` | Starts champions at Level 18 with full stat growth and 18 skill points |
| `-e, --env-file <path>` | — | auto-discovered | Loads a specific `.env` file before applying CLI overrides |
| `-v, --version` / `-h, --help` | — | — | Prints server version or CLI usage and exits |

> [!NOTE]
> **Cross-building macOS Node SEA binaries (`pnpm build:server:mac`):**
> On a macOS host, `codesign --remove-signature` and `codesign --force --sign -` run automatically. When cross-building `mac` targets from Windows or Linux, `postject` injects the SEA blob without Apple's `codesign` tool, so Apple Silicon Macs will require `codesign --force --sign - dist/zoonexus-server-mac_arm64` (or building on a macOS CI runner such as `macos-15-intel`) before execution.

See [`.env.example`](../.env.example) for the complete list of client, server, audio, and graphics environment variables.

---

## Verification Protocol

For regular development tasks, run lightweight verification (`npx tsc -b` / `pnpm typecheck` and `pnpm test`). See [`.agents/RULES.md`](RULES.md#4-verification-protocol--agent-recipes) for when full CI validation (`pnpm verify`) or profiler captures are appropriate.

```bash
pnpm verify
```

---

## Versioning & GitHub Actions CI/CD

All workspace manifests (`package.json`, `packages/{shared,content,server,client,website}/package.json`, and `neutralino.config.json`) share a single lockstep version managed via:

```bash
pnpm version:bump patch      # or minor | major | 0.2.0 | 0.2.0-beta.1
pnpm version:check           # confirms all 7 manifests match root package.json
```

The unified workflow [`.github/workflows/pipeline.yml`](../.github/workflows/pipeline.yml) runs on pushes and pull requests to `main` (and manual `workflow_dispatch`):

1. **Verify (`verify`)**: Runs `pnpm version:check`, `pnpm typecheck`, and `pnpm test`. Any failure halts the entire pipeline.
2. **Version-Gated Releases (`build-client`, `build-server-linux-win`, `build-server-mac`, `publish-release`)**:
   - Checks whether GitHub Release `v<version>` (from root `package.json`) already exists.
   - **If already released**: Omits the heavy binary builds/release (logging `Omitting release: version x.x.x is already released.`) and runs a fast `pnpm build:web` bundle check instead.
   - **If not yet released** (or manually triggered with `force_release: true`): Regenerates/restores cached 3D `.glb` assets (`pnpm modelgen && pnpm mapgen`), builds all Windows/Linux/macOS client & server binaries (with native `codesign` on `macos-15-intel`), smoke-tests the server binaries, verifies the release asset filenames, generates `SHA256SUMS.txt`, and publishes GitHub Release `v<version>`.
3. **Website Deployment (`build-website` → `deploy-pages`)**: Builds `@zoonexus/website` and deploys to GitHub Pages on `main` after `verify` (and `publish-release`, when triggered) succeeds.
