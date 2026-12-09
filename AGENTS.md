# Zoonexus Agent Guidelines

Zoonexus is a 2.5D web & desktop MOBA built with TypeScript, Babylon.js, Miniplex ECS, React, and an authoritative Node.js server, architected for **Agent-Driven Development (AX)**.

## Documentation Index (`.agents/`)

- [`.agents/RULES.md`](.agents/RULES.md) — Strict TypeScript, Fog-of-War, canonical state, testing, and engineering standards.
- [`.agents/ARCHITECTURE.md`](.agents/ARCHITECTURE.md) — Monorepo layout, 2.5D coordinate space, client prediction, subsystems, items, spells, and network loop.
- [`.agents/RECIPES.md`](.agents/RECIPES.md) — Step-by-step blueprints for champions, spell archetypes, items, FoW-safe visual events, test fixtures, and profiling.
- [`.agents/PERFORMANCE.md`](.agents/PERFORMANCE.md) — Rendering architecture, GLB packing pipeline, frustum culling, shader invariants, and `GraphicsSettings` tiers.
- [`.agents/SETUP.md`](.agents/SETUP.md) — Prerequisites (Node 22 LTS, pnpm, Blender 5.2.2 LTS, FFmpeg, Playwright Chromium), installation, arena/model generation, full scripts table, `.env` testing modes, and profiling instructions.

## Art Asset Workflows

