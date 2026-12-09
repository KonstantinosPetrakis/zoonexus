# Zoonexus System Architecture (AX Guide)

This document provides agents with complete clarity on how Zoonexus systems connect, where code lives, and how to implement new game elements without regressions.

---

## 1. Monorepo Package Roles & Layout

```text
zoonexus/
├── docs/                    # Design & audio reference docs (Harvest Valley concept, music/SFX cues)
│
├── tools/
│   ├── asset_generation/    # Prop and character folders with references, specs, factories, and bake inputs
│   └── map_generation/      # Headless Blender map generator (blender_map_gen.py) & VIA labels (harvest_valley_labels.json)
│       ├── harvest_valley/  # Generated prop GLBs for the Blender bake
│       └── textures/        # Ground material maps and authoring guide
│
├── scripts/                 # Cross-platform TypeScript automation & maintenance tools
│   ├── build.ts             # Web bundle, Neutralino desktop apps, & Node SEA server packaging
│   ├── dev_client.ts        # Client dev server & Neutralino app runner
│   ├── clean.ts             # Cross-platform cleanup of stray build artifacts
│   ├── move_assets.ts       # Asset migration utility
│   ├── snap_map_labels.ts   # Map polyline seam-snapping & alignment tool
│   ├── shared/              # Shared build helpers (neutralino.ts, node_sea.ts, postject.d.ts)
│   └── tsconfig.json        # Dedicated TypeScript project configuration for tooling scripts
│
├── packages/
│   ├── shared/
│   │   ├── src/             # Zero-dependency pure TS: Math, Map schemas, Protocol, ECS types
│   │   │   ├── altars/      # Altar state definitions, capture rules & combat buffs
│   │   │   ├── archetypes/  # Baseline champion archetypes & Riot non-linear stat scaling
│   │   │   ├── combat/      # Damage/healing/shields, aggro system, objective dependencies, hitboxes, death timers
│   │   │   ├── config/      # Tick rates, interpolation flags, MOBA_UNIT_SCALE (0.018)
│   │   │   ├── ecs/         # Miniplex entity schema & GameWorld factory
│   │   │   ├── economy/     # XP curves (Level 1-18), gold payout formulas, bounty calculations
│   │   │   ├── entities/    # Single source of truth definitions (incl. vision/trueSight radii) & metric conversions
│   │   │   ├── events/      # GameEventBus & gameplay event payload definitions
│   │   │   ├── items/       # Item catalog/mechanics types, shop discount/UNIQUE math, canonical stat calculator
│   │   │   ├── jungle/      # Camp definitions, spawn positions, patience metrics, monster types
│   │   │   ├── map/         # MapDefinition contract, cached elevation calculations, Harvest Valley (incl. bush polygons)
│   │   │   ├── math/        # Vector2D, Collision2D math (circle-circle, circle-polygon, segment-polygon)
│   │   │   ├── minions/     # Handcrafted lane polylines (Top/Bot), centerline utils, wave composition
│   │   │   ├── movement/    # 2D movement stepping (stepTowards), obstacle sliding, creep block, teleport clamping
│   │   │   ├── pathfinding/ # NavGrid, AStarPathfinder, PathFollower
│   │   │   ├── protocol/    # Network packet types (Input, Snapshot, MatchEnded, RoomState, Shop, DamagePopup, Ping/Pong)
│   │   │   ├── relics/      # Center Health Relic state machine & level-scaled HP/Mana restore
│   │   │   ├── spells/      # Champion spell math & Summoner spell formulas (Flash, Ignite, Smite, Heal, etc.)
│   │   │   └── vision/      # VisionMapIndex spatial grids, wall/bush LoS occlusion, FoW grid mask computation
│   │   └── tests/           # Exhaustive unit test suites for all shared math & systems
│   │
│   ├── content/
│   │   ├── data/            # harvest_valley_items.json (161 Harvest Valley items)
│   │   ├── src/             # Data registries: Champions, Spells, Items
│   │   │   ├── champions/   # Kikicha definition, ChampionDefinition registry & per-hero getChampionArchetype
│   │   │   ├── items/       # Item catalog loader, mechanics_registry, and 5 domain mechanics modules
│   │   │   └── spells/      # Spell archetypes, SUMMONER_SPELL_REGISTRY, cast_helpers (instant self-cast rules)
│   │   └── tests/           # Content tests, item catalog & spell helper validation
│   │
│   ├── server/              # Authoritative match room (30Hz), controllers & systems
│   │   ├── src/
│   │   │   ├── altars/      # AltarManager (state transitions, capture lockout, buffs)
│   │   │   ├── combat/      # PlayerCombatController, TurretCombatController (incl. Nexus Obelisk), practice_dummy
│   │   │   ├── economy/     # EconomyManager (passive gold, kill bounties, assist split, structure gold)
│   │   │   ├── items/       # ShopManager, ItemPassiveEngine (+ passives/ domain modules), ItemActiveEngine
│   │   │   ├── jungle/      # JungleCampManager (patience meter, reset & out-of-combat regen, Vilemaw)
│   │   │   ├── minions/     # WaveSpawner (75s spawn, 30s waves), MinionCombatController (AI & leashing)
│   │   │   ├── orchestrator/# RoomOrchestrator, RoomSlot, IPC protocol, & match worker spawner/runtime
│   │   │   ├── relics/      # RelicManager (Center Health Relic 1:55 spawn, 90s respawn, injury-priority pickup)
│   │   │   ├── room/        # MatchRoom (30Hz tick loop), LobbyCoordinator, & snapshot_builder
│   │   │   ├── spells/      # SpellController (champion casting, walk-to-cast, CC, dashes), summoner_spell_executor
│   │   │   ├── vision/      # VisionManager (team LoS, bush stealth, 4.5s attack reveals) & zero-leak snapshot_filter
│   │   │   ├── cli.ts       # Server CLI parser (--port, --practice, --level-18, etc.) & .env override helpers
│   │   │   ├── config.ts    # Typed server configuration parser
│   │   │   ├── env.ts       # Server .env loader (cwd + SEA executable directory fallback)
│   │   │   ├── main.ts      # HTTP, WebSocket, CLI, & SEA --match-worker entry point
│   │   │   └── sea_runtime.ts # Runtime detection helper for Node.js SEA execution
│   │   └── tests/           # Authoritative simulation tests (waves, jungle, items, FoW, relics, practice, spells)
│   │
│   ├── client/              # Vite + Babylon.js + React HUD + Neutralino Desktop
│   │   ├── public/          # Static assets: /models/harvest_valley.glb, /item_icons/*.png, /champion_icons/*, /spell_icons/*
│   │   ├── src/
│   │   │   ├── debug/       # In-game debugging tools & interactive polyline map editor
│   │   │   ├── desktop/     # Neutralino desktop bridge (fullscreen, OS cursor confinement / mouse grabbing)
│   │   │   ├── game/        # Babylon.js engine coordinator, ClientInputController, entity_sync_manager,
│   │   │   │                # minimap_frame_builder, FogOfWarRenderer, MinimapRenderer, vfx/burst_vfx_spawner,
│   │   │   │                # HudSyncEmitter, PredictionReconciler, ClientPerformanceMonitor
│   │   │   ├── network/     # GameClient WebSocket client, reconnect logic, shop/ping/damage listeners
│   │   │   ├── styles/      # Stylesheet entry (index.css) & scoped CSS modules (base, hud_theme, hud, shop, scoreboard, game_over)
│   │   │   ├── ui/          # React HUD (ShopModal, ShopRecipeTree, ChampionScoreboardModal, ChampionStatsCard,
│   │   │   │                # UnitInspectPanel, Minimap, PerfStatsOverlay, InGameChat, SummonerSpellPickerModal)
│   │   │   ├── App.tsx      # Top-level client state machine (Connect -> Lobby -> ChampSelect -> Game)
│   │   │   ├── config.ts    # Client settings & camera sensitivity
│   │   │   └── main.tsx     # React DOM & desktop initialization root
│   │   └── tests/           # Client logic unit tests (minimap, prediction, performance monitor, scoreboard, shop tree)
│   │
│   └── website/             # Promotional 3-screen React + Vite SPA (GitHub Pages via .github/workflows/deploy-website.yml)
│       ├── public/          # Static marketing assets: /videos/*.webm, /images/*, /hud/*, /champion_{icons,portraits,backgrounds}/*, /spell_icons/*
│       ├── src/
│       │   ├── components/  # LoadingOverlay, TopNav, SectionNav, OverviewSection, LoreSection, HeroesSection, OsIcons
│       │   ├── data/        # assets.ts (BASE_URL resolver), lore.ts, downloads.ts (GitHub Releases), heroes.ts (@zoonexus/content adapter)
│       │   ├── hooks/       # useAssetPreloader.ts (lazy 16:9 vs 9:16 .webm stream progress)
│       │   └── styles/      # tokens.css, layout.css, sections.css
│       └── tests/           # Website unit tests (download URL builder, hero/asset integrity, preloader helpers)
│
└── dist/                    # Production build outputs
    ├── zoonexus-web.zip     # Packaged Vite web client bundle (HTML, CSS, JS, assets)
    ├── zoonexus-*.zip       # Windows/macOS desktop release archives (binary + resources.neu)
    ├── zoonexus-*.tar.gz    # Linux desktop release archives (binary + resources.neu)
    └── zoonexus-server-*    # Standalone Node SEA server executables (Windows .exe, Linux, macOS)
```

