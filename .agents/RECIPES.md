# Agent Recipes & Blueprints (AX Cookbooks)

Follow these exact recipes when implementing features, adding content, or extending the engine.

---

## Recipe 1: Adding a New Champion

When asked to create a new champion (e.g., `ignis`):

1. **Create the Champion Definition File**:
   Create `packages/content/src/champions/[name]/index.ts`:
   ```typescript
   import { ChampionDefinition } from '../types';
   import { PURE_ENTITY_DEFINITIONS } from '@zoonexus/shared';

   export const IGNIS: ChampionDefinition = {
     id: 'ignis',
     name: 'Ignis',
     title: 'The Flame Bringer',
     role: 'Mage',
     baseStats: {
       maxHealth: 520,
       healthRegenPer5s: 7.0,
       maxMana: 400,
       manaRegenPer5s: 8.0,
       attackDamage: 50,
       abilityPower: 0,
       armor: 20,
       magicResist: 30,
       moveSpeed: PURE_ENTITY_DEFINITIONS.champion_default.combat.baseMoveSpeed,
       attackRange: PURE_ENTITY_DEFINITIONS.champion_default.combat.baseAttackRange,
     },
     spells: {
       P: {
         id: 'ignis_passive',
         name: 'Blazing Soul',
         slot: 'P',
         castType: 'passive',
         description: 'Basic attacks apply a stacking burn dealing magic damage over time.',
         cooldownSeconds: 0,
         manaCost: 0,
         charmDurationSeconds: 0,
         bonusMagicDamage: 20,
         apRatio: 0.15,
         milestones: [
           { minLevel: 1, charmDurationSeconds: 0, mrShredPercent: 0, baseDamage: 20, apRatio: 0.15 },
         ],
       },
       Q: { /* spell config */ },
       W: { /* spell config */ },
       E: { /* spell config */ },
       R: { /* spell config */ },
     },
   };
   ```

2. **Register in the Registry**:
   Open `packages/content/src/champions/registry.ts`:
   - Import your new champion.
   - Add it to `CHAMPION_REGISTRY` and export it from `packages/content/src/index.ts`.

3. **Sync Promotional Website Assets (`@zoonexus/website`)**:
   - Copy the champion's icon (`packages/client/public/champion_icons/<id>.png`) and spell icons (`packages/client/public/spell_icons/<id>/*`) into `packages/website/public/`, and add a matching vertical portrait (`packages/website/public/champion_portraits/<id>.png`), abstract background (`packages/website/public/champion_backgrounds/<id>.png`), and lore/accent entry in `HERO_WEBSITE_PROFILES` (`packages/website/src/data/heroes.ts`).

4. **Verify Automatically**:
   Run `npx tsc -b && pnpm test`. Both `all_champions.test.ts` and `packages/website/tests/heroes.test.ts` will automatically validate your new champion and its website assets.

---

## Recipe 2: Adding a New Spell Archetype

1. Open `packages/content/src/spells/types.ts`.
2. Create your new archetype interface extending `BaseSpellDefinition`:
   ```typescript
   export interface ChanneledSpellDefinition extends BaseSpellDefinition {
     castType: 'channeled';
     channelDurationSeconds: number;
     tickRateHz: number;
     interruptibleOnMove: boolean;
   }
   ```
3. Add it to `AnySpellDefinition` union:
   ```typescript
   export type AnySpellDefinition =
     | PassiveSpellDefinition
     | ProjectileSpellDefinition
     | GroundAoESpellDefinition
     | SelfBuffSpellDefinition
     | DashSpellDefinition
     | ChanneledSpellDefinition;
   ```
4. If the spell is a self-cast buff that should not stop movement, verify `isInstantSelfCastSpell` in `packages/content/src/spells/cast_helpers.ts` (or set `interruptsMovement: false`).
5. Run `npx tsc -b && pnpm test`.

---

