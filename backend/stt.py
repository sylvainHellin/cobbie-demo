"""Speech to text for the chat's voice input, through any OpenAI-compatible
/audio/transcriptions endpoint: Z.AI's GLM-ASR by default, OpenAI's whisper-1
when the base URL points elsewhere and no model is set.

The browser records, converts to 16 kHz mono WAV and caps the clip at 30
seconds, within the limits of GLM-ASR (30 s, 25 MB) and Whisper (25 MB).
"""

from __future__ import annotations

import json
import os

import httpx

from backend.llm import _api_key, base_url, is_zai

ZAI_STT_MODEL = "glm-asr-2512"
OTHER_STT_MODEL = "whisper-1"
MAX_BYTES = 25 * 1024 * 1024
# Domain terms the recogniser should prefer (the API takes up to 100).
HOTWORDS = [
    "IFC", "BIM", "GlobalId", "IfcWall", "IfcDoor", "IfcWindow", "IfcSlab", "IfcSpace",
    "IfcBuildingStorey", "storey", "property set", "quantity set",
]


def settings() -> tuple[str, str, str]:
    """(base URL, model, API key) for speech; each falls back to the chat setting."""
    url = (os.environ.get("COBBIE_STT_BASE_URL", "").strip() or base_url()).rstrip("/")
    model = os.environ.get("COBBIE_STT_MODEL", "").strip() or (
        ZAI_STT_MODEL if is_zai(url) else OTHER_STT_MODEL
    )
    key = os.environ.get("COBBIE_STT_API_KEY", "").strip() or _api_key()
    return url, model, key


def request_fields(model: str) -> dict[str, str]:
    """Form fields: GLM-ASR takes a hotword list, the OpenAI API a text prompt."""
    if model.startswith("glm-asr"):
        return {"model": model, "stream": "false", "hotwords": json.dumps(HOTWORDS)}
    return {"model": model, "prompt": "Questions about a BIM model: " + ", ".join(HOTWORDS) + "."}


def transcribe(audio: bytes) -> str:
    """Return the text spoken in a WAV clip; raises on any API error."""
    url, model, key = settings()
    r = httpx.post(
        f"{url}/audio/transcriptions",
        headers={"Authorization": f"Bearer {key}"},
        files={"file": ("speech.wav", audio, "audio/wav")},
        data=request_fields(model),
        timeout=60,
    )
    if r.status_code != 200:
        raise RuntimeError(f"speech model returned {r.status_code}: {r.text[:300]}")
    return (r.json().get("text") or "").strip()
