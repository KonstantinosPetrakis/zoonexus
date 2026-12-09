# Harvest Valley ground texture guide

This folder holds the texture inputs for the Blender bake. When terrain materials are integrated, the client will load their embedded maps from the arena GLB.

The palette and motifs follow the Harvest Valley theme and the props under `tools/asset_generation/props/`.

## Generate and review a material

1. Generate one seamless 1024 × 1024 albedo PNG per material with an image model. Use the prompts below and save the accepted image as `albedo.png` in `tools/map_generation/textures/harvest_valley/<material_id>/`. Check a 3 × 3 repeat and offset the tile by half its size on both axes to expose seams before deriving maps.
2. Use the [Materialize CLI procedure](#generating-maps-with-materialize-cli) or the [desktop workflow](#manual-materialize-workflow-and-map-preview) to derive `height.png`, `normal.png`, `roughness.png`, and `ao.png`. Store those four PNGs next to the master albedo. The standalone crop-circle mask stays at the root of this folder.
3. Check a seamless repeat and preview the material in Blender under grazing light at the intended world scale. Load the albedo as sRGB and the other maps as Non-Color. Verify the normal direction, roughness, and depth cues before using the set in a bake.

## Map placement

Give each elevation a distinct ground treatment. **Level 1** uses earth and irregular cobbles, **Level 2** uses worn farmyard flagstone, and **Level 3** uses cleaner dressed stone with a larger, more orderly pattern. Blue and Red can share the stone patterns and derived maps for each tier. Tint Blue toward slate and Red toward warm mauve-brown to support the Moonlit Farmstead and Dusk Orchard palettes.

| Area | Ground treatment | Current map anchor |
| --- | --- | --- |
| Top and bottom lanes, Level 1 | More exposed dirt on top and more worn cobble on bottom. Bake gravel and compact soil through both surfaces and feather the inner shoulders into orchard loam. | `Ground_top_lane_ground`, `Ground_bottom_lane_ground`, `Decor_LaneSurface_*` |
| Jungle paths and islands, Level 1 | Orchard loam on paths. Blend toward crop soil at the path shoulders and under wheat, corn, and orchard shrub meshes. | `Ground_jungle_ground`, nine `bush` polygons |
| Regular monster clearings, Level 1 | Straw-packed yard, churned burrow clay, and orchard litter. Reuse each clearing material on both halves. | Blue and Red `golem`, `wolf`, and `wraith` camp pairs |
| Center creek and bridge approaches, Level 1 | Riverbed silt below the intended water surface. Wet flagstone at bridge landings and around the Watering Hole. | `relic_center`, `obj_watering_hole`, `bridge_wooden_footbridge` |
| Harvest Wells, Level 1 | Wet flagstone aprons blend back into jungle loam. The well assets and irrigation channels provide the local color accents. | `altar_west`, `altar_east`, `obj_harvest_well`, `sluice_stone_channel` |
| Bramblehorn pit, Level 1 | Trampled wheat and loam across the boss floor, with a single crop-circle glyph over the center. | `boss_vilemaw`, `Vilemaw_Pit_Floor`, `obj_crop_circle_pit` rim asset |
| Base courtyards, Level 2 | Worn flagstone under the Nexus, inhibitors, and courtyards. Use the same tile on connecting ramps. | `blue_base_l2`, `red_base_l2`, `ramp_*_2_1`, `ramp_*_3_2` |
| Spawn terraces, Level 3 | Dressed stone around the fountain, obelisk, and shop. Keep the seams broad enough to read at gameplay distance and quiet enough for the landmarks to stand out. | `blue_spawn_l3`, `red_spawn_l3`, `fountain_*`, `*_shop` |
| Cliffs and masonry | Use layered rock on the existing cliff faces and staggered stone courses on perimeter walls and ramp masonry. Project at the intended scale along the wall face. | `Mat_CliffRock`, `Mat_BorderWall`, `Mat_RampMasonry` |

The [map data](../../../../packages/shared/src/map/data/harvest_valley.json) has three mirrored regular camp pairs. Scarecrow Bandits occupy `*_wolf_camp`, Burrow Badgers occupy `*_golem_camp`, and Orchard Briar-Crows occupy `*_wraith_camp`. The [Blender generator](../../blender_map_gen.py) assigns surfaces and feathers aprons around landmarks. The [terrain bake](../../terrain_texture_bake.py) mixes neighboring materials into full-resolution albedo, normal, and packed ORM maps before export. The lane dirt and jungle loam bakes cover 12 m east to west at the same texel density as their 6 m source tiles. Gravel shoulder and damp loam are authoring inputs to the composites.

## Shared albedo prompt

Paste this block followed by one surface prompt. Each size below is the suggested in-game footprint of **one repeat**. Start with a 1024 × 1024 PNG master and adjust the UV repeat in Blender to hit the world scale.

```text
Generate one square, edge-to-edge, seamless game ground albedo texture. View a flat surface straight down in orthographic projection. Left and right edges must join, and top and bottom edges must join. Render the intrinsic surface colors only, with an opaque background and even exposure. Use stylized hand-painted storybook fantasy-farm art, broad readable shapes, muted midtones, and restrained fine detail suitable for a top-down MOBA camera. Keep detail density and brightness consistent across the tile. No cast shadows, baked ambient occlusion, directional highlights, reflections, glow, vignette, perspective, visible tile boundary, text, props, characters, or border. Output one texture image with no preview sphere or material sheet.
```

## Surface prompts

### `hv_lane_dirt` | Compacted farm road | 6 m × 6 m

```text
Warm ochre-taupe packed farm-road dirt with broad scuffed clay patches, subdued sandy flecks, and sparse small rounded pebbles pressed almost flush. Most of the surface is open dirt. Break up the color with soft, irregular patches of slightly cooler compacted earth. Scatter the grains and pebbles evenly. Keep the surface calm enough for minion silhouettes and spell outlines. No tire tracks, footprints, or continuous ruts.
```

### `hv_lane_cobble` | Dirt-set cobbles | 6 m × 6 m

```text
Old farm-road cobbles sunk into warm ochre-taupe packed dirt. Irregular rounded gray-beige and muted honey-gray stones, mostly 25–50 cm across, with broad smooth tops and narrow dirt gaps. Leave irregular pockets of exposed earth matching the compacted farm road. Stagger the cobbles loosely across the whole tile. Keep the stone-to-dirt contrast gentle and the joints shallow in appearance. No curb, paving border, or straight road stripe.
```

### `hv_jungle_loam` | Orchard paths | 6 m × 6 m

```text
Tamped orchard loam in earthy umber and muted olive-brown. Add soft low moss patches, a few small pressed russet leaves, and occasional half-buried grit, evenly spread through the soil. Give the material a slightly damper, greener palette than the farm road. Broad, soft patchwork with plenty of exposed earth and barely any visible root fragments. No canopy shadows or large exposed roots.
```

### `hv_crop_soil` | Crop beds and stealth-patch understory | 6 m × 6 m

```text
Soft tilled orchard soil in warm walnut and mossy brown with shallow crop furrows spaced roughly 60–80 cm apart. Run the furrows vertically through the square with evenly repeating spacing and soft breaks in the ridge color. Add muted straw chaff and small flat green leaf scraps at low density. Keep the furrows broad and close in value to the soil. No upright wheat, corn, or vegetables and no planted bed border.
```

Align this tile's furrows with the crop beds in Blender. Blend to `hv_jungle_loam` at the entrances to stealth patches and place tall foliage within the existing bush footprints.

### `hv_camp_straw` | Scarecrow Bandits clearing | 5 m × 5 m

```text
Dry beaten brown earth in a farmyard alcove, with flat pressed patches of faded golden straw and a few scattered pale oat husks. Use short broken straw strokes in loose groups with tan soil visible through them. Keep the gold dusty and divide it among many small patches. No hay bales, tools, posts, or standing straw.
```

### `hv_camp_clay` | Burrow Badgers clearing | 5 m × 5 m

```text
Churned terracotta-brown clay pressed flat by burrowing animals, with muted russet and dark umber patches, shallow irregular clods, and sparse dull gray shale chips. Add a few short roots flush with the clay. Keep the texture matte and the clay clods rounded. No burrow opening, deep gullies, bones, or scrap metal.
```

### `hv_camp_litter` | Orchard Briar-Crows clearing | 5 m × 5 m

```text
Orchard soil with thin pressed leaf litter in muted ochre, olive, and russet, scattered over exposed brown loam. A few subdued kernels and small, flattened feather fragments sit among the leaves. Keep the debris sparse and similar in value to the soil. No whole fruit, sacks, perched birds, or pile of feathers.
```

### `hv_creek_silt` | Creek bed and damp banks | 4 m × 4 m

```text
Exposed riverbed material viewed directly overhead. Cool taupe and green-gray silt with irregular soft sandy swirls and clusters of small smooth slate, olive, and beige pebbles. Match the silt tones to damp orchard loam and keep the pebbles subdued. No water surface, ripples, foam, caustics, reflections, shoreline, or visible stream channel.
```

### `hv_wet_flagstone` | Bridge landings and objective aprons | 4 m × 4 m

```text
Smooth worn river flagstones embedded in cool green-gray damp sand, with restrained olive moss in a few joints. Rounded irregular slate and muted blue-gray stones roughly 40–70 cm across, laid close and flat with soft color variation. Subtle darkening from absorbed moisture across the stone faces. No shine, standing water, rune, radial layout, or raised stones.
```

### `hv_base_flagstone` | Level 2 courtyards and ramps | 6 m × 6 m

```text
Rustic farmstead courtyard paving made of roughly cut, broad 60–100 cm flagstones. Use staggered irregular courses of neutral warm-gray stone with gently blunted corners, tight dusty joints, and sparse muted moss along a few seams. Mild age marks and clay tint near stone edges. Keep the faces visually quiet and the joints close in value to the stone. No steps, crest, checkerboard, or inlaid border.
```

### `hv_spawn_dressed_stone` | Level 3 fountain terraces | 6 m × 6 m

```text
Cleaner dressed stone for an elevated storybook farmstead fountain terrace. Broad squared paving slabs about 1–1.5 m across, laid in orderly staggered courses with tight even joints and very subdued corner wear. Use calm medium gray-beige stone faces with soft mineral variation and very little moss. Keep the slab faces matte and clear. No polished marble veins, raised steps, center medallion, colored inlay, or glow.
```

For both stone tiers, recolor the accepted master albedo for each team. Shift Blue toward cool slate with restrained blue-green undertones. Shift Red toward warm gray-brown with a touch of plum. Keep their brightness and joint contrast comparable, especially near the ramps. Put cyan and pink light in the scene lighting and landmark emissive materials.

### `hv_boss_trampled_wheat` | Bramblehorn pit floor | 6 m × 6 m

```text
Old field soil in deep umber and muted olive-brown, with flattened straw pressed into the damp earth. Add soft, short swaths of muted antique gold and occasional embedded gray stone chips. Keep the straw swaths irregular, low contrast, and distributed across the tile with plenty of open ground. No circular composition, runes, scorch marks, glowing material, vines above the surface, or large stones.
```

### `hv_gravel_shoulder` | Packed soil and scattered gravel blend input

```text
Overhead view of worn umber and tan farm-road earth with many small rounded gray-brown pebbles half embedded in the soil. Vary pebble density in broad broken patches with quiet stretches of exposed dust. Keep the relief shallow and the crushed straw sparse. Spread the detail across the tile.
```

### `hv_damp_loam` | Orchard soil and creek bank blend input

```text
Overhead view of damp taupe and olive-brown orchard loam. Low moss and pressed russet leaves mingle with exposed soft soil and occasional dull pebbles. Use broad broken variations in moisture and a shallow microtexture. Keep the leaf marks scattered and use the same soil palette as the creek bank.
```

### `hv_cliff_strata` | Natural cliff faces | 5 m × 5 m

```text
Replace the overhead view in the shared prompt with a straight-on orthographic wall face. Paint muted slate-gray and olive-gray stone strata with broken horizontal bedding, broad rock faces, rounded cracks, and occasional thin ochre mineral veins. Keep moss subtle in a few fractures. Continue bedding across the side edges and keep the vertical repeat free of a ground line.
```

### `hv_retaining_masonry` | Perimeter and ramp masonry | 4–5 m repeat

```text
Replace the overhead view in the shared prompt with a straight-on orthographic wall face. Paint staggered courses of hand-cut farmstead masonry in warm gray, tawny slate, and subdued brown. Use moderately broad blocks with dusty joints, soft chipped edges, and patches of moss in a few seams. Continue the courses across the side edges and keep aging even across the vertical repeat.
```

### `hv_mossy_bank` | Mud and moss transition blend

```text
Overhead view of damp bank earth with patches of soft silt, small dull pebble fragments, and compressed moss. Use grayed olive, umber clay, pale stone chips, and low-contrast loam. Scatter the patches without a center or strong diagonal direction. Tile in both axes.
```

### `hv_damp_cliff` | Darker weathered cliff blend

```text
Straight-on view of broad gray-brown mineral fragments, cool damp stone, small irregular olive moss beds, and pockets of settled umber earth. Keep the stone faces readable and scatter the moss. Tile the weathering across all four edges.
```

## Bramblehorn crop-circle mask

Use this standalone prompt for `hv_boss_crop_circle_mask`. Center the result on the pit floor once, sized to fit its existing polygon. Use the white shapes as a mask for flattened straw color and restrained emerald-gold emissive accents. Keep the lines organic and broken so the motif reads as part of the field during combat.

```text
Create one square, top-down black-and-white mask for an ancient harvest glyph pressed into a wheat field. Pure white silhouette on pure black, centered with generous black padding and a clear outer margin on all sides. Design one broken circular band from three broad curved sheaves, with a few short leaf-shaped strokes turning inward along the ring and an open black center. Slight hand-cut irregularity, bold clean shapes, flat binary values, no grayscale, no lighting, no background texture, no lettering, and no repeated motif.
```

## Generating maps with Materialize CLI

Start with a tileable albedo PNG. Materialize CLI derives height, an OpenGL tangent-space normal, roughness, and ambient occlusion from the image. Keep the albedo and the four generated maps as separate PNGs in `tools/map_generation/textures/harvest_valley/<material_id>/`. [AiGameKit Materialize CLI](https://github.com/maikramer/AiGameKit/tree/df0e07289de920e7e0cdc938cc05a15a7152e80e/Materialize)

### Get the source and build

Use an existing Rust toolchain or install one with Rustup. The Harvest Valley batch used Rust `1.100.0`. Clone the tool into a working directory of your choice and pin the reviewed revision. [Rust installation](https://rust-lang.org/tools/install/)

```sh
git clone --filter=blob:none --sparse https://github.com/maikramer/AiGameKit.git materialize-build
git -C materialize-build checkout --detach df0e07289de920e7e0cdc938cc05a15a7152e80e
git -C materialize-build sparse-checkout set Materialize
```

For a native Windows build, install the Visual C++ build tools and apply the compatibility fix in `Materialize/src/vramd.rs`. Gate the Unix socket and I/O imports, `serde_json::json`, and the existing `decompose_via_vramd` with `#[cfg(unix)]`. Gate `serde_json::Value` and `parse_response` with `#[cfg(any(unix, test))]`. Add a `#[cfg(not(unix))]` version of `decompose_via_vramd` with the same signature that returns `Err(VramdError::Unavailable("Intrinsic decomposition requires Unix sockets".into()))`. This allows the regular GPU map generator to compile on Windows. [Rustup on Windows](https://rust-lang.github.io/rustup/installation/windows.html) · [Pinned socket source](https://github.com/maikramer/AiGameKit/blob/df0e07289de920e7e0cdc938cc05a15a7152e80e/Materialize/src/vramd.rs)

Run these commands from the directory containing `materialize-build`. The upstream crate omits `Cargo.lock`. Generate it once and keep it with the tool checkout for subsequent locked builds.

```sh
cargo generate-lockfile --manifest-path materialize-build/Materialize/Cargo.toml
cargo fetch --locked --manifest-path materialize-build/Materialize/Cargo.toml
cargo build --locked --offline --manifest-path materialize-build/Materialize/Cargo.toml --bin materialize-cli
```

By default, the binary is `materialize-build/Materialize/target/debug/materialize-cli`, with `.exe` on Windows. If `CARGO_TARGET_DIR` is set, the binary goes in that directory’s `debug` subdirectory.

### Optional isolated Rust setup on Windows

To keep Rust and the build output in a temporary folder, use this PowerShell setup before building. It verifies the official x64 installer and sets environment variables for the current session. [Rustup installation options](https://rust-lang.github.io/rustup/installation/)

```powershell
$textureToolchain = Join-Path ([System.IO.Path]::GetTempPath()) 'zoonexus-texture-toolchain'
New-Item -ItemType Directory -Path $textureToolchain -Force | Out-Null
$env:RUSTUP_HOME = Join-Path $textureToolchain 'rustup'
$env:CARGO_HOME = Join-Path $textureToolchain 'cargo'
$env:CARGO_TARGET_DIR = Join-Path $textureToolchain 'target'

$rustInstaller = Join-Path $textureToolchain 'rustup-init.exe'
$rustInstallerUrl = 'https://static.rust-lang.org/rustup/dist/x86_64-pc-windows-msvc/rustup-init.exe'
Invoke-WebRequest $rustInstallerUrl -OutFile $rustInstaller
Invoke-WebRequest "$rustInstallerUrl.sha256" -OutFile "$rustInstaller.sha256"
$expectedHash = ((Get-Content -LiteralPath "$rustInstaller.sha256" -Raw).Trim() -split '\s+')[0]
if ((Get-FileHash -LiteralPath $rustInstaller -Algorithm SHA256).Hash -ne $expectedHash) {
    throw 'Rust installer checksum mismatch'
}
& $rustInstaller -y --no-modify-path --profile minimal --default-host x86_64-pc-windows-msvc --default-toolchain 1.100.0
$textureCargo = Join-Path $env:CARGO_HOME 'bin/cargo.exe'
```

In the same PowerShell session, invoke `& $textureCargo` in place of `cargo` in the build commands above.

### Generate and save a map set

From the Zoonexus root, run the example below. Use `materialize-cli` from your `PATH` or substitute the binary’s full path. In PowerShell, prefix a quoted executable path with `&`. Choose a separate output directory per material since every source is named `albedo.png`.

```sh
materialize-cli "tools/map_generation/textures/harvest_valley/hv_base_flagstone/albedo.png" --output "flagstone-preview" --preset floor --seamless --normal-format opengl --roughness --only "height,normal,smoothness,ao"
```

Use a GPU backend available on the host. The Harvest Valley batch explicitly selected Vulkan with `MATERIALIZE_GPU_BACKEND=vulkan` on Windows. `--seamless` wraps sampling at tile edges. `opengl` selects +Y normals for Blender and glTF. The `smoothness` selection exports as `albedo_roughness.png` when `--roughness` is set. Start with `floor` for paving and `default` for softer surfaces. [Materialize CLI options](https://github.com/maikramer/AiGameKit/blob/df0e07289de920e7e0cdc938cc05a15a7152e80e/Materialize/README.md#commands)

The CLI prefixes output names with the input stem. For `albedo.png`, rename `albedo_normal.png`, `albedo_roughness.png`, `albedo_ao.png`, and `albedo_height.png` to `normal.png`, `roughness.png`, `ao.png`, and `height.png` in the material folder. Each map should match the albedo dimensions. Keep metallic at `0` for soil and stone.

The Harvest Valley batch used 12 generated 1024 × 1024 albedos and previewed every material in Blender. The finished sets are alongside this guide. The [Bramblehorn crop-circle mask](./hv_boss_crop_circle_mask.png) is a standalone Blender input.

### Settings used for the existing sets

Use the same tile wrapping, normal format, roughness output, and map list from the example command. A dash in the table means the preset supplies the value.

| Material | `--preset` | `--normal-strength` | `--height-contrast` | `--smoothness-base` |
| --- | --- | ---: | ---: | ---: |
| `hv_lane_dirt` | `default` | 1.20 | 1.1 | 0.13 |
| `hv_lane_cobble` | `floor` | 2.15 | — | — |
| `hv_jungle_loam` | `default` | 1.15 | 1.05 | 0.16 |
| `hv_crop_soil` | `default` | 1.10 | 1.05 | 0.12 |
| `hv_camp_straw` | `default` | 1.05 | 1.0 | 0.12 |
| `hv_camp_clay` | `default` | 1.35 | 1.2 | 0.15 |
| `hv_camp_litter` | `default` | 1.05 | 1.0 | 0.14 |
| `hv_creek_silt` | `default` | 1.25 | 1.1 | 0.30 |
| `hv_wet_flagstone` | `floor` | 2.15 | — | 0.30 |
| `hv_base_flagstone` | `floor` | — | — | — |
| `hv_spawn_dressed_stone` | `floor` | 2.1 | — | — |
| `hv_boss_trampled_wheat` | `default` | 1.10 | 1.05 | 0.15 |
| `hv_gravel_shoulder` | `default` | 1.12 | — | — |
| `hv_damp_loam` | `default` | 1.05 | — | — |
| `hv_cliff_strata` | `floor` | 1.45 | — | — |
| `hv_retaining_masonry` | `floor` | 1.60 | — | — |
| `hv_mossy_bank` | `default` | 1.10 | — | — |
| `hv_damp_cliff` | `floor` | 1.35 | — | — |

## Manual Materialize workflow and map preview

1. **Check the repeat.** View a 3 × 3 repeat of the albedo and offset it by half a tile on both axes to bring seams into view. Fix seams and obvious repeating patches before deriving the maps. Materialize can also help make a tile seamless. [Materialize documentation](https://boundingboxsoftware.com/materialize/)
2. **Derive shallow relief.** Load the albedo as Diffuse, create Height, then generate Normal from Height. Check that stone faces sit above joints and that color from damp patches, moss, straw, or petals produces only the intended relief. Keep the soil and crop-bed normal especially soft. Generate optional occlusion from the corrected normal or height and keep it subtle. [Materialize documentation](https://boundingboxsoftware.com/materialize/)
3. **Set roughness and export.** Use high roughness for dry soil, straw, and paving. Lower it slightly on creek and wet-stone surfaces. If you make a Smoothness map, invert it to get Roughness. Use metallic `0` for these surfaces. Export albedo as sRGB and normal, roughness, and occlusion as linear data. Use tangent-space normals with the glTF `+Y` convention and confirm the direction with a lit joint or furrow. If packing maps, use occlusion in R, roughness in G, and metallic in B. Keep height as an authoring map. [glTF material specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#materials)
4. **Review map integration.** When adding these tiles to the Blender bake, use planar UVs at the suggested world repeat and match the scale across ramps and landings. Blend dirt-to-stone and dry-to-wet transitions. Check the layout from the default gameplay camera with fog, objective rings, and spell telegraphs visible. Look for repeated motifs, seam lines, and flicker during camera movement. [Blender map generator](../../blender_map_gen.py) · [Gameplay camera](../../../../packages/client/src/game/camera.ts)