## Recipe 3: Adding or Extending an Item Mechanic

1. **Catalog Metadata**: Verify the item entry exists in `packages/content/data/harvest_valley_items.json` (and its icon in `packages/client/public/item_icons/<id>.png`).
2. **Declare Behavior IDs & Specs**:
   - Add new behavior IDs to `ItemPassiveBehaviorId` or `ItemActiveBehaviorId` in `packages/shared/src/items/types.ts`.
   - Register the item's `ItemMechanicsSpec` in the matching domain module under `packages/content/src/items/mechanics/` (exported via `packages/content/src/items/mechanics_registry.ts`).
3. **Stat & Combat Integration**:
   - If the item grants UNIQUE stats, dynamic stacks, or stat buffs, handle them inside `computeFullChampionStats` (`packages/shared/src/items/stat_calculator.ts`).
   - Implement passive hooks in `packages/server/src/items/passive_engine.ts` (`step`, `onAttackExecuted`, `onAutoAttackHit`, `onSpellCast`, `onSpellHit`, `onDamageReceivedPost`, `onUnitKilled`, `onLevelUp`).
   - Implement active execution in `packages/server/src/items/active_engine.ts` (`useItemSlot` / `step`).
   - Expose HUD badges/counters/passive cooldowns in `packages/server/src/room/snapshot_builder.ts` and `packages/client/src/game/hud_sync.ts`.
4. **Tests**: Add server/shared simulation tests under `packages/server/tests/items/` and `packages/shared/tests/items_shop_and_stats.test.ts`, then run `npx tsc -b && pnpm test`.

---

## Recipe 4: Adding Fog-of-War-Safe Visual Events & VFX

1. Add the new event variant to `SpellVisualEvent` in `packages/shared/src/protocol/types.ts`.
2. **MANDATORY**: Add a visibility filter branch inside `isSpellEventVisible()` in `packages/server/src/vision/snapshot_filter.ts` so TypeScript's exhaustive `switch` verifies the event never leaks across Fog of War.
3. Handle the event on the client in `SpellVfxRenderer.handleEvent()` (`packages/client/src/game/spell_vfx_renderer.ts`).
4. **Register VFX Prewarm & Pool Contract (Zero Runtime Hitches)**:
   - Acquire geometries via `assetCache.meshPool.acquire(...)` / `VfxRibbonTrail.acquire(...)` and GLSL shaders via `assetCache.shaderPool` instead of `MeshBuilder.Create*` or `new ShaderMaterial` at cast time; emit particles through `particlePool.emitMotes(...)` rather than `new ParticleSystem(...)`.
   - Acquire shared materials through `assetCache.getFrozenMaskMaterial(...)` / `getFrozenSolidMaterial(...)` and seed any new preset texture/color keys inside `seedPrewarmVfxMaterials()` (`packages/client/src/game/vfx/vfx_prewarm_materials.ts`) so shaders compile during load before `freezeSharedMaterials()` runs.
   - Animate opacity fades via `mesh.visibility` (never mutate `.alpha` or `.emissiveColor` on frozen materials), keep `alwaysSelectAsActiveMesh = true` (never `doNotSyncBoundingInfo = true`), and release every acquired mesh/shader/trail back to its pool on cleanup.

---

## Recipe 5: Writing Tests Using Test Fixtures

When writing unit tests for ECS entities or combat math:
```typescript
import { describe, it, expect } from 'vitest';
import { createTestEntity, createTestWorldWithEntities } from '../../fixtures/test_entities';

describe('My Feature Test', () => {
  it('modifies entity health', () => {
    const entity = createTestEntity({ health: { current: 100, max: 100 } });
    entity.health!.current -= 50;
    expect(entity.health!.current).toBe(50);
  });
});
```

---

## Recipe 6: Final Task Verification

