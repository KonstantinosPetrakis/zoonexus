"""Zero-dependency ElevenLabs REST API client with retry and credit tracking."""

from __future__ import annotations

import base64
from dataclasses import dataclass
import json
import random
import time
from typing import Any
from urllib import error as urllib_error
from urllib import parse as urllib_parse
from urllib import request as urllib_request

BASE_URL = "https://api.elevenlabs.io"
RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}


class ElevenLabsError(RuntimeError):
    """Raised when the ElevenLabs API returns an error."""

    def __init__(self, message: str, *, status_code: int | None = None, quota_exceeded: bool = False) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.quota_exceeded = quota_exceeded


@dataclass(frozen=True)
class ApiAudioResult:
    audio_bytes: bytes
    character_cost: int | None
    request_id: str | None
    content_type: str


@dataclass(frozen=True)
class SubscriptionInfo:
    tier: str
    character_count: int
    character_limit: int

    @property
    def remaining(self) -> int:
        return max(0, self.character_limit - self.character_count)


@dataclass(frozen=True)
class VoicePreview:
    generated_voice_id: str
    audio_bytes: bytes
    duration_secs: float | None


def _parse_int_header(headers: Any, name: str) -> int | None:
    value = headers.get(name)
    if value is None:
        return None
    try:
        return int(str(value).strip())
    except ValueError:
        return None


def _extract_error_detail(body: bytes) -> tuple[str, bool]:
    text = body.decode("utf-8", errors="replace").strip()
    quota = False
    try:
        parsed = json.loads(text)
        detail = parsed.get("detail", parsed)
        if isinstance(detail, dict):
            status = str(detail.get("status", "")).lower()
            message = str(detail.get("message", detail))
            quota = "quota" in status or "credit" in status or "quota" in message.lower()
            return (f"{status}: {message}" if status else message, quota)
        return (str(detail), "quota" in str(detail).lower())
    except json.JSONDecodeError:
        return (text or "Empty error response", "quota" in text.lower())


