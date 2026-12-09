"""Unit tests for Zoonexus ElevenLabs audio catalog parsing and resumable generation."""

from __future__ import annotations

import json
from pathlib import Path
import sys
import tempfile
import unittest

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from catalog import estimate_credits, parse_music_md, select_sample_clips  # noqa: E402
from elevenlabs_client import ApiAudioResult, SubscriptionInfo  # noqa: E402
from generate_audio import filter_clips, load_voices_config, run_generation  # noqa: E402


class FakeElevenLabsClient:
    def __init__(self, *, starting_used: int = 0, limit: int = 40000) -> None:
        self.used = starting_used
        self.limit = limit
        self.calls: list[tuple[str, str]] = []

    def get_subscription(self) -> SubscriptionInfo:
        return SubscriptionInfo(tier="starter", character_count=self.used, character_limit=self.limit)

    def generate_sfx(
        self,
        text: str,
        *,
        duration_seconds: float,
        loop: bool = False,
        model_id: str = "eleven_text_to_sound_v3",
        prompt_influence: float = 0.35,
        output_format: str = "mp3_44100_128",
    ) -> ApiAudioResult:
        cost = max(1, int(round(duration_seconds * 40)))
        self.used += cost
        self.calls.append(("sfx", text[:32]))
        return ApiAudioResult(
            audio_bytes=b"ID3" + b"\x00" * 2048,
            character_cost=cost,
            request_id="req_sfx_test",
            content_type="audio/mpeg",
        )

    def generate_tts(
        self,
        voice_id: str,
        text: str,
        *,
        model_id: str = "eleven_v3",
        voice_settings: dict[str, object] | None = None,
        output_format: str = "mp3_44100_128",
    ) -> ApiAudioResult:
        cost = len(text)
        self.used += cost
        self.calls.append(("tts", f"{voice_id}:{text[:24]}"))
        return ApiAudioResult(
            audio_bytes=b"ID3" + b"\x00" * 2048,
            character_cost=cost,
            request_id="req_tts_test",
            content_type="audio/mpeg",
        )


