"""In-process checks of POST /api/transcribe (voice input for the chat).

1. Input validation, without calling the speech model: an empty upload and a
   file that is not WAV both return 400 with a message.
2. A failing speech model returns 502 with its message.
3. Provider settings, without network: Z.AI by default (glm-asr-2512 with
   hotwords, reasoning effort low), OpenAI when the base URL points there
   (whisper-1 with a prompt, no reasoning effort), and the COBBIE_STT_*
   overrides.
4. Live: the fixture `scripts/fixtures/question.wav` (a synthetic voice saying
   "Show me all the doors on the ground floor.") comes back as text that
   mentions doors and the ground floor; skipped with --offline.

Run: uv run python scripts/check_transcribe.py [--offline]
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient  # noqa: E402

import backend.app as appmod  # noqa: E402
import backend.stt as sttmod  # noqa: E402

FIXTURE = ROOT / "scripts" / "fixtures" / "question.wav"


def post(client: TestClient, name: str, data: bytes):
    return client.post("/api/transcribe", files={"file": (name, data, "audio/wav")})


def check_validation(client: TestClient) -> None:
    calls: list[bytes] = []
    real = sttmod.transcribe
    sttmod.transcribe = lambda audio: calls.append(audio) or "never"
    try:
        r = post(client, "empty.wav", b"")
        assert r.status_code == 400, (r.status_code, r.text)
        assert "empty" in r.json()["detail"].lower(), r.text

        r = post(client, "clip.webm", b"\x1aE\xdf\xa3" + b"\0" * 100)
        assert r.status_code == 400, (r.status_code, r.text)
        assert "wav" in r.json()["detail"].lower(), r.text
        assert not calls, "the speech model must not be called for invalid input"
    finally:
        sttmod.transcribe = real
    print("ok  validation: empty and non-WAV uploads return 400 without a model call")


def check_model_failure(client: TestClient) -> None:
    real = sttmod.transcribe

    def boom(audio: bytes) -> str:
        raise RuntimeError("speech model unavailable")

    sttmod.transcribe = boom
    try:
        r = post(client, "question.wav", FIXTURE.read_bytes())
        assert r.status_code == 502, (r.status_code, r.text)
        assert "speech model unavailable" in r.json()["detail"], r.text
    finally:
        sttmod.transcribe = real
    print("ok  model failure: 502 with the message")


def check_provider_settings() -> None:
    import os

    import backend.llm as llmmod

    keys = ["COBBIE_BASE_URL", "COBBIE_MODEL", "COBBIE_API_KEY", "ZAI_API_KEY", "COBBIE_REASONING_EFFORT",
            "COBBIE_STT_BASE_URL", "COBBIE_STT_MODEL", "COBBIE_STT_API_KEY"]
    saved = {k: os.environ.pop(k, None) for k in keys}
    try:
        os.environ["ZAI_API_KEY"] = "zai-key"  # the older name still works
        url, model, key = sttmod.settings()
        assert (url, model, key) == ("https://api.z.ai/api/paas/v4", "glm-asr-2512", "zai-key"), (url, model, key)
        assert "hotwords" in sttmod.request_fields(model) and "prompt" not in sttmod.request_fields(model)
        assert llmmod.reasoning_effort() == "low"

        os.environ["COBBIE_BASE_URL"] = "https://api.openai.com/v1/"
        try:  # the Z.AI key must not go to another host
            llmmod._api_key()
            raise AssertionError("ZAI_API_KEY used for a non-Z.AI base URL")
        except RuntimeError as exc:
            assert "COBBIE_API_KEY" in str(exc), exc
        os.environ["COBBIE_API_KEY"] = "oa-key"
        url, model, key = sttmod.settings()
        assert (url, model, key) == ("https://api.openai.com/v1", "whisper-1", "oa-key"), (url, model, key)
        fields = sttmod.request_fields(model)
        assert set(fields) == {"model", "prompt"} and "IfcDoor" in fields["prompt"], fields
        assert llmmod.reasoning_effort() is None
        assert llmmod.init_llm().reasoning_effort is None
        os.environ["COBBIE_REASONING_EFFORT"] = "medium"
        assert llmmod.reasoning_effort() == "medium"
        os.environ["COBBIE_REASONING_EFFORT"] = "none"
        assert llmmod.reasoning_effort() is None

        os.environ.update(COBBIE_STT_BASE_URL="https://api.groq.com/openai/v1",
                          COBBIE_STT_MODEL="whisper-large-v3-turbo", COBBIE_STT_API_KEY="groq-key")
        assert sttmod.settings() == ("https://api.groq.com/openai/v1", "whisper-large-v3-turbo", "groq-key")
    finally:
        for k, v in saved.items():
            os.environ.pop(k, None)
            if v is not None:
                os.environ[k] = v
    print("ok  provider settings: Z.AI default, OpenAI switch, STT overrides")


def check_live(client: TestClient) -> None:
    r = post(client, "question.wav", FIXTURE.read_bytes())
    assert r.status_code == 200, (r.status_code, r.text)
    text = r.json()["text"].lower()
    assert "door" in text and "ground floor" in text, text
    print(f"ok  live: {r.json()['text']!r}")


def main() -> None:
    with TestClient(appmod.app) as client:
        check_validation(client)
        check_model_failure(client)
        check_provider_settings()
        if "--offline" not in sys.argv:
            check_live(client)
    print("all transcribe checks passed")


if __name__ == "__main__":
    main()