class ElevenLabsClient:
    """Thin stdlib HTTP client for ElevenLabs SFX, TTS, Voice Design, and account APIs."""

    def __init__(
        self,
        api_key: str,
        *,
        base_url: str = BASE_URL,
        timeout_seconds: float = 90.0,
        max_retries: int = 4,
    ) -> None:
        if not api_key or not api_key.strip():
            raise ValueError("ELEVENLABS_API_KEY must be non-empty.")
        self.api_key = api_key.strip()
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries

    def _request(
        self,
        method: str,
        path: str,
        *,
        query: dict[str, str] | None = None,
        json_body: dict[str, Any] | None = None,
        accept: str = "application/json",
    ) -> tuple[bytes, Any]:
        url = f"{self.base_url}{path}"
        if query:
            url = f"{url}?{urllib_parse.urlencode(query)}"

        data = json.dumps(json_body).encode("utf-8") if json_body is not None else None
        headers = {
            "xi-api-key": self.api_key,
            "Accept": accept,
            "User-Agent": "zoonexus-audio-gen/1.0",
        }
        if data is not None:
            headers["Content-Type"] = "application/json"

        for attempt in range(1, self.max_retries + 1):
            req = urllib_request.Request(url, data=data, headers=headers, method=method)
            try:
                with urllib_request.urlopen(req, timeout=self.timeout_seconds) as resp:
                    return resp.read(), resp.headers
            except urllib_error.HTTPError as exc:
                raw_body = exc.read() if exc.fp is not None else b""
                detail, quota_exceeded = _extract_error_detail(raw_body)
                if exc.code == 402:
                    quota_exceeded = True
                if exc.code in RETRYABLE_STATUS_CODES and not quota_exceeded and attempt < self.max_retries:
                    retry_after = exc.headers.get("Retry-After") if exc.headers else None
                    sleep_s = float(retry_after) if retry_after and retry_after.isdigit() else (1.5 ** attempt) + random.uniform(0.1, 0.6)
                    time.sleep(min(sleep_s, 30.0))
                    continue
                raise ElevenLabsError(
                    f"ElevenLabs HTTP {exc.code} on {method} {path}: {detail}",
                    status_code=exc.code,
                    quota_exceeded=quota_exceeded,
                ) from exc
            except (urllib_error.URLError, TimeoutError, OSError) as exc:
                if attempt < self.max_retries:
                    time.sleep((1.5 ** attempt) + random.uniform(0.1, 0.5))
                    continue
                raise ElevenLabsError(f"Network error on {method} {path}: {exc}") from exc

        raise ElevenLabsError(f"Exhausted retries on {method} {path}")

    def get_subscription(self) -> SubscriptionInfo:
        body, _ = self._request("GET", "/v1/user/subscription")
        payload = json.loads(body.decode("utf-8"))
        return SubscriptionInfo(
            tier=str(payload.get("tier", "unknown")),
            character_count=int(payload.get("character_count", 0)),
            character_limit=int(payload.get("character_limit", 0)),
        )

    def list_voices(self) -> list[dict[str, str]]:
        body, _ = self._request("GET", "/v1/voices")
        payload = json.loads(body.decode("utf-8"))
        voices: list[dict[str, str]] = []
        for item in payload.get("voices", []):
            voices.append(
                {
                    "voice_id": str(item.get("voice_id", "")),
                    "name": str(item.get("name", "")),
                    "category": str(item.get("category", "")),
                }
            )
        return voices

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
        payload: dict[str, Any] = {
            "text": text,
            "model_id": model_id,
            "duration_seconds": duration_seconds,
            "prompt_influence": prompt_influence,
            "loop": loop,
        }
        audio_bytes, headers = self._request(
            "POST",
            "/v1/sound-generation",
            query={"output_format": output_format},
            json_body=payload,
            accept="audio/mpeg",
        )
        return ApiAudioResult(
            audio_bytes=audio_bytes,
            character_cost=_parse_int_header(headers, "character-cost"),
            request_id=headers.get("request-id"),
            content_type=str(headers.get("Content-Type", "audio/mpeg")),
        )

    def generate_tts(
        self,
        voice_id: str,
        text: str,
        *,
        model_id: str = "eleven_v3",
        voice_settings: dict[str, Any] | None = None,
        output_format: str = "mp3_44100_128",
    ) -> ApiAudioResult:
        payload: dict[str, Any] = {
            "text": text,
            "model_id": model_id,
        }
        if voice_settings:
            payload["voice_settings"] = voice_settings
        encoded_id = urllib_parse.quote(voice_id, safe="")
        audio_bytes, headers = self._request(
            "POST",
            f"/v1/text-to-speech/{encoded_id}",
            query={"output_format": output_format},
            json_body=payload,
            accept="audio/mpeg",
        )
        return ApiAudioResult(
            audio_bytes=audio_bytes,
            character_cost=_parse_int_header(headers, "character-cost"),
            request_id=headers.get("request-id"),
            content_type=str(headers.get("Content-Type", "audio/mpeg")),
        )

    def design_voice(
        self,
        voice_description: str,
        text: str,
        *,
        model_id: str = "eleven_ttv_v3",
        output_format: str = "mp3_44100_128",
    ) -> tuple[list[VoicePreview], int | None]:
        if len(text) < 100 or len(text) > 1000:
            raise ValueError(f"Voice Design preview text must be 100-1000 chars (got {len(text)}).")
        payload = {
            "voice_description": voice_description,
            "model_id": model_id,
            "text": text,
        }
        body, headers = self._request(
            "POST",
            "/v1/text-to-voice/design",
            query={"output_format": output_format},
            json_body=payload,
        )
        parsed = json.loads(body.decode("utf-8"))
        previews: list[VoicePreview] = []
        for item in parsed.get("previews", []):
            raw_b64 = item.get("audio_base_64", "")
            audio_bytes = base64.b64decode(raw_b64) if raw_b64 else b""
            dur = item.get("duration_secs")
            previews.append(
                VoicePreview(
                    generated_voice_id=str(item["generated_voice_id"]),
                    audio_bytes=audio_bytes,
                    duration_secs=float(dur) if dur is not None else None,
                )
            )
        return previews, _parse_int_header(headers, "character-cost")

    def create_voice(
        self,
        voice_name: str,
        voice_description: str,
        generated_voice_id: str,
    ) -> str:
        payload = {
            "voice_name": voice_name,
            "voice_description": voice_description,
            "generated_voice_id": generated_voice_id,
        }
        body, _ = self._request("POST", "/v1/text-to-voice", json_body=payload)
        parsed = json.loads(body.decode("utf-8"))
        voice_id = parsed.get("voice_id")
        if not voice_id:
            raise ElevenLabsError(f"Unexpected /v1/text-to-voice response (missing voice_id): {parsed}")
        return str(voice_id)