---

Asset factories and sculpt specs live under `tools/asset_generation/{props,characters,accessories,projectiles}/` and are exported via `pnpm modelgen` / `pnpm championgen`. The [texture guide](../tools/map_generation/textures/harvest_valley/harvest_valley_textures.md) covers ground materials stored alongside the Blender generator. `pnpm mapgen` uses Blender 5.2.2 LTS to bake the props and terrain materials into the arena GLB and produce gameplay map data from the region labels.

## 2. 2.5D Coordinate System & Combat Math

Zoonexus uses a 2.5D coordinate space:
- **World Ground Coordinates**: $(x, z)$ represents the 2D ground plane.
- **Height Dimension**: $y$ represents visual height / elevation.
  - Floor 1: $y = 0$
  - Floor 2: $y = 3$
  - Ramps: Linear interpolation $y = \text{lerp}(0, 3, t)$ along the ramp direction via `@zoonexus/shared/src/map/elevation.ts`.
- **Rule of Combat**:
  - Distance between two entities $A$ and $B$: $\sqrt{(A.x - B.x)^2 + (A.z - B.z)^2}$
  - Projectile & spell hits: Evaluated strictly in $(x, z)$ space. Elevation does NOT alter hitbox overlap!

---

## 3. Entity Single Source of Truth & MOBA Scaling

