# Zoonexus

**A fast-paced, storybook 3v3 MOBA — playable right in your browser or as a standalone desktop app.**

Step into **Harvest Valley**, a vibrant fantasy-farm battleground where humanoid animal champions clash from the **Moonlit Farmstead** to the **Enchanted Dusk Orchard**. Outplay rivals across two lanes, ambush from rustling crop fields, fight for jungle objectives, and break the enemy Nexus.

---

## Why Play Zoonexus?

- **Snappy 2.5D MOBA Combat**: Responsive movement, crisp dashes, skillshots, and crowd control built for instant feedback and fair, server-authoritative matches.
- **Tactical Fog of War & Stealth**: Slip into tall wheat and corn patches to vanish from enemy sight, use orchard walls to break line of sight, and strike when rivals step too far.
- **High-Stakes Map Objectives**:
  - **Harvest Wells**: Contest the West and East Altars (`3:00`) for global team gold and aura buffs.
  - **Watering Hole**: Secure the central creek health relic (`1:55`) to swing early skirmishes.
  - **Jungle & Epic Boss**: Clear Scarecrow Bandits, Burrow Badgers, and Briar-Crows, or defeat **Bramblehorn** to empower your minion waves.
- **161-Item Shop & Summoner Spells**: Craft builds with interactive recipe trees, active items, undo support, and 8 classic Summoner Spells (`Flash`, `Ignite`, `Smite`, `Heal`, `Barrier`, `Exhaust`, `Ghost`, `Cleanse`).
- **Full Tactical HUD**: Live minimap with drag-pan and move orders, `[Tab]` scoreboard, unit inspector, floating combat text, in-game chat, and a `[Ctrl+F]` ping/FPS overlay.
- **Play Anywhere**: Runs natively in modern web browsers or as a standalone desktop build for Windows, Linux, and macOS.

---

## How to Use

1. **Download the Client**: Grab the latest client build for your OS (Windows, Linux, or macOS) from **Releases**.
2. **Download the Server**: Grab the latest `zoonexus-server` binary for your OS from **Releases** *(skip this if you are joining someone else's hosted server)*.
3. **Run & Play**: Launch the server binary (listens on port `3000` by default; run with `--help` for flags like `--port` or `--practice`), then open the client, connect to `ws://localhost:3000` (or the host's `ws://<ip>:<port>`), and join a room!

---

## Controls

| Input                 | Action                                                        |
| --------------------- | ------------------------------------------------------------- |
| `Right-Click`         | Move or attack target (also works on minimap)                 |
| `Left-Click`          | Inspect unit/structure, pan minimap, or confirm targeted item |
| `Q` / `W` / `E` / `R` | Cast champion abilities (`Shift` in tooltip shows scaling)    |
| `D` / `F`             | Cast Summoner Spells                                          |
| `1` – `6`             | Use active items                                              |
| `A` / `S` / `B`       | Attack-move / Stop / Recall                                   |
| `P`                   | Open Item Shop (or click the shopkeeper in base)              |
| `Tab`                 | Hold to view Scoreboard & item builds                         |
| `Y` / `Space`         | Toggle camera lock / Center camera on champion                |
| `Enter`               | Open / send in-game chat                                      |
| `Ctrl+F`              | Toggle FPS, ping, and network overlay                         |

---

## Developers & Contributors

Looking to build from source, generate the Harvest Valley arena and 3D assets, or extend champions, items, and spells? Everything technical lives in [`AGENTS.md`](AGENTS.md) and the [`.agents/`](.agents/) documentation folder (including [`.agents/SETUP.md`](.agents/SETUP.md), [`.agents/ARCHITECTURE.md`](.agents/ARCHITECTURE.md), [`.agents/RULES.md`](.agents/RULES.md), and [`.agents/RECIPES.md`](.agents/RECIPES.md)).

---

## License

Zoonexus is licensed under the **[PolyForm Noncommercial License 1.0.0](LICENSE)** (<https://polyformproject.org/licenses/noncommercial/1.0.0>).

This license covers **both the software and all project assets** in this repository—including 3D models, audio, textures, icons, animations, and visual/design assets. You are free to play, study, modify, and share Zoonexus for any noncommercial purpose; commercial use is not permitted under this license.
