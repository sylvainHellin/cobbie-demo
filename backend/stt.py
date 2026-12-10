"""Speech to text for the chat's voice input, through Z.AI's GLM-ASR model.

The endpoint takes WAV or MP3 up to 30 seconds and 25 MB; the browser records,
converts to 16 kHz mono WAV and caps the clip at 30 seconds.
"""

from __future__ import annotations

import json
import os

import httpx

from backend.llm import DEFAULT_BASE_URL, _api_key

STT_MODEL = "glm-asr-2512"
MAX_BYTES = 25 * 1024 * 1024
# Domain terms the recogniser should prefer (the API takes up to 100).
HOTWORDS = [
    "IFC", "BIM", "GlobalId", "IfcWall", "IfcDoor", "IfcWindow", "IfcSlab", "IfcSpace",
    "IfcBuildingStorey", "storey", "property set", "quantity set",
]


def transcribe(audio: bytes) -> str:
    """Return the text spoken in a WAV clip; raises on any API error."""
    base_url = os.environ.get("COBBIE_BASE_URL", DEFAULT_BASE_URL).rstrip("/")
    r = httpx.post(
        f"{base_url}/audio/transcriptions",
        headers={"Authorization": f"Bearer {_api_key()}"},
        files={"file": ("speech.wav", audio, "audio/wav")},
        data={"model": STT_MODEL, "stream": "false", "hotwords": json.dumps(HOTWORDS)},
        timeout=60,
    )
    if r.status_code != 200:
        raise RuntimeError(f"speech model returned {r.status_code}: {r.text[:300]}")
    return (r.json().get("text") or "").strip()
