"""Parse music.md into structured audio clip specifications and path mappings."""

from __future__ import annotations

from dataclasses import asdict, dataclass
import json
import math
from pathlib import Path
import re
from typing import Literal

ClipKind = Literal["sfx", "tts"]
AudioChannel = Literal["ui", "sfx", "announcer"]

MIN_SFX_DURATION_SECONDS = 0.5
MAX_SFX_DURATION_SECONDS = 30.0
SFX_CREDITS_PER_SECOND = 40.0
TTS_CREDITS_PER_CHAR = 1.0

# Curated representative clip per subcategory for `--sample` mode.
SAMPLE_CLIP_BY_SUBCATEGORY: dict[str, str] = {
    "ui": "sfx_ui_champ_lock",
    "core": "sfx_shop_buy",
    "structures": "sfx_turret_fire",
    "map": "sfx_well_captured",
    "minions": "sfx_minion_siege_fire",
    "monsters/camps": "sfx_mob_scarecrow_atk",
    "monsters/boss": "sfx_boss_bramblehorn_aggro",
    "summoner": "sfx_sum_flash",
    "items": "sfx_item_potion",
    "announcer": "ann_welcome",
    "champions/kikicha/vo": "vo_kikicha_pick",
    "champions/kikicha/sfx": "sfx_kikicha_q_cast",
    "champions/lily/vo": "vo_lily_pick",
    "champions/lily/sfx": "sfx_lily_q_cast",
    "champions/ignatius/vo": "vo_ignatius_pick",
    "champions/ignatius/sfx": "sfx_ignatius_q_burst",
}

_CLIP_ID_RE = re.compile(r"`([a-z0-9_]+)`")
_DURATION_RE = re.compile(r"~?(\d+(?:\.\d+)?)s\b")
_LOOP_RE = re.compile(r"\b(loopable|seamless\s+(?:subtle\s+)?loop)\b", re.IGNORECASE)
_CHAMPION_H2_RE = re.compile(r"^##\s+Champion:\s*([A-Za-z0-9_-]+)", re.IGNORECASE)


@dataclass(frozen=True)
class AudioClipSpec:
    clip_id: str
    subcategory: str
    output_rel_path: str
    channel: AudioChannel
    kind: ClipKind
    prompt: str
    speaker: str | None = None
    target_duration_seconds: float | None = None
    request_duration_seconds: float | None = None
    loop: bool = False
    optional: bool = False
    source_section: str = ""

    def estimated_credits(self, *, conservative: bool = False) -> int:
        if self.kind == "tts":
            return max(1, math.ceil(len(self.prompt) * TTS_CREDITS_PER_CHAR))
        dur = self.request_duration_seconds or MIN_SFX_DURATION_SECONDS
        billed_seconds = math.ceil(dur) if conservative else dur
        return max(1, math.ceil(billed_seconds * SFX_CREDITS_PER_SECOND))

    def to_manifest_entry(self) -> dict[str, object]:
        return {
            "path": f"/audio/{self.output_rel_path}",
            "channel": self.channel,
            "kind": self.kind,
            "subcategory": self.subcategory,
            "speaker": self.speaker,
            "loop": self.loop,
            "optional": self.optional,
        }


def _strip_md_quotes(text: str) -> str:
    cleaned = text.strip()
    if cleaned.startswith("*") and cleaned.endswith("*") and len(cleaned) >= 2:
        cleaned = cleaned[1:-1].strip()
    if (
        (cleaned.startswith('"') and cleaned.endswith('"'))
        or (cleaned.startswith("“") and cleaned.endswith("”"))
    ) and len(cleaned) >= 2:
        cleaned = cleaned[1:-1].strip()
    return cleaned


def _extract_duration_seconds(prompt: str, fallback: float = 0.75) -> tuple[float, float]:
    matches = _DURATION_RE.findall(prompt)
    target = float(matches[-1]) if matches else fallback
    clamped = min(MAX_SFX_DURATION_SECONDS, max(MIN_SFX_DURATION_SECONDS, round(target, 3)))
    return target, clamped