class AudioCatalogTests(unittest.TestCase):
    def setUp(self) -> None:
        self.music_md = REPO_ROOT / "music.md"
        self.tts_scripts = SCRIPT_DIR / "tts_scripts.json"
        self.voices_json = SCRIPT_DIR / "voices.json"
        self.clips = parse_music_md(self.music_md, self.tts_scripts)

    def test_parses_all_206_non_music_clips(self) -> None:
        self.assertEqual(len(self.clips), 206)
        sfx_clips = [c for c in self.clips if c.kind == "sfx"]
        tts_clips = [c for c in self.clips if c.kind == "tts"]
        self.assertEqual(len(sfx_clips), 162)
        self.assertEqual(len(tts_clips), 44)
        self.assertFalse(any(c.clip_id.startswith("mus_") for c in self.clips))

    def test_sfx_durations_and_loops_are_valid(self) -> None:
        loop_ids = {c.clip_id for c in self.clips if c.loop}
        expected_loops = {
            "sfx_well_capture_loop",
            "vo_kikicha_ctrl3",
            "vo_lily_ctrl3",
            "vo_ignatius_ctrl3",
            "sfx_ignatius_q_loop",
            "sfx_ignatius_w_zone_loop",
            "sfx_item_immolate_aura",
        }
        self.assertEqual(loop_ids, expected_loops)

        for clip in self.clips:
            if clip.kind == "sfx":
                assert clip.request_duration_seconds is not None
                self.assertGreaterEqual(clip.request_duration_seconds, 0.5, clip.clip_id)
                self.assertLessEqual(clip.request_duration_seconds, 30.0, clip.clip_id)
            else:
                self.assertIn(clip.speaker, {"announcer", "kikicha", "lily", "ignatius"})
                self.assertGreater(len(clip.prompt), 3, clip.clip_id)

        # Spot-check multi-timestamp prompts pick the full clip duration.
        by_id = {c.clip_id: c for c in self.clips}
        self.assertEqual(by_id["sfx_obj_nexus_explode"].request_duration_seconds, 3.2)
        self.assertEqual(by_id["sfx_recall_channel"].request_duration_seconds, 8.0)
        self.assertEqual(by_id["sfx_item_stasis"].request_duration_seconds, 2.5)
        self.assertEqual(by_id["sfx_kikicha_w_telegraph"].request_duration_seconds, 0.625)

    def test_voices_config_matches_api_constraints(self) -> None:
        cfg = load_voices_config(self.voices_json)
        speakers = cfg["speakers"]
        self.assertEqual(set(speakers.keys()), {"announcer", "kikicha", "lily", "ignatius"})
        for name, spec in speakers.items():
            sample_text = spec["design_sample_text"]
            self.assertGreaterEqual(len(sample_text), 100, f"{name} design_sample_text too short")
            self.assertLessEqual(len(sample_text), 1000, f"{name} design_sample_text too long")
            stability = spec["voice_settings"]["stability"]
            self.assertIn(stability, {0.0, 0.5, 1.0}, f"{name} stability must be discrete for eleven_v3")

    def test_sample_mode_selects_one_per_subcategory_covering_all_voices(self) -> None:
        samples = select_sample_clips(self.clips)
        self.assertEqual(len(samples), 16)
        subcats = [c.subcategory for c in samples]
        self.assertEqual(len(subcats), len(set(subcats)))
        sampled_speakers = {c.speaker for c in samples if c.kind == "tts"}
        self.assertEqual(sampled_speakers, {"announcer", "kikicha", "lily", "ignatius"})

        est = estimate_credits(samples)
        self.assertLess(est["total_ceil"], 1200)

    def test_total_credit_estimate_fits_under_40k(self) -> None:
        est = estimate_credits(self.clips)
        self.assertLess(est["total_ceil"], 15000)

    def test_resume_preflight_and_max_credits(self) -> None:
        samples = select_sample_clips(self.clips)
        voices_missing = load_voices_config(self.voices_json)

        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            audio_root = root / "audio"
            log_path = root / "log.json"
            fake = FakeElevenLabsClient()

            # 1. Missing voice_id fails pre-flight before making any API call.
            rc = run_generation(
                samples,
                client=fake,  # type: ignore[arg-type]
                audio_root=audio_root,
                voices_config=voices_missing,
                log_path=log_path,
                force=False,
                sfx_model="eleven_text_to_sound_v3",
                prompt_influence=0.35,
                output_format="mp3_44100_128",
                trim_silence=False,
                delay_seconds=0.0,
                max_credits=None,
            )
            self.assertEqual(rc, 2)
            self.assertEqual(len(fake.calls), 0)

            # 2. Pin voice IDs and run with a tight --max-credits cap.
            voices_pinned = json.loads(json.dumps(voices_missing))
            for sp in voices_pinned["speakers"]:
                voices_pinned["speakers"][sp]["voice_id"] = f"vid_{sp}"

            rc = run_generation(
                samples,
                client=fake,  # type: ignore[arg-type]
                audio_root=audio_root,
                voices_config=voices_pinned,
                log_path=log_path,
                force=False,
                sfx_model="eleven_text_to_sound_v3",
                prompt_influence=0.35,
                output_format="mp3_44100_128",
                trim_silence=False,
                delay_seconds=0.0,
                max_credits=100,
            )
            self.assertEqual(rc, 0)
            first_pass_calls = len(fake.calls)
            self.assertGreater(first_pass_calls, 0)
            self.assertLess(first_pass_calls, len(samples))

            # 3. Resume without cap -> finishes only the remaining clips.
            rc = run_generation(
                samples,
                client=fake,  # type: ignore[arg-type]
                audio_root=audio_root,
                voices_config=voices_pinned,
                log_path=log_path,
                force=False,
                sfx_model="eleven_text_to_sound_v3",
                prompt_influence=0.35,
                output_format="mp3_44100_128",
                trim_silence=False,
                delay_seconds=0.0,
                max_credits=None,
            )
            self.assertEqual(rc, 0)
            self.assertEqual(len(fake.calls), len(samples))

            # 4. Re-running skips all 16 existing files (0 new calls).
            rc = run_generation(
                samples,
                client=fake,  # type: ignore[arg-type]
                audio_root=audio_root,
                voices_config=voices_pinned,
                log_path=log_path,
                force=False,
                sfx_model="eleven_text_to_sound_v3",
                prompt_influence=0.35,
                output_format="mp3_44100_128",
                trim_silence=False,
                delay_seconds=0.0,
                max_credits=None,
            )
            self.assertEqual(rc, 0)
            self.assertEqual(len(fake.calls), len(samples))

            # 5. A 0-byte corrupted file is detected and regenerated.
            corrupt_target = audio_root / samples[0].output_rel_path
            corrupt_target.write_bytes(b"")
            rc = run_generation(
                samples,
                client=fake,  # type: ignore[arg-type]
                audio_root=audio_root,
                voices_config=voices_pinned,
                log_path=log_path,
                force=False,
                sfx_model="eleven_text_to_sound_v3",
                prompt_influence=0.35,
                output_format="mp3_44100_128",
                trim_silence=False,
                delay_seconds=0.0,
                max_credits=None,
            )
            self.assertEqual(rc, 0)
            self.assertEqual(len(fake.calls), len(samples) + 1)
            self.assertGreater(corrupt_target.stat().st_size, 0)

    def test_filter_by_subcategory_and_optional(self) -> None:
        lily_clips = filter_clips(self.clips, only_subcategories=["champions/lily"])
        self.assertEqual(len(lily_clips), 20)
        no_opt = filter_clips(self.clips, skip_optional=True)
        self.assertEqual(len(no_opt), 204)


if __name__ == "__main__":
    unittest.main()
