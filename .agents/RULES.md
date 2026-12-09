# Agent Development Rules & Conventions (AX)

This repository is built for **Agent-Driven Development**. Any autonomous agent working on this codebase MUST strictly adhere to the following architectural, typing, testing, and style rules.

---

## 1. Strict TypeScript Standards

- **NEVER use `any`**: `any` completely defeats the purpose of TypeScript. If a type is dynamic or generic, use strict generics or discriminating unions.
- **Avoid `unknown` where possible**: Never use `as unknown as T` or premature assertions. Rely on type guards, discriminating unions, or schema contracts.
- **Prefer Type Guards over Type Casts**: Write clean type predicates (`function isChampion(entity: GameEntity): entity is ChampionEntity`) instead of forcing types with `as`.
- **No Defensive / Redundant Checks**: Do NOT write unnecessary runtime type checks (e.g., `typeof x === 'object'`) or multi-property fallback checks (`x.id || x.name`) when the TypeScript interfaces or contracts already guarantee the structure. Trust the contract.
- **Async/Await**: Do not use `.then()` / `.catch()` promise chaining. Use clean `async`/`await` functions.

---

## 2. Directory Structure & Testing Discipline

- **Strict `src/` vs `tests/` Separation**:
  - `src/` contains **100% pure production code**. Never put `.test.ts` files inside `src/`.
  - All tests MUST be placed in the dedicated `packages/[package-name]/tests/` directory (e.g., `packages/shared/tests/math/vector2d.test.ts`).
  - This guarantees that TypeScript builds and declarations in `dist/` are never polluted by test code.
- **Cross-Platform Scripts**:
  - NEVER write OS-specific shell commands in `package.json` (no `pwsh`, `cmd`, `bash` built-ins).
  - Use `tsx` or Node.js scripts for utility tasks (e.g., `tsx scripts/clean.ts`).
- **Lockstep Versioning**:
  - NEVER hand-edit individual `package.json` or `neutralino.config.json` `"version"` fields.
  - Always bump versions across all 7 manifests via `pnpm version:bump <patch|minor|major|x.y.z>` and keep `pnpm version:check` passing (enforced in `.github/workflows/pipeline.yml`, where root `package.json` drives versioned GitHub Releases on `main`).
- **Minimal Code First**: Keep code concise, direct, and unbloated.
- **Shallow Nesting (Early Returns)**: Keep nesting depth shallow (max 2 levels). Return early on guard conditions.
- **Modularity & Parameter Hygiene**: Keep files under ~500 lines and functions focused. Any function with >5 parameters MUST accept a typed options object (grouped by domain when large) rather than long positional argument lists. Prefer typed lookup maps/tables over long `if/else` or `switch` dispatch chains.
- **No Duplicated Logic**: Reuse existing shared helpers (`resolveEntitySubType`, `scaleByLevel`, `combat_helpers.ts`, `ui/shared/formatters.ts`, `ui/shared/dom_hooks.ts`, `ui/shared/VitalsBar.tsx`, etc.) rather than copy-pasting subtype resolution, command dispatch, attack windups, cooldown formatting, or image error handlers.

### Art asset layout

- Keep each model’s reference images, sculpt spec, TypeScript factory, and any required bake inputs in its asset folder under `tools/asset_generation/props/`, `characters/`, `accessories/`, or `projectiles/`. Place shared helpers in `{characters,props}/shared/`, Blender Python scripts in `tools/asset_generation/blender/`, and name projectile modules in `snake_case` (`projectile_<name>.ts`). Never leave loose `.ts` or `.py` files at `tools/asset_generation/` or `characters/` roots. Use paths relative to the asset folder for its inputs. Keep temporary review renders in the working run.
- Keep ground material PNGs in `tools/map_generation/textures/harvest_valley/<material_id>/` as Blender authoring inputs. Use `pnpm compress:asset-images` for opaque model reference PNGs.
- Keep generated Harvest Valley prop GLBs in `tools/map_generation/harvest_valley/` for the Blender bake.
- Keep generated arenas, props, projectiles, and accessory and character drafts out of Git. Commit rigged and animated champion GLBs under `packages/client/public/models/champions/`.

---

## 3. Architecture & Domain Rules