- Author procedural Three.js models, sculpt specs, and GLB exports under `tools/asset_generation/{props,characters,accessories,projectiles}/`. Keep shared helpers in `{characters,props}/shared/`, Blender scripts in `tools/asset_generation/blender/`, and use `snake_case` for projectile modules (`projectile_<name>.ts`) — never leave loose `.ts` or `.py` files at `asset_generation/` or `characters/` roots.
- Use the [texture generation guide](tools/map_generation/textures/harvest_valley/harvest_valley_textures.md) for tileable albedo, Materialize map generation, and Blender material review.
- Generate prop GLBs with `pnpm modelgen`, character drafts with `pnpm championgen`, and the arena with `pnpm mapgen`. Keep generated GLBs out of Git and commit game-ready champion GLBs. See the [maintainer setup](.agents/SETUP.md#generate-the-arena-and-props) for Chromium and Blender.

## Quick Setup & Common Commands

- **Install & generate arena**: `pnpm install` -> `pnpm exec playwright install chromium` -> `pnpm modelgen` -> `pnpm mapgen`
- **Dev servers**: `pnpm dev:server` (authoritative 30Hz server; accepts CLI flags like `--port`, `--practice`, `--level-18`, `--speed`), `pnpm dev` (Vite client), `pnpm dev:app` (Neutralinojs desktop), or `pnpm dev:website` (promo website)
- **Production packaging**: `pnpm build:web` (web bundle), `pnpm build:client` (web + desktop apps), `pnpm build:server[:win|linux|mac]` (Node SEA server binaries), `pnpm build:website` (promo site static bundle), `pnpm build:all` (everything)
- **Versioning & Releases**: `pnpm version:bump <patch|minor|major|x.y.z>` (updates all 7 manifests in lockstep), `pnpm version:check` (verifies all versions match root `package.json`; enforced in CI — pushing a new version to `main` automatically publishes a GitHub Release via `.github/workflows/pipeline.yml`)
- **Testing & Typechecking**: `npx tsc -b` / `pnpm typecheck`, `pnpm test` (`vitest run`)
- **Full CI validation** (only when explicitly requested or on optimization tasks): `pnpm verify` (`tsc -b && vitest run && pnpm --filter @zoonexus/client build`)
- **Server `.env` & CLI testing modes**: `PRACTICE_MODE=true` (`--practice`), `START_AT_LEVEL_18=true` (`--level-18`), `GAME_SPEED_MULTIPLIER=<n>` (`--speed <n>`) — CLI flags override `.env` (see [`.agents/SETUP.md`](.agents/SETUP.md#server-configuration-cli-flags--testing-modes))

## Quick Invariants for Agents

- **Lightweight Default Verification**: Only run TypeScript builds (`npx tsc -b` / `pnpm typecheck`) and the app's Vitest suites (`pnpm test` / `vitest run`) before finishing a task. **Do NOT run** full production/real builds (`pnpm verify`, `pnpm build`, `pnpm build:web`, `pnpm build:client`, `pnpm build:server`, `pnpm build:all`, `vite build`, `pnpm --filter @zoonexus/client build`), Playwright browser tests, dev servers, or `pnpm dev:profile` on your own — **except when explicitly instructed by the user or when the task is optimization**.
- **Leave Heavy/Live Runtime Testing to the User**: Do not launch browser automation, custom Playwright harnesses, dev servers, or profiler captures on your own to check live in-game behavior (console errors, visual/shader output, runtime reproduction); ask the user or let them test it in their running client instead (except when explicitly instructed or during an optimization task).
- **Rendering Performance**: Follow [`.agents/PERFORMANCE.md`](.agents/PERFORMANCE.md) (and [Recipe 8](.agents/RECIPES.md#recipe-8-profiling-harvest-valley) only during optimization tasks or when asked). Preserve the flat AABB frustum culler (`indexArenaMeshes`), foreground-before-terrain `alphaIndex` order, permanent static material freezing, 2-shadow-map budget (`HV_Moon` + fused `actorMoon`, shadowless local lights), CPU-smoothed 1-tap FoW, full un-decimated arena GLB geometry/terrain maps (`blender_map_gen.py` + `optimize_arena_glb.py`), unit triangle budgets (champions `15k–20k`, minions `~4k–5k`), `GraphicsSettings` contracts (`VITE_GRAPHICS_*`), zero-churn thin-instanced/pooled VFX & combat UI (`VfxMeshPool`, `VfxShaderMaterialPool`, `VfxParticlePool`, `VfxRibbonTrail`, `ItemAuraBatchRenderer`, load-time prewarm-before-freeze ordering, `mesh.visibility` fades), and memoized/quantized React HUD isolation. Keep profiling scripts outside `packages/client`.
- **Strict Package Boundaries**: `@zoonexus/shared` (zero-dependency pure TS math/ECS/protocol) -> `@zoonexus/content` (static data registries) -> `@zoonexus/server` / `@zoonexus/client` / `@zoonexus/website`. Keep `.test.ts` files strictly in `packages/*/tests/`, never inside `src/`.
- **2D Planar Combat**: Compute hitboxes, ranges, collision, and vision line-of-sight in $(x, z)$ ground space; $y$ is strictly visual elevation.
- **Single Source of Truth**: Author unit dimensions, ranges, and vision radii in `PURE_ENTITY_DEFINITIONS` (`packages/shared/src/entities/registry.ts`) using canonical MOBA units converted via `mobaToMeters` / `metersToMoba` (never `* 50` or `/ 50`). Reference `ITEM_ID` (`packages/shared/src/items/item_ids.ts`), `getChampionArchetype`, `spellDef`, and canonical timer/XP helpers (`ALTAR_UNLOCK_TIME_SECONDS`, `RELIC_INITIAL_SPAWN_SECONDS`, `JUNGLE_INITIAL_SPAWN_SECONDS`, `getXPToNextLevel`) instead of hardcoding numbers or IDs.
- **Modularity & Parameter Hygiene**: Keep modules focused (<500 lines), replace >5 positional parameters with typed options objects, prefer lookup maps over long `if/else` chains, reuse shared helpers (`resolveEntitySubType`, `combat_helpers.ts`, `ui/shared/*`), and keep UI components/CSS split into feature partials.
- **Zero-Leak Fog of War**: Never expose unseen enemy positions, live fogged objective HP, or contested altar progress in server snapshots or client memory (`VisionManager`, `snapshot_filter.ts`).
- **Canonical State Mutations**: Route damage/healing/shields through `applyDamage` / `applyHealing` / `grantItemShield`, and recompute champion stats exclusively via `computeFullChampionStats` / `applyComputedChampionStats`.
- **Lockstep Versioning**: Never hand-edit individual `package.json` or `neutralino.config.json` version fields; always use `pnpm version:bump <patch|minor|major|x.y.z>` and keep `pnpm version:check` passing.
