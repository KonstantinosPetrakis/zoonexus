"""Resumable ElevenLabs audio generation CLI for Zoonexus (music.md)."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
from typing import Any
import uuid

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent

if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from catalog import (  # noqa: E402
    AudioClipSpec,
    estimate_credits,
    export_catalog_dict,
    parse_music_md,
    select_sample_clips,
)
from elevenlabs_client import ElevenLabsClient, ElevenLabsError  # noqa: E402

DEFAULT_MUSIC_MD = REPO_ROOT / "music.md"
DEFAULT_AUDIO_ROOT = REPO_ROOT / "packages" / "client" / "public" / "audio"
DEFAULT_VOICES_JSON = SCRIPT_DIR / "voices.json"
DEFAULT_TTS_SCRIPTS_JSON = SCRIPT_DIR / "tts_scripts.json"
DEFAULT_LOG_JSON = SCRIPT_DIR / "generation_log.json"
DEFAULT_CATALOG_EXPORT = SCRIPT_DIR / "audio_catalog.json"
PREVIEWS_DIR = REPO_ROOT / ".tmp" / "audio_voice_previews"


def load_dotenv(dotenv_path: Path) -> None:
    """Load KEY=VALUE pairs from .env without overriding existing environment variables."""
    if not dotenv_path.exists():
        return
    for raw_line in dotenv_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {'"', "'"}:
            value = value[1:-1]
        if key and key not in os.environ:
            os.environ[key] = value


def load_voices_config(path: Path) -> dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("speakers"), dict):
        raise ValueError(f"Invalid voices config format in {path}")
    return data


def save_voices_config(path: Path, data: dict[str, Any]) -> None:
    tmp = path.with_suffix(f".{uuid.uuid4().hex}.tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def load_generation_log(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {"entries": {}}
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("entries"), dict):
        return {"entries": {}}
    return data


def save_generation_log(path: Path, log_data: dict[str, Any]) -> None:
    tmp = path.with_suffix(f".{uuid.uuid4().hex}.tmp")
    tmp.write_text(json.dumps(log_data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def is_clip_present(target_path: Path) -> bool:
    return target_path.exists() and target_path.is_file() and target_path.stat().st_size > 0


def trim_silence_ffmpeg(input_path: Path, output_path: Path) -> bool:
    """Trim dead leading/trailing silence on non-looping clips; returns True if trimmed safely."""
    audio_filter = (
        "silenceremove=start_periods=1:start_duration=0:start_threshold=-55dB:detection=peak,"
        "areverse,"
        "silenceremove=start_periods=1:start_duration=0.02:start_threshold=-55dB:detection=peak,"
        "areverse"
    )
    proc = subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(input_path),
            "-af",
            audio_filter,
            "-c:a",
            "libmp3lame",
            "-b:a",
            "128k",
            str(output_path),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0 or not output_path.exists():
        return False
    # Guard against over-trimming ultra-quiet micro-SFX (like sfx_ui_hover).
    return output_path.stat().st_size >= 1024


def write_audio_atomically(
    audio_bytes: bytes,
    target_path: Path,
    *,
    trim_silence: bool,
    ffmpeg_available: bool,
) -> bool:
    """Atomically write MP3 bytes to target_path; returns True if ffmpeg trimming was applied."""
    if not audio_bytes:
        raise ValueError(f"Refusing to write empty audio payload for {target_path.name}")

    target_path.parent.mkdir(parents=True, exist_ok=True)
    raw_tmp = target_path.with_name(f"{target_path.stem}.{uuid.uuid4().hex}.raw.tmp.mp3")
    trimmed_tmp = target_path.with_name(f"{target_path.stem}.{uuid.uuid4().hex}.trim.tmp.mp3")
    trimmed = False

    try:
        raw_tmp.write_bytes(audio_bytes)
        final_src = raw_tmp
        if trim_silence and ffmpeg_available:
            if trim_silence_ffmpeg(raw_tmp, trimmed_tmp):
                final_src = trimmed_tmp
                trimmed = True
        os.replace(final_src, target_path)
        return trimmed
    finally:
        for candidate in (raw_tmp, trimmed_tmp):
            if candidate.exists():
                candidate.unlink(missing_ok=True)


def filter_clips(
    clips: list[AudioClipSpec],
    *,
    sample: bool = False,
    only_subcategories: list[str] | None = None,
    clip_ids: list[str] | None = None,
    sfx_only: bool = False,
    vo_only: bool = False,
    skip_optional: bool = False,
) -> list[AudioClipSpec]:
    selected = list(clips)

    if skip_optional:
        selected = [c for c in selected if not c.optional]
    if sfx_only:
        selected = [c for c in selected if c.kind == "sfx"]
    if vo_only:
        selected = [c for c in selected if c.kind == "tts"]

    if only_subcategories:
        prefixes = [p.strip().strip("/").lower() for p in only_subcategories]
        selected = [
            c
            for c in selected
            if any(c.subcategory == prefix or c.subcategory.startswith(f"{prefix}/") for prefix in prefixes)
        ]

    if clip_ids:
        wanted = set(clip_ids)
        known = {c.clip_id for c in clips}
        unknown = sorted(wanted - known)
        if unknown:
            raise ValueError(f"Unknown --clip ID(s): {', '.join(unknown)}")
        selected = [c for c in selected if c.clip_id in wanted]

    if sample:
        selected = select_sample_clips(selected)

    return selected


def cmd_list_voices(client: ElevenLabsClient) -> int:
    voices = client.list_voices()
    print(f"Found {len(voices)} voice(s) in your ElevenLabs account:\n")
    print(f"{'VOICE ID':<26} {'CATEGORY':<14} NAME")
    print("-" * 72)
    for v in voices:
        print(f"{v['voice_id']:<26} {v['category']:<14} {v['name']}")
    return 0


def cmd_design_voices(
    client: ElevenLabsClient,
    voices_path: Path,
    speakers_requested: list[str],
    output_format: str,
) -> int:
    config = load_voices_config(voices_path)
    all_speakers: dict[str, Any] = config["speakers"]

    if speakers_requested:
        unknown = [s for s in speakers_requested if s not in all_speakers]
        if unknown:
            print(f"Error: Unknown speaker(s): {', '.join(unknown)}. Valid: {', '.join(all_speakers)}", file=sys.stderr)
            return 2
        targets = speakers_requested
    else:
        targets = [name for name, spec in all_speakers.items() if not spec.get("voice_id")]
        if not targets:
            print("All speakers already have a pinned voice_id in voices.json. Pass speaker names explicitly to re-design.")
            return 0

    total_cost = 0
    for speaker in targets:
        spec = all_speakers[speaker]
        desc = str(spec["design_description"])
        sample_text = str(spec["design_sample_text"])
        print(f"Designing voice previews for '{speaker}' ({len(sample_text)} chars)...")
        previews, cost = client.design_voice(desc, sample_text, output_format=output_format)
        if cost is not None:
            total_cost += cost

        out_dir = PREVIEWS_DIR / speaker
        out_dir.mkdir(parents=True, exist_ok=True)
        index_data: dict[str, Any] = {"speaker": speaker, "previews": {}}

        for idx, preview in enumerate(previews, start=1):
            mp3_path = out_dir / f"preview_{idx}.mp3"
            mp3_path.write_bytes(preview.audio_bytes)
            index_data["previews"][str(idx)] = {
                "generated_voice_id": preview.generated_voice_id,
                "duration_secs": preview.duration_secs,
                "file": str(mp3_path),
            }
            dur_label = f"{preview.duration_secs:.1f}s" if preview.duration_secs is not None else "?"
            print(f"  [{idx}] {mp3_path} ({dur_label}, id={preview.generated_voice_id})")

        (out_dir / "previews.json").write_text(json.dumps(index_data, indent=2) + "\n", encoding="utf-8")

    print(f"\nVoice Design complete (reported credit cost: {total_cost if total_cost else 'check account'}).")
    print("Listen to the previews above, then pin your favorite for each speaker with:")
    for speaker in targets:
        print(f"  python tools/audio_generation/generate_audio.py --select-voice {speaker} <1|2|3>")
    return 0


def cmd_select_voice(
    client: ElevenLabsClient,
    voices_path: Path,
    speaker: str,
    choice: str,
) -> int:
    config = load_voices_config(voices_path)
    all_speakers: dict[str, Any] = config["speakers"]
    if speaker not in all_speakers:
        print(f"Error: Unknown speaker '{speaker}'. Valid: {', '.join(all_speakers)}", file=sys.stderr)
        return 2

    index_path = PREVIEWS_DIR / speaker / "previews.json"
    if not index_path.exists():
        print(f"Error: No previews found at {index_path}. Run --design-voices {speaker} first.", file=sys.stderr)
        return 2

    index_data = json.loads(index_path.read_text(encoding="utf-8"))
    preview = index_data.get("previews", {}).get(str(choice))
    if not preview:
        valid = ", ".join(sorted(index_data.get("previews", {}).keys()))
        print(f"Error: Preview choice '{choice}' not found for '{speaker}'. Valid choices: {valid}", file=sys.stderr)
        return 2

    spec = all_speakers[speaker]
    voice_id = client.create_voice(
        voice_name=str(spec["voice_name"]),
        voice_description=str(spec["design_description"]),
        generated_voice_id=str(preview["generated_voice_id"]),
    )
    spec["voice_id"] = voice_id
    save_voices_config(voices_path, config)
    print(f"Saved permanent ElevenLabs voice for '{speaker}': voice_id={voice_id}")
    print(f"Updated {voices_path}")
    return 0


def print_dry_run(
    clips: list[AudioClipSpec],
    audio_root: Path,
    force: bool,
    voices_config: dict[str, Any],
    client: ElevenLabsClient | None,
) -> None:
    pending = [c for c in clips if force or not is_clip_present(audio_root / c.output_rel_path)]
    existing_count = len(clips) - len(pending)

    print(f"Audio root: {audio_root}")
    print(f"Selected clips: {len(clips)} | Already present (will skip): {existing_count} | To generate: {len(pending)}\n")

    by_subcat: dict[str, tuple[int, int]] = {}
    for clip in clips:
        done = (not force) and is_clip_present(audio_root / clip.output_rel_path)
        tot, todo = by_subcat.get(clip.subcategory, (0, 0))
        by_subcat[clip.subcategory] = (tot + 1, todo + (0 if done else 1))

    print(f"{'SUBCATEGORY':<28} {'TOTAL':>6} {'TODO':>6} {'STATUS'}")
    print("-" * 60)
    for subcat, (tot, todo) in by_subcat.items():
        status = "complete" if todo == 0 else f"{todo} pending"
        print(f"{subcat:<28} {tot:>6} {todo:>6}  {status}")

    est = estimate_credits(pending)
    print("\nEstimated credits for pending clips:")
    print(f"  SFX ({est['sfx_count']} clips): ~{est['sfx_credits_exact']:,} credits (conservative ceil: ~{est['sfx_credits_ceil']:,})")
    print(f"  TTS ({est['tts_count']} clips): ~{est['tts_credits']:,} credits")
    print(f"  TOTAL: ~{est['total_exact']:,} credits (conservative ceil: ~{est['total_ceil']:,})")

    needed_speakers = sorted({c.speaker for c in pending if c.kind == "tts" and c.speaker})
    if needed_speakers:
        print("\nSpeaker voice_id status:")
        for sp in needed_speakers:
            vid = voices_config["speakers"].get(sp, {}).get("voice_id")
            print(f"  {sp:<12}: {vid if vid else 'MISSING (pin in voices.json or run --design-voices)'}")

    if client is not None:
        try:
            sub = client.get_subscription()
            print(f"\nLive ElevenLabs account ({sub.tier}): {sub.remaining:,} credits remaining ({sub.character_count:,} / {sub.character_limit:,} used)")
        except ElevenLabsError as exc:
            print(f"\nWarning: Could not fetch live ElevenLabs balance: {exc}")

    if len(pending) <= 30 and pending:
        print("\nPending clip details:")
        for clip in pending:
            meta = f"loop={clip.loop}, dur={clip.request_duration_seconds}s" if clip.kind == "sfx" else f"speaker={clip.speaker}, chars={len(clip.prompt)}"
            print(f"  - {clip.clip_id:<36} -> {clip.output_rel_path} ({meta})")


def run_generation(
    clips: list[AudioClipSpec],
    *,
    client: ElevenLabsClient,
    audio_root: Path,
    voices_config: dict[str, Any],
    log_path: Path,
    force: bool,
    sfx_model: str,
    prompt_influence: float,
    output_format: str,
    trim_silence: bool,
    delay_seconds: float,
    max_credits: int | None,
) -> int:
    pending = [c for c in clips if force or not is_clip_present(audio_root / c.output_rel_path)]
    skipped = len(clips) - len(pending)

    if not pending:
        print(f"Nothing to generate — all {len(clips)} selected clip(s) already exist under {audio_root}.")
        return 0

    # Pre-flight voice_id check before spending any credits.
    needed_speakers = sorted({c.speaker for c in pending if c.kind == "tts" and c.speaker})
    missing_speakers = [s for s in needed_speakers if not voices_config["speakers"].get(s, {}).get("voice_id")]
    if missing_speakers:
        print(
            f"Error: Missing voice_id in {DEFAULT_VOICES_JSON} for speaker(s): {', '.join(missing_speakers)}.\n"
            "Options:\n"
            "  1. Design custom voices: python tools/audio_generation/generate_audio.py --design-voices\n"
            "  2. List existing account voices: python tools/audio_generation/generate_audio.py --list-voices\n"
            "     and paste your chosen voice_id values into tools/audio_generation/voices.json\n"
            "  3. Or generate SFX only first with --sfx-only",
            file=sys.stderr,
        )
        return 2

    start_sub = None
    try:
        start_sub = client.get_subscription()
        print(f"ElevenLabs account ({start_sub.tier}): {start_sub.remaining:,} credits remaining before run.")
    except ElevenLabsError as exc:
        print(f"Warning: Could not query subscription balance before run ({exc}); continuing.")

    ffmpeg_available = shutil.which("ffmpeg") is not None
    if trim_silence and not ffmpeg_available:
        print("Warning: ffmpeg not found on PATH; skipping silence trimming.")

    est = estimate_credits(pending)
    print(
        f"Generating {len(pending)} clip(s) (skipping {skipped} existing) | "
        f"Est. ~{est['total_exact']:,}-{est['total_ceil']:,} credits\n"
    )

    log_data = load_generation_log(log_path)
    credits_spent = 0
    generated_count = 0

    for idx, clip in enumerate(pending, start=1):
        est_clip = clip.estimated_credits(conservative=False)
        if max_credits is not None and credits_spent + est_clip > max_credits:
            print(f"\nStopping cleanly: next clip '{clip.clip_id}' (~{est_clip} cr) would exceed --max-credits {max_credits} (spent {credits_spent}).")
            break

        target_path = audio_root / clip.output_rel_path
        prefix = f"[{idx}/{len(pending)}] {clip.clip_id}"

        try:
            if clip.kind == "sfx":
                assert clip.request_duration_seconds is not None
                result = client.generate_sfx(
                    clip.prompt,
                    duration_seconds=clip.request_duration_seconds,
                    loop=clip.loop,
                    model_id=sfx_model,
                    prompt_influence=prompt_influence,
                    output_format=output_format,
                )
                model_used = sfx_model
                voice_used = None
            else:
                assert clip.speaker is not None
                sp_cfg = voices_config["speakers"][clip.speaker]
                voice_used = str(sp_cfg["voice_id"])
                model_used = str(sp_cfg.get("model_id", "eleven_v3"))
                voice_settings = sp_cfg.get("voice_settings")
                result = client.generate_tts(
                    voice_used,
                    clip.prompt,
                    model_id=model_used,
                    voice_settings=voice_settings if isinstance(voice_settings, dict) else None,
                    output_format=output_format,
                )
        except ElevenLabsError as exc:
            print(f"{prefix} FAILED: {exc}", file=sys.stderr)
            if exc.quota_exceeded or exc.status_code in {401, 402, 403}:
                print("Aborting remaining clips to protect your account; already-generated clips are saved and will be skipped on resume.", file=sys.stderr)
                return 1
            print("Stopping on error; re-run the exact same command to resume from this clip.", file=sys.stderr)
            return 1

        should_trim = trim_silence and (not clip.loop)
        was_trimmed = write_audio_atomically(
            result.audio_bytes,
            target_path,
            trim_silence=should_trim,
            ffmpeg_available=ffmpeg_available,
        )

        reported_cost = result.character_cost if result.character_cost is not None else est_clip
        credits_spent += reported_cost
        generated_count += 1

        cost_note = f"{result.character_cost} cr" if result.character_cost is not None else f"~{est_clip} cr (est)"
        trim_note = " [trimmed]" if was_trimmed else (" [loop]" if clip.loop else "")
        print(f"{prefix} -> {clip.output_rel_path} ({cost_note}{trim_note})")

        log_data["entries"][clip.clip_id] = {
            "clip_id": clip.clip_id,
            "path": clip.output_rel_path,
            "kind": clip.kind,
            "model_id": model_used,
            "voice_id": voice_used,
            "duration_seconds": clip.request_duration_seconds,
            "loop": clip.loop,
            "trimmed": was_trimmed,
            "character_cost": result.character_cost,
            "request_id": result.request_id,
            "bytes": target_path.stat().st_size,
            "generated_at": datetime.now(timezone.utc).isoformat(),
        }
        save_generation_log(log_path, log_data)

        if delay_seconds > 0 and idx < len(pending):
            time.sleep(delay_seconds)

    print(f"\nDone! Generated {generated_count} clip(s), skipped {skipped} existing, ~{credits_spent:,} credits tracked.")
    if start_sub is not None:
        try:
            end_sub = client.get_subscription()
            delta = end_sub.character_count - start_sub.character_count
            print(f"Live ElevenLabs account delta: {delta:,} credits used | {end_sub.remaining:,} credits remaining.")
        except ElevenLabsError:
            pass
    return 0


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Generate all non-music Zoonexus audio clips from music.md via ElevenLabs.",
    )
    parser.add_argument("--music-md", type=Path, default=DEFAULT_MUSIC_MD, help="Path to music.md")
    parser.add_argument("--audio-root", type=Path, default=DEFAULT_AUDIO_ROOT, help="Output root directory")
    parser.add_argument("--voices", type=Path, default=DEFAULT_VOICES_JSON, help="Path to voices.json")
    parser.add_argument("--tts-scripts", type=Path, default=DEFAULT_TTS_SCRIPTS_JSON, help="Path to tts_scripts.json")
    parser.add_argument("--log", type=Path, default=DEFAULT_LOG_JSON, help="Path to generation_log.json")

    # Utility / voice setup commands
    parser.add_argument("--dry-run", action="store_true", help="Show plan & credit estimates without spending credits")
    parser.add_argument("--list-voices", action="store_true", help="List voices in your ElevenLabs account")
    parser.add_argument(
        "--design-voices",
        nargs="*",
        metavar="SPEAKER",
        help="Generate 3 Voice Design previews per speaker (defaults to all speakers missing voice_id)",
    )
    parser.add_argument(
        "--select-voice",
        nargs=2,
        metavar=("SPEAKER", "INDEX"),
        help="Save a Voice Design preview (1-3) to ElevenLabs and pin its voice_id in voices.json",
    )
    parser.add_argument(
        "--export-catalog",
        nargs="?",
        const=str(DEFAULT_CATALOG_EXPORT),
        metavar="PATH",
        help="Export JSON catalog of all 206 clip paths/channels for client AudioManager integration",
    )

    # Selection & resume controls
    parser.add_argument("--sample", action="store_true", help="Generate only 1 representative clip per subcategory (16 clips)")
    parser.add_argument("--only", nargs="+", metavar="SUBCAT", help="Filter to subcategories (e.g. announcer ui champions/lily)")
    parser.add_argument("--clip", nargs="+", metavar="CLIP_ID", help="Filter to specific clip ID(s)")
    parser.add_argument("--sfx-only", action="store_true", help="Only process SFX clips")
    parser.add_argument("--vo-only", action="store_true", help="Only process TTS voice clips")
    parser.add_argument("--skip-optional", action="store_true", help="Skip optional clips (ann_shutdown, sfx_brush_crop_rustle)")
    parser.add_argument("--force", action="store_true", help="Overwrite existing .mp3 files for the selected clips")

    # API & audio processing knobs
    parser.add_argument("--sfx-model", default="eleven_text_to_sound_v3", help="ElevenLabs SFX model ID")
    parser.add_argument("--prompt-influence", type=float, default=0.35, help="SFX prompt_influence (0.0-1.0)")
    parser.add_argument("--format", dest="output_format", default="mp3_44100_128", help="ElevenLabs output_format")
    parser.add_argument("--no-trim", action="store_true", help="Disable ffmpeg silence trimming on non-looping clips")
    parser.add_argument("--delay", type=float, default=0.25, help="Pause in seconds between API requests")
    parser.add_argument("--max-credits", type=int, default=None, help="Stop cleanly once estimated/tracked spend reaches N credits")
    return parser


def main(argv: list[str] | None = None) -> int:
    load_dotenv(REPO_ROOT / ".env")
    args = build_arg_parser().parse_args(argv)

    if args.sfx_only and args.vo_only:
        print("Error: --sfx-only and --vo-only cannot be combined.", file=sys.stderr)
        return 2

    all_clips = parse_music_md(args.music_md, args.tts_scripts)

    if args.export_catalog is not None:
        out_path = Path(args.export_catalog)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(export_catalog_dict(all_clips), indent=2) + "\n", encoding="utf-8")
        print(f"Exported {len(all_clips)} clip entries to {out_path}")
        if not args.dry_run and not args.sample and not args.only and not args.clip:
            return 0

    api_key = os.environ.get("ELEVENLABS_API_KEY", "").strip()
    client = ElevenLabsClient(api_key) if api_key else None

    if args.list_voices:
        if client is None:
            print("Error: ELEVENLABS_API_KEY is required for --list-voices.", file=sys.stderr)
            return 2
        return cmd_list_voices(client)

    if args.design_voices is not None:
        if client is None:
            print("Error: ELEVENLABS_API_KEY is required for --design-voices.", file=sys.stderr)
            return 2
        return cmd_design_voices(client, args.voices, args.design_voices, args.output_format)

    if args.select_voice is not None:
        if client is None:
            print("Error: ELEVENLABS_API_KEY is required for --select-voice.", file=sys.stderr)
            return 2
        speaker, index = args.select_voice
        return cmd_select_voice(client, args.voices, speaker, index)

    selected = filter_clips(
        all_clips,
        sample=args.sample,
        only_subcategories=args.only,
        clip_ids=args.clip,
        sfx_only=args.sfx_only,
        vo_only=args.vo_only,
        skip_optional=args.skip_optional,
    )
    voices_config = load_voices_config(args.voices)

    if args.dry_run:
        print_dry_run(selected, args.audio_root, args.force, voices_config, client)
        return 0

    if client is None:
        print("Error: Set ELEVENLABS_API_KEY in your environment or .env file first.", file=sys.stderr)
        return 2

    return run_generation(
        selected,
        client=client,
        audio_root=args.audio_root,
        voices_config=voices_config,
        log_path=args.log,
        force=args.force,
        sfx_model=args.sfx_model,
        prompt_influence=args.prompt_influence,
        output_format=args.output_format,
        trim_silence=not args.no_trim,
        delay_seconds=args.delay,
        max_credits=args.max_credits,
    )


if __name__ == "__main__":
    raise SystemExit(main())