- **2D Planar Combat & Vision**:
  - Combat, spell collisions, and Fog-of-War line-of-sight MUST be computed in 2D $(x, z)$ space.
  - Height ($y$) is strictly visual and navigational. Never factor $y$ into spell hitboxes, auto-attack ranges, damage calculations, or vision rays.
- **Shared Simulation Math**:
  - Any logic required for movement stepping (`stepTowards`), blink/dash destination clamping (`resolveTeleportDestination`), vision queries (`canObserverSeePoint`, `computeVisibilityMaskGrid`), item shop math (`computePurchasePlan`), stat calculation (`computeFullChampionStats`), or 2.5D elevation (`computeElevation`, `checkIsOnRamp`) MUST live in `@zoonexus/shared`.
  - Both server authority and client prediction/rendering consume these exact shared functions to guarantee zero drift.
- **Zero-Leak Fog of War Authority**:
  - All outbound `SnapshotPacket` entities, `meleeHits`, `spellEvents`, `revealZones`, and `damage_popup` packets MUST be filtered per team through `VisionManager` and `snapshot_filter.ts`.
  - Server combat/spell/AI controllers (`PlayerCombatController`, `MinionCombatController`, `TurretCombatController`, `SpellController`) MUST verify visibility before acquiring or keeping targets.
  - Client-side trackers (e.g. `MinimapCampTracker`) must infer cleared state only from direct allied vision, never hidden server fields.
- **Canonical Damage, Healing & Stat Pipelines**:
  - Always apply damage via `applyDamage` and healing via `applyHealing` (`@zoonexus/shared/src/combat/combat_system.ts`) so shields (`shield`, `itemShield`, `overhealShield`), `spellShield`, stasis, Grievous Wounds, Heal & Shield Power, Spirit Visage, and Death's Dance bleed execute uniformly.
  - Never mutate `entity.stats` ad-hoc on champions; recompute via `computeFullChampionStats` / `applyComputedChampionStats` (`@zoonexus/shared/src/items/stat_calculator.ts`).
- **Simulation Time (`simDt` / `gameTimeSeconds`)**:
  - Authoritative timers (cooldowns, buffs, debuffs, stasis, spell shields, attack-reveal windows, practice dummy reset, elixir duration) MUST decrement via `simDt` or compare against `gameTimeSeconds` rather than `Date.now()` so `GAME_SPEED_MULTIPLIER` scales all gameplay uniformly.
- **Miniplex ECS Paradigm**:
  - Components are pure data objects.
  - Systems are pure step functions iterating over queries.
  - Do not attach methods directly to ECS components.
- **Decoupled Map Data**:
  - The engine only consumes `MapDefinition` via `IMapProvider`. Never hardcode map geometry into systems.
- **React vs Babylon.js**:
  - Never put Babylon objects inside React state.
  - Babylon runs its own render loop in the canvas and pushes diffed HUD state via `HudSyncEmitter`.
  - React manages the HUD/UI and listens to engine events via lightweight stores or event callbacks.
  - Split complex views/modals into focused hooks (`ui/hooks/`), feature subcomponents (`ui/{hud,shop,settings,scoreboard}/`), and shared widgets (`ui/shared/`), memoize expensive catalog/recipe derivations (`useMemo`), and keep stylesheets modular (`styles/tooltips.css`, `styles/hud_*.css`).
  - Never scrape the DOM (`document.querySelector`).