Before finishing any regular task, execute **only** TypeScript typechecking and the app's Vitest suites:
```bash
npx tsc -b && pnpm test
```
Do **not** run full production builds (`pnpm verify`, `pnpm build:web`, `pnpm build:client`, `pnpm build:server`, `pnpm build:all`, `vite build`), Playwright browser tests, or `pnpm dev:profile` unless explicitly instructed by the user or the task is optimization; leave live in-game verification to the user.

---

## Recipe 7. Generating models and textures

1. Update the model spec and factory together, then review the result in the img2threejs preview. Use `pnpm compress:asset-images` when replacing opaque reference PNGs. Use `pnpm modelgen [asset-id]` for props, accessories, and projectiles. Use `pnpm championgen [asset-id]` for character drafts. Both commands discover factories and export lists from their asset folders under `tools/asset_generation/`.
2. For a ground material, check the albedo repeat, derive the four PNG maps with Materialize, and review the set in Blender. See the [texture generation guide](../tools/map_generation/textures/harvest_valley/harvest_valley_textures.md).
3. For an arena change, use Blender 5.2.2 LTS on `PATH`, run `pnpm mapgen`, and let the user inspect the loaded arena in the client. Verify local source paths and run `npx tsc -b && pnpm test`.

---

## Recipe 8. Profiling Harvest Valley *(Optimization Tasks or Explicit Request Only)*

1. Use Google Chrome and the generated Harvest Valley GLB. Run `pnpm --silent dev:profile --list-gpus --json` to discover the current machine's GPU numbers. Use the reported number in `--gpu`, or use `0` for Chrome's default adapter. Direct adapter selection is supported on Windows.
2. Run `pnpm --silent dev:profile --gpu <N> --cpu 3 --headless --uncapped --size 1920x1080 --json` for the unattended all-in-one base capture (enforcing `High` graphics + native MSAA on everything). Match the GPU, CPU throttle multiplier, render resolution, and duration when comparing results. The default 40-second capture runs:
   - **Scene 1** (20s): Locked mid-river walk through `mid_bush_1`, center creek, and `mid_bush_2`, followed by unlocked rapid camera shaking across top, mid, and bot lanes. Check `scenes.scene1.waypointsReached` to confirm route completion.
   - **Scene 2** (20s): 4v4 bot-lane minion wave clash (`56` minions) with Blue **Ignatius** and Red **Kikicha** (`scripts/profile_bot.ts`) exchanging full ability combos and auto-attacks in the same `1920×1080` frame.
3. Read `combined` and per-scene `scenes.scene1` / `scenes.scene2` frame time percentiles, `minFps`, `framesBelow60Fps` (`> 16.67 ms`), main draw CPU timings, and GPU timers. GPU timings depend on browser and adapter support. Network results use the client's RTT and snapshot telemetry, so client stalls can affect the values.
4. Keep profiler changes in `scripts/dev_profile.ts`, `scripts/profile_capture.ts`, `scripts/profile_route.ts`, `scripts/profile_bot.ts`, and `scripts/dev_hitch.ts` / `scripts/hitch_*`. Playwright injects the temporary measurement hooks and reads the existing Babylon scene and client telemetry; this code stays outside the shipped client bundle. See the [developer setup guide](SETUP.md#profile-harvest-valley) for fullscreen, `--scene 1|2|all`, and manual mode.
5. **Hunting intermittent freezes or FPS drops during manual play**: ask the user to run `pnpm dev:hitch` (unlimited play duration, rolling 60s V8 CPU chunks, WebGL slow-call hooks, LoAF, Babylon counters, and post-exit source-map resolution; supports `--url`, `--gpu`, `--min-fps`, `--uncapped`, `--no-cpu-profile`) and inspect `.tmp/hitch-reports/latest.md` (and `latest.json` / `.cpuprofile` files) once they stop recording. See [Interactive Hitch & Freeze Recorder](SETUP.md#interactive-hitch--freeze-recorder-pnpm-devhitch).