def _resolve_subcategory_and_channel(
    h2: str, h3: str, clip_id: str, champion_id: str | None
) -> tuple[str, AudioChannel] | None:
    h2_lower = h2.lower()
    h3_lower = h3.lower()

    if h2_lower.startswith("music"):
        return None
    if h2_lower.startswith("ui,"):
        return ("ui", "ui")
    if h2_lower.startswith("announcer"):
        return ("announcer", "announcer")
    if h2_lower.startswith("summoner"):
        return ("summoner", "sfx")
    if h2_lower.startswith("items"):
        if "part b" in h3_lower:
            return None
        return ("items", "sfx")
    if champion_id:
        if clip_id.startswith("vo_"):
            return (f"champions/{champion_id}/vo", "sfx")
        return (f"champions/{champion_id}/sfx", "sfx")
    if h2_lower.startswith("game sounds"):
        if "shop, hud" in h3_lower:
            return ("core", "sfx")
        if "structures" in h3_lower:
            return ("structures", "sfx")
        if "map events" in h3_lower:
            return ("map", "sfx")
        if "minion" in h3_lower:
            return ("minions", "sfx")
        if "jungle monster" in h3_lower:
            if clip_id.startswith("sfx_boss_"):
                return ("monsters/boss", "sfx")
            return ("monsters/camps", "sfx")

    raise ValueError(f"Unmapped music.md section for clip '{clip_id}': h2={h2!r}, h3={h3!r}")


def load_tts_scripts(path: Path) -> dict[str, str]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError(f"Expected JSON object in {path}")
    return {str(k): str(v) for k, v in raw.items() if not str(k).startswith("_")}


def parse_music_md(
    music_md_path: Path,
    tts_scripts_path: Path | None = None,
) -> list[AudioClipSpec]:
    """Parse all non-music clips from music.md in document order."""
    tts_overrides = load_tts_scripts(tts_scripts_path) if tts_scripts_path and tts_scripts_path.exists() else {}

    clips: list[AudioClipSpec] = []
    seen_ids: set[str] = set()
    current_h2 = ""
    current_h3 = ""
    current_champion: str | None = None

    for raw_line in music_md_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if line.startswith("## "):
            current_h2 = line[3:].strip()
            current_h3 = ""
            champ_match = _CHAMPION_H2_RE.match(line)
            current_champion = champ_match.group(1).lower() if champ_match else None
            continue
        if line.startswith("### "):
            current_h3 = line[4:].strip()
            continue
        if not line.startswith("|"):
            continue

        cells = [cell.strip() for cell in line.strip("|").split("|")]
        if len(cells) < 3:
            continue
        if all(set(c) <= {"-", ":", " "} for c in cells):
            continue

        # Items Part A has a leading `#` column before Clip ID.
        if cells[0].isdigit() and len(cells) >= 5:
            clip_cell = cells[1]
            data_cells = cells[2:]
        else:
            clip_cell = cells[0]
            data_cells = cells[1:]

        clip_match = _CLIP_ID_RE.search(clip_cell)
        if not clip_match:
            continue
        clip_id = clip_match.group(1)

        # Skip Part B reused mappings or non-clip IDs.
        if not clip_id.startswith(("mus_", "sfx_", "ann_", "vo_")):
            continue

        resolved = _resolve_subcategory_and_channel(current_h2, current_h3, clip_id, current_champion)
        if resolved is None:
            continue
        subcategory, channel = resolved

        if clip_id in seen_ids:
            raise ValueError(f"Duplicate clip ID detected in music.md: {clip_id}")
        seen_ids.add(clip_id)

        output_rel_path = f"{subcategory}/{clip_id}.mp3"
        optional = "(optional" in " ".join(data_cells).lower() or "subtle optional" in " ".join(data_cells).lower()
        section_label = f"{current_h2} / {current_h3}" if current_h3 else current_h2

        # Determine TTS vs SFX:
        # - All `ann_*` lines are TTS (`announcer`).
        # - Champion `vo_*_ctrl3` (Dance hum/rhythm with instruments) is SFX (`loop=True`).
        # - Champion `vo_*_pick`, `vo_*_ctrl1`, `vo_*_ctrl2`, `vo_*_ctrl4` (laugh) are TTS using that champion's voice.
        is_tts = clip_id.startswith("ann_") or (clip_id.startswith("vo_") and not clip_id.endswith("_ctrl3"))

        if is_tts:
            speaker = "announcer" if clip_id.startswith("ann_") else current_champion
            if not speaker:
                raise ValueError(f"Could not determine speaker for TTS clip {clip_id}")
            raw_spoken = _strip_md_quotes(data_cells[1]) if len(data_cells) >= 2 else ""
            prompt = tts_overrides.get(clip_id, raw_spoken)
            if not prompt or prompt in {"-", "Laugh"}:
                raise ValueError(f"Missing TTS text override for {clip_id} in {tts_scripts_path}")
            clips.append(
                AudioClipSpec(
                    clip_id=clip_id,
                    subcategory=subcategory,
                    output_rel_path=output_rel_path,
                    channel=channel,
                    kind="tts",
                    prompt=prompt,
                    speaker=speaker,
                    optional=optional,
                    source_section=section_label,
                )
            )
            continue

        # SFX clip: last column is always the SFX prompt.
        sfx_prompt = data_cells[-1].strip()
        target_dur, req_dur = _extract_duration_seconds(sfx_prompt)
        is_loop = bool(_LOOP_RE.search(sfx_prompt))
        clips.append(
            AudioClipSpec(
                clip_id=clip_id,
                subcategory=subcategory,
                output_rel_path=output_rel_path,
                channel=channel,
                kind="sfx",
                prompt=sfx_prompt,
                speaker=None,
                target_duration_seconds=target_dur,
                request_duration_seconds=req_dur,
                loop=is_loop,
                optional=optional,
                source_section=section_label,
            )
        )

    # Validate that no stale override keys exist in tts_scripts.json.
    unknown_overrides = sorted(set(tts_overrides) - seen_ids)
    if unknown_overrides:
        raise ValueError(f"Unknown clip IDs in tts_scripts.json: {', '.join(unknown_overrides)}")

    return clips