- **MOBA Design Units to 3D World Meters**:
  - `MOBA_UNIT_SCALE = 0.018` (`1 MOBA unit = 0.018 meters`).
  - Move speeds, attack ranges, and hitbox dimensions are declared in canonical MOBA units inside `packages/shared/src/entities/registry.ts` (`PURE_ENTITY_DEFINITIONS`).
  - Physical world measurements (hitbox radius, attack range, projectile speed) are converted via `mobaToMeters()`.
- **Zero Magic Numbers**: Never hardcode physical radii or ranges directly in combat checks. Always derive via `getEntityMetricsForEntity()` or `getEntityHitboxRadius()`.

---

## 4. Key Subsystems & Authoritative Controllers

### A. Minion Waves & AI (`MinionCombatController`)
- **Waves**: Spawn at 1:15 ($75\text{s}$) and every $30\text{s}$ thereafter. Wave composition: 3 Melee, 3 Ranged (Caster), plus 1 Siege (Cannon) minion every 3rd wave.
- **Polylines & Navigation**: Symmetrical handcrafted paths for Top and Bot lanes (`packages/shared/src/minions/lane_paths.ts`).
- **Targeting Priority**: 9-tier League aggro hierarchy (`packages/shared/src/combat/aggro_system.ts`):
  1. Enemy champion attacking allied champion (Call for Help)
  2. Enemy minion/turret attacking allied champion
  3. Enemy minion attacking allied minion
  4. Enemy turret attacking allied minion
  5. Enemy champion attacking allied minion
  6. Closest enemy minion
  7. Active enemy structures (outer turret, inhibitor turret, inhibitor, nexus turret, nexus)
  8. Closest enemy champion (idle)
