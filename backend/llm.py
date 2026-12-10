"""Chat model factory for any OpenAI-compatible endpoint, Z.AI pay-as-you-go by default."""

from __future__ import annotations

import json
import os
from pathlib import Path

from dotenv import load_dotenv
from langchain_openai import ChatOpenAI

load_dotenv()

DEFAULT_MODEL = "glm-5.3-flash"
DEFAULT_BASE_URL = "https://api.z.ai/api/paas/v4"
_AUTH_FILE = Path.home() / ".pi" / "agent" / "auth.json"


def base_url() -> str:
    return os.environ.get("COBBIE_BASE_URL", "").strip() or DEFAULT_BASE_URL


def is_zai(url: str) -> bool:
    return "api.z.ai" in url


def _api_key() -> str:
    # COBBIE_API_KEY for any provider. On Z.AI, the older ZAI_API_KEY and the
    # pi auth file still work; elsewhere they would send a Z.AI key to another host.
    key = os.environ.get("COBBIE_API_KEY", "").strip()
    if key:
        return key
    if not is_zai(base_url()):
        raise RuntimeError(f"No API key: set COBBIE_API_KEY in .env for {base_url()}")
    key = os.environ.get("ZAI_API_KEY", "").strip()
    if key:
        return key
    try:
        return json.loads(_AUTH_FILE.read_text())["zai-api"]["key"]
    except (OSError, KeyError, ValueError) as exc:
        raise RuntimeError(
            "No API key: set COBBIE_API_KEY in .env (or provide zai-api in ~/.pi/agent/auth.json)"
        ) from exc


def model_name() -> str:
    return os.environ.get("COBBIE_MODEL", "").strip() or DEFAULT_MODEL


def reasoning_effort() -> str | None:
    """COBBIE_REASONING_EFFORT if set ("none" or empty sends nothing); else low on Z.AI only.

    Not every provider or model accepts the parameter, so it is sent elsewhere
    only when asked for.
    """
    value = os.environ.get("COBBIE_REASONING_EFFORT")
    if value is None:
        return "low" if is_zai(base_url()) else None
    value = value.strip()
    return None if value in ("", "none") else value


def init_llm(*, max_tokens: int = 16384, timeout: float = 120) -> ChatOpenAI:
    """Build the chat model.

    glm-5.3-flash always reasons; disabling thinking errors out, so on Z.AI
    we only lower the effort.
    """
    return ChatOpenAI(
        model=model_name(),
        base_url=base_url(),
        api_key=_api_key(),
        reasoning_effort=reasoning_effort(),
        max_tokens=max_tokens,
        timeout=timeout,
        max_retries=3,
    )