def select_sample_clips(clips: list[AudioClipSpec]) -> list[AudioClipSpec]:
    """Pick 1 representative clip per subcategory while preserving subcategory order."""
    by_id = {clip.clip_id: clip for clip in clips}
    subcategories: list[str] = []
    first_by_subcat: dict[str, AudioClipSpec] = {}
    for clip in clips:
        if clip.subcategory not in first_by_subcat:
            subcategories.append(clip.subcategory)
            first_by_subcat[clip.subcategory] = clip

    selected: list[AudioClipSpec] = []
    for subcat in subcategories:
        preferred_id = SAMPLE_CLIP_BY_SUBCATEGORY.get(subcat)
        if preferred_id and preferred_id in by_id:
            selected.append(by_id[preferred_id])
        else:
            selected.append(first_by_subcat[subcat])
    return selected


def estimate_credits(clips: list[AudioClipSpec]) -> dict[str, int]:
    sfx_exact = sum(c.estimated_credits(conservative=False) for c in clips if c.kind == "sfx")
    sfx_ceil = sum(c.estimated_credits(conservative=True) for c in clips if c.kind == "sfx")
    tts_exact = sum(c.estimated_credits(conservative=False) for c in clips if c.kind == "tts")
    return {
        "sfx_count": sum(1 for c in clips if c.kind == "sfx"),
        "tts_count": sum(1 for c in clips if c.kind == "tts"),
        "sfx_credits_exact": sfx_exact,
        "sfx_credits_ceil": sfx_ceil,
        "tts_credits": tts_exact,
        "total_exact": sfx_exact + tts_exact,
        "total_ceil": sfx_ceil + tts_exact,
    }


def export_catalog_dict(clips: list[AudioClipSpec]) -> dict[str, object]:
    """Build a JSON-serializable catalog for client integration or tooling."""
    return {
        "clipCount": len(clips),
        "clips": {clip.clip_id: clip.to_manifest_entry() for clip in clips},
        "details": [asdict(clip) for clip in clips],
    }