- **Structure Stickiness & Objectives**: Once locked on a structure, minions maintain lock until destroyed. Stationary map objectives are **never discarded by lane leash checks**, and minions targeting active objectives never leash away.
- **Lane Isolation**: Minions in Top lane never target Bot lane objectives, and vice versa.

### B. Jungle Camps & Neutral Monsters (`JungleCampManager`)
- **Camps**: Big/Small Golem, Giant/Lesser Wolf, Big/Lesser Wraith, and epic boss Vilemaw.
- **Provoked Aggro**: Monsters remain neutral until provoked by damage.
- **Patience System**: Soft reset on leashing; hard reset when patience expires, rapidly returning to spawn while invulnerable with $25\% \text{max HP/s}$ regen.
- **Out-of-Combat Regen**: Monsters out of combat regenerate at $15\% \text{max HP/s}$.
- **Vilemaw Mechanics**: Stationary epic boss with $800$ range; never pursues or leaves its pit.

### C. Economy, Progression & Passive Regeneration (`EconomyManager`)
- **Passive Gold**: $1.6\text{g/s}$ accrued starting at match start.
- **Bounties**: Minion, monster, and champion kills award gold and XP with proximity assist pools and underdog level modifiers.
- **Level Scaling**: Levels 1–18 powered by Riot's official quadratic growth curve (`(level - 1) * (0.7025 + 0.0175 * (level - 1))`).
- **Level 18 Testing Mode**: Optional `START_AT_LEVEL_18=true` (or `START_LEVEL=18` / CLI `--level-18`) spawns all champions at Level 18 with 18 skill points, full stat growth, and max passive milestone.
- **Practice Mode**: Optional `PRACTICE_MODE=true` (or CLI `--practice`) grants `100,000` starting gold and spawns an immortal opposing-team training dummy in each spawn (immune to objective damage, averaging the opposing team's max HP/Armor/MR, and resetting to 100% HP after >5s out of combat).
- **Passive Regeneration**: Living champions continuously regenerate HP and Mana each tick based on their level stats:
  $$\Delta \text{HP} = \frac{\text{healthRegenPer5s}}{5} \times \text{simDt}, \quad \Delta \text{MP} = \frac{\text{manaRegenPer5s}}{5} \times \text{simDt}$$

### D. Objectives & Match Conclusion Flow
- **Sequential Unlocking**:
  $$\text{Outer Turret} \longrightarrow \text{Inhibitor Turret} \longrightarrow \text{Inhibitor} \longrightarrow \text{Nexus Turret} \longrightarrow \text{Nexus}$$
  Inhibitor death unlocks the Nexus Turret. Nexus death concludes the match.
- **Nexus Obelisk (`fountain_turret`)**: Each spawn houses an untargetable (`untargetable: true`), invulnerable Nexus Obelisk (`blue_fountain_turret`, `red_fountain_turret`) with $1550$ MOBA vision/true-sight/attack range firing rapid $1000$ true-damage beams (`fountain_laser`, `bypassProtections: true`) at enemy intruders.
- **End-Game Sequence**:
  1. Nexus destroyed $\to$ `MatchEndedPacket` sent to clients.
  2. Server freezes game simulation (`POST_GAME` phase).
  3. Client camera locks onto destroyed Nexus (`focusTarget`).
  4. Expanding 3D energy shockwave and dome particle FX (`NexusExplosionEffect`).
  5. Victory/Defeat screen (`GameOverOverlay`).
  6. After 12 seconds, clients return cleanly to `ConnectView`.

### E. Altars & Center Health Relic
- **Altars (`AltarManager` & `AltarRenderer`)**:
  - West and East altars unlock at 3:00 ($180\text{s}$) with a 90s post-capture lockout (`stepAltar` in `@zoonexus/shared/src/altars/altar_state_machine.ts`).
  - `AltarRenderer` draws a ground capture progress ring, rotating team-colored crystal, and overhead countdown banner; `snapshot_filter.ts` masks contested `CAPTURING` progress when fogged.
- **Center Health Relic (`RelicManager` & `RelicRenderer`)**:
  - Spawns at 1:55 ($115\text{s}$) in center jungle (`relic_center`) and respawns every $90\text{s}$ (`stepRelic`).
  - $2.5\text{m}$ pickup radius; prioritizes the most injured champion in range (tie-breaking by proximity), restoring $90 + 18 \times \text{level}$ HP and $50 + 10 \times \text{level}$ Mana.
  - Relic state and respawn countdown remain visible on both the 3D shrine and the minimap.

### F. Modular Champion Spells, Targeting & Crowd Control (`SpellController`)
- **Authoritative Spell Execution**:
  - **Single-Target Projectiles** (e.g. Q: *Shadowfang*): Enforces unit validation; rejects empty ground and structures (`canHitStructures`).
  - **Delayed Ground AoE** (e.g. W: *Abyssal Snared*): Computes clamped range, elevation, delay countdown, and circular blast damage.
  - **Active Self-Buffs** (e.g. E: *Curseclaw*): Augments attack range and empowers basic attacks with % max HP on-hit magic damage.
  - **Targeted Dashes** (e.g. R: *Nightfall Surge*): High-speed unstoppable transit ($32.4\text{ m/s}$) and epicenter impact with decaying slow CC. Dashes stream `EntityDashSnapshot { targetPos, speed }` over snapshots, and the client runs continuous 60–144fps+ straight-line prediction (`localDash`) to eliminate stutter and frame-by-frame snapshot lag.
  - **Passives & Milestones** (e.g. P: *Captivating Shadow*): Auto-attack-only triggers with milestone progression at Levels 1, 7, and 13.
- **Walk-to-Cast Pathfinding**: When cast out of range, the champion automatically pathfinds until within cast range, canceling smoothly upon any new movement, attack, or stop command.
- **Crowd Control & Pacification**:
  - Charmed units are pacified (suppressing player inputs, minion AI, and monster combat) and compelled to walk towards the charmer.
  - Rendered with overhead floating, pulsing 3D purple heart (`💜`) VFX.
- **Speed Multiplier Scaling**: All buff, debuff, and CC durations decrement via `remainingDuration -= simDt`, strictly respecting game speedup.
- **Structure Immunity**: Spells, on-hit % HP, and CC ignore structures by default unless `canHitStructures: true`.

### G. Summoner Spells System (`SpellController` & `SUMMONER_SPELL_REGISTRY`)
- **Slots**: Assigned to slots `D` and `F`, selectable in Champion Select via `SummonerSpellPickerModal` and broadcast over `ClientMessage.select_summoner_spells`.
- **Registry & Math Formulas** (`@zoonexus/shared/src/spells/summoner_math.ts`):
  1. **Flash** ($300\text{s}$ CD): Ground-targeted instant blink up to 400 MOBA units ($7.2\text{m}$) toward cursor. Blocked while rooted or immobilized.
  2. **Ignite** ($210\text{s}$ CD): Unit-targeted enemy champion ($600$ range = $10.8\text{m}$). Deals true damage over 5 seconds (5 ticks, 1 tick/sec, $50 + 20 \times \text{level}$), reveals target, and applies Grievous Wounds ($50\%$ heal reduction).
  3. **Smite** ($40\text{s}$ CD): Unit-targeted enemy minion or neutral monster ($750$ range = $13.5\text{m}$, uncastable on champions). Deals instant true damage ($390 + 20 \times (\text{lvl}-1)$ for Lv 1–5; $470 + 40 \times (\text{lvl}-5)$ for Lv 5–18).
  4. **Heal** ($240\text{s}$ CD): Restores flat health ($75 + 15 \times \text{level}$) to self and nearest allied champion within $850$ range ($15.3\text{m}$), reduced by $50\%$ if Grievous Wounds or 35s heal debuff present, granting $+30\%$ MS for $1\text{s}$.
  5. **Barrier** ($210\text{s}$ CD): Self-cast instant shield for $2\text{s}$ ($95 + 20 \times \text{level}$). First-priority damage absorption buffer sitting on top of health.
  6. **Exhaust** ($210\text{s}$ CD): Unit-targeted enemy champion ($650$ range = $11.7\text{m}$) for $2.5\text{s}$. Applies $30\%$ slow, $-30\%$ attack speed reduction, and cuts all outgoing damage dealt by $50\%$.
  7. **Ghost** ($210\text{s}$ CD): Self-cast buff for $10\text{s}$. Grants $+27\%$ MS and ghosting (ignores unit/creep collision).
  8. **Cleanse** ($210\text{s}$ CD): Self-cast instant cleanse. Usable while CC'd; instantly removes all CC disables (stuns, roots, silences, slows, charms) and summoner debuffs (Ignite, Exhaust), and grants $+65\%$ Tenacity for $3\text{s}$.
- **Procedural 3D Visual Effects** (`SpellVfxRenderer`):
  - Flash: Golden-yellow burst rings at origin and destination (`resolveTeleportDestination` prevents landing in walls or exterior void).
  - Ignite: Deep orange flickering flame billboard over target's head.
  - Smite: High-voltage yellow lightning bolt and ground impact shockwave.
  - Heal: Expanding soothing emerald mist ring.
  - Barrier: Translucent cream spherical shield enclosing champion mesh.
  - Exhaust: Cream cylindrical cage jail with ground ring enclosing debuffed target.
  - Ghost: Cyan ground aura with 1-second fading footstep trail.
  - Cleanse: Light cyan cleansing burst shockwave.
- **Instant Self-Cast Helpers** (`@zoonexus/content/src/spells/cast_helpers.ts`): `isInstantSelfCastSpell` / `isSlotInstantSelfCast` ensure self-buffs (`E`, `Heal`, `Barrier`, `Ghost`, `Cleanse`) execute immediately without interrupting active movement/pathing.

### H. Fog of War, Brush Stealth & Zero-Leak Vision (`VisionManager` & `FogOfWarRenderer`)
- **Spatial Vision Index** (`@zoonexus/shared/src/vision/vision_field.ts`): `buildVisionMapIndex` builds spatial polygon grids over `MapDefinition.staticObstacles` (walls) and `MapDefinition.landmarks` (`type === 'bush'` polygons exported from Blender/JSON).
- **Team Sight & True Sight**: `VisionManager` computes each team's observer union from living allied champions, minions, turrets ($1350$ vision / $1100$ true sight), and Nexus Obelisks ($1550$ vision & true sight). Walls block sight rays; standing inside a bush hides units from outside observers unless an enemy shares that exact bush or has true sight in range.
- **Attack Reveal Bubbles**: Attacking an enemy unit from fog or brush reveals the attacker (and all allies sharing that bush) to the opposing team for $4.5\text{s}$ (`ATTACK_REVEAL_DURATION_SECONDS`) with a $400$ MOBA-unit reveal bubble (`ATTACK_REVEAL_RADIUS_MOBA`) streamed in `SnapshotPacket.revealZones`.
- **Zero-Leak Snapshot Filtering** (`packages/server/src/vision/snapshot_filter.ts`):
  - `buildTeamSnapshotPacket` tailors every `SnapshotPacket` per team: omits unseen enemy champions/minions/monsters/projectiles, hides live HP/shield/targeting on fogged objectives (`isFogged: true`), strips contested altar capture progress when fogged, and filters `meleeHits`, `spellEvents`, and `damage_popup` packets.
  - Combat & AI controllers (`PlayerCombatController`, `MinionCombatController`, `TurretCombatController`, `SpellController`) enforce `canTeamSeeTarget` before acquiring or maintaining target locks.
- **Client Shader & Bush Feedback**:
  - `FogOfWarRenderer` evaluates `computeVisibilityMaskGrid` ($1.5\text{m}$ cells) matching server math and injects `FogOfWarMaterialPlugin` (`MaterialPluginBase`) into map/structure materials for smooth world-space Fog of War shading.
  - Friendly champions inside unrevealed brush receive translucent stealth visuals and a `🌿 HIDDEN` / `👁️ REVEALED` HUD badge.

### I. Items, Shop & Canonical Stat Pipeline (`ShopManager`, `ItemPassiveEngine`, `ItemActiveEngine`)
- **Catalog & Mechanics Split**:
  - `packages/content/data/harvest_valley_items.json`: 161 Harvest Valley items with stats, gold prices, build trees (`childItemIds` / `parentItemIds`), tags, and `/item_icons/<id>.png` icons.
  - `packages/content/src/items/mechanics_registry.ts`: `ITEM_MECHANICS_BY_ID` binds gameplay mechanics across 5 domain files (`boots_and_components.ts`, `consumables_and_jungle.ts`, `tear_and_mage.ts`, `marksman_and_fighter.ts`, `tank_and_support.ts`).
- **Shop Transactions** (`ShopManager` & `@zoonexus/shared/src/items/shop_math.ts`):
  - Supports `shop_buy`, `shop_sell`, `shop_undo` (20-entry undo stack), `shop_swap_slots` (`1–6`), and automatic fountain refilling (Refillable / Corrupting Potion).
  - `computePurchasePlan` enforces recursive component discounts, `identicalShoppingWiseItems` equivalence, `requiredLevel`, `maxStackCount`, and `limitGroup` rules (`boots`, `jungle_or_gold_income`, `tear`, `healing_potion`, `elixir`, `stopwatch_owned`).
  - Players may browse anytime (`ShopModal` + `ShopRecipeTree`) but can only transact while on their allied fountain (`isOnFountain`) or dead.
- **Canonical Stat Calculator** (`@zoonexus/shared/src/items/stat_calculator.ts`):
  - `computeFullChampionStats` / `applyComputedChampionStats` is the single source of truth combining archetype level stats, owned items, UNIQUE stat deduplication (`computeEffectiveUniqueStats`, incl. Athene's Dissonance disabling Harmony), Tear/RoA/Seeker's/Jaurim's/Dead Man's/Guinsoo's stacks, active Elixirs, Gargoyle Stoneplate, altar team buffs, and active buffs/CC slows.
- **Passive & Active Engines** (`packages/server/src/items/`):
  - `ItemPassiveEngine` drives tick/combat/spell/kill/level-up hooks (Spellblade, Energized, Immolate, Tiamat/Hydra Cleave, Lifeline shields, Tear/RoA/Support quests, Tooth & Nail + Chilling/Challenging Smite, Banshee's spell shield, Liandry's/Corrupting burn, Death's Dance bleed, Overheal, Thornmail/Cold Steel/Frozen Heart/Adaptive Helm, etc.).
  - `ItemActiveEngine` executes consumables, Elixirs, Stasis (Stopwatch -> Broken Stopwatch / Wooglet's), Seraph's shield, QSS/Scimitar/Mikael's cleanses, Gunblade/GLP/Protobelt, Locket, Redemption, Gargoyle Metallicize, Righteous Glory, Twin Shadows/Frost Queen's, and more, emitting procedural 3D VFX (`item_active_vfx`, `item_chain_lightning`, `item_projectile_volley`).

### J. Tactical Minimap, Unit Inspector, Scoreboard & Telemetry
- **3-Layer Canvas2D Minimap** (`Minimap.tsx` + `MinimapRenderer`):
  - Layer 1: Cached offscreen static terrain (platforms by floor, ramps, walls, bush polygons, fountains).
  - Layer 2: Smoothed Fog of War overlay synchronized with `FogOfWarRenderer` via `MinimapFogMaskData`.
  - Layer 3: Dynamic entities (team portraits, minions, objectives, altars, health relics), zero-leak `MinimapCampTracker` (marks camps cleared only when allied vision directly observes the empty pit), planned A* path, click ripples, and camera frustum trapezoid. Supports left-drag camera pan/peek and right-click minimap move orders.
- **Unit Inspector (`UnitInspectPanel`)**: Left-clicking any visible unit/objective opens a top-left panel displaying live HP/shield/mana, status effect pills, full stats tabs, and item inventory.
- **Champion Scoreboard (`ChampionScoreboardModal`)**: Hold `Tab` (or click `[TAB] Champions`) to view both teams' levels, summoner spells, elixirs, and item builds (enemy inventory snapshots update only while visible).
- **HUD Diffing & Popups**: `HudSyncEmitter` pushes diffed state from Babylon loop to React without leaking engine objects; `FloatingTextRenderer` renders color-coded physical/magic/true damage, crit, gold, XP, and mana restore popups.
- **Performance Telemetry (`PerfStatsOverlay` + `ClientPerformanceMonitor`)**: Toggle via `Ctrl+F` to inspect FPS, frame time/max, WebSocket RTT ping/jitter (`ping`/`pong`), snapshot Hz/jitter/dropped ticks, and `serverTickMs`.
- **Auto-Hiding In-Game Chat (`InGameChat`)**: `Enter` opens/sends chat and auto-hides after 5s of inactivity.

---

## 5. Client Prediction vs. Server Authority

To eliminate input lag while preventing desyncs:
- **Local Player**: Right-click invokes `stepTowards()` locally on the client (prediction) so movement feels instant. `PredictionReconciler` tracks position history, suppresses stale echoed `targetMove` packets, and performs RTT-aware drift blending or hard snaps only when real divergence occurs.
- **Remote Entities (Enemies, Allies, Minions, Projectiles)**: Rendered via snapshot interpolation.
- **Shared Stepping**: Both client and server execute the exact same movement and collision functions from `@zoonexus/shared/src/movement/movement2d.ts`.
- **Right-Click Context Menu**: Explicitly suppressed on the canvas (`e.preventDefault()`) for seamless MOBA right-click movement and attacking.

---

## 6. Development Mode & Verification Commands

- `pnpm dev`: Starts the Vite client dev server.
- `pnpm dev:website`: Starts the `@zoonexus/website` promotional site Vite dev server.
- `pnpm dev:client --app` (or `pnpm dev:app`): Starts the Neutralinojs desktop application in development mode with live Vite HMR.
- `pnpm test`: Runs Vitest across all workspace test suites.
- `pnpm build`: Typechecks all packages (`tsc -b`) and packages the production web client bundle into `dist/zoonexus-web.zip`.
- `pnpm build:web`: Builds the raw Vite web client bundle into `dist/web/`.
- `pnpm build:website`: Builds the `@zoonexus/website` static bundle into `packages/website/dist/`.
- `pnpm run build --app [win|linux|mac|all]` (or `pnpm build:app:[win|linux|mac]`): Packages desktop release archives (`.zip` for Windows/macOS, `.tar.gz` for Linux) + `zoonexus-web.zip` flat in `dist/`, cleaning up raw unpacked client files.
- `pnpm build:client`: Packages `zoonexus-web.zip` and desktop release archives for Windows, Linux, and macOS flat inside `dist/`.
- `pnpm build:server[:win|linux|mac]`: Bundles `@zoonexus/server` and packages standalone Node SEA server executables (`dist/zoonexus-server-*`, all OSes when target is omitted).
- `pnpm build:all`: Compiles `build:client` (web & desktop release archives) and `build:server` (Node SEA server executables) for Windows, Linux, and macOS flat inside `dist/`.
- `pnpm typecheck`: Typechecks both monorepo package references (`tsc -b`) and repository tooling scripts (`tsc -p scripts/tsconfig.json`).
- `pnpm typecheck:tools` (or `pnpm typecheck:scripts`): Typechecks repository tools and automation scripts in `scripts/` using Node.js typings.
- `pnpm mapgen`: Runs headless Blender (`tools/map_generation/blender_map_gen.py -- --export`) to regenerate `harvest_valley.glb` and `harvest_valley.json`.
- `pnpm snap:labels`: Runs `tsx scripts/snap_map_labels.ts` to snap map polyline labels cleanly.
- `pnpm verify`: One-shot verification running typechecks, tests, and production build.
- `pnpm clean`: Cross-platform cleanup of stray build artifacts (`tsx scripts/clean.ts`).