- **Canvas Recreation for Native MSAA**: WebGL 2 canvas `antialias` cannot change on an existing context; route runtime graphics updates through `GraphicsSettings` (`packages/client/src/game/graphics_settings.ts`), recreating `<canvas>` via `engineRevision` only when toggling native MSAA (`requiresEngineRecreate`) while keeping `gameClient` live.
- **Rendering Performance Invariants**: Follow [`.agents/PERFORMANCE.md`](PERFORMANCE.md) — never replace the flat AABB culler with deep Octrees, never drop `alphaIndex` draw ordering or static material freezing after `prewarmSceneShaders`, never apply lossy `DECIMATE` or texture downscales in `blender_map_gen.py`, and keep `Decor_KeyLantern_*` excluded from spatial chunks (`omitPrefix` self-shadow guard).
- **Zero Runtime VFX/UI Allocation & Prewarm-Before-Freeze**:
  - **NEVER allocate meshes, `StandardMaterial`s, `ShaderMaterial`s, `DynamicTexture`s, or `ParticleSystem`s per spell cast, projectile shot, pickup, slash, or damage/gold popup.** Route meshes through `VfxAssetCache.meshPool` / `VfxRibbonTrail.acquire`, shaders through `VfxAssetCache.shaderPool`, particles through persistent `VfxParticlePool`, and decals/ribbons/combat UI through `getFrozenMaskMaterial` / `getFrozenSolidMaterial` or pre-seeded slot pools (`FloatingTextRenderer`, `MoveReticleSystem`, `RecallRenderer`, `SlashEffectSystem`).
  - **NEVER freeze materials before `prewarmSceneShaders()`** (or unfreeze/mutate `.alpha` / `.emissiveColor` at runtime — fade via `mesh.visibility`). Always keep `alwaysSelectAsActiveMesh = true` and `doNotSyncBoundingInfo = false` on pooled/moving VFX. Avoid `ctx.shadowBlur` in per-frame `DynamicTexture` draws and avoid allocating throwaway `Vector3`s inside hot `emit*`/`spawn*`/`update*` loops.

---

## 4. Verification Protocol & Agent Recipes

- Refer to `.agents/RECIPES.md` for exact blueprints when creating champions, spells, or test fixtures.
- **Lightweight Default Verification Only**: On normal tasks, verify changes **only** with TypeScript typecheck builds (`npx tsc -b` / `pnpm typecheck`) and the app's Vitest test suites (`pnpm test` / `vitest run`).
- **No Unrequested Real Builds, Playwright, or Profiler Runs**:
  - **Do NOT run** production/real builds (`pnpm verify`, `pnpm build`, `pnpm build:web`, `pnpm build:client`, `pnpm build:server`, `pnpm build:all`, `vite build`, `pnpm --filter @zoonexus/client build`), Playwright browser scripts/harnesses, dev servers, or `pnpm dev:profile` profiler runs on your own.
  - **Exceptions**: Only run production builds, Playwright tests, or `pnpm dev:profile` when **explicitly instructed by the user** or when **the task itself is optimization**.
- **Leave Live/Visual Testing to the User**: When checking live in-game behavior (console logs, visual/shader output, gameplay feel, runtime reproduction) would require spinning up servers, Playwright, or profilers, ask the user or let them test it directly in their running game instead of burning credits/time on complex harnesses.

---

## 5. Game Architecture & Entity Single Source of Truth

- **Single Source of Truth for Entity Definitions**: Every entity in the game (champions, minions, monsters, objectives, structures, altars) MUST have its baseline gameplay stats, collision/gameplay hitbox radius, visual mesh dimensions (radius, height), and UI anchors (healthbar offsets) declared in a single, pure data definition object authored in canonical game design units (MOBA units).
- **Never scatter numbers across modules**: Never author stats in module A, hitbox in module B, 3D mesh dimensions in module C, and healthbar vertical offsets in module D. Everything characterizing an entity's presence must reside in its definition or be derived from it.
- **Zero Hardcoded Scaling Magic Numbers**: Never hardcode physical world measurements (`19.25`, `0.75`, `2.5`, etc.), manual `* 50` / `/ 50` unit conversions, raw item ID strings in game logic, or duplicated objective/XP/champion-stat literals in game loops, client renderers, UI, or tests. Always derive values from `mobaToMeters` / `metersToMoba`, `ITEM_ID`, `getChampionArchetype`, `spellDef`, `getXPToNextLevel`, and canonical objective constants (`ALTAR_UNLOCK_TIME_SECONDS`, `RELIC_INITIAL_SPAWN_SECONDS`, `JUNGLE_INITIAL_SPAWN_SECONDS`). Changing a global scaling factor or content value MUST propagate automatically without cascading breakage.
- **Decoupled Systems Over Monolithic Rooms**: Keep room and network coordinators thin. Extract combat controllers (player combat, minion combat, turret targeting) into modular, independent systems rather than accumulating monolithic update loops with duplicated windup, attack, and pathing logic.
