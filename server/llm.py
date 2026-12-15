"""Client for a llama.cpp server (OpenAI-compatible)."""

import asyncio
import json
import os
import time

import httpx

BASE_URL = os.environ.get("LLM_BASE_URL", "http://llm:8080/v1").rstrip("/")
MODEL = os.environ.get("LLM_MODEL", "text")
TIMEOUT = float(os.environ.get("LLM_TIMEOUT", "180"))


class LLMError(Exception):
    """The model gave no usable answer."""


class LLM:
    def __init__(self, base_url=BASE_URL, model=MODEL, timeout=TIMEOUT, transport=None):
        self.model, self.timeout = model, timeout
        self.client = httpx.AsyncClient(base_url=base_url + "/", transport=transport, timeout=timeout)

    async def ask(self, system, prompt, schema, max_tokens=1200):
        """One JSON answer. The schema is enforced by llama.cpp while it generates."""
        body = {
            "model": self.model, "temperature": 0, "max_tokens": max_tokens, "cache_prompt": True,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}],
            "response_format": {"type": "json_schema", "json_schema": {"name": "answer", "strict": True, "schema": schema}},
            "chat_template_kwargs": {"enable_thinking": False},
        }
        response = await self._post(body)
        if response.status_code != 200:
            raise LLMError(f"model server answered {response.status_code}")
        try:
            return json.loads(response.json()["choices"][0]["message"]["content"])
        except (ValueError, KeyError, IndexError, TypeError):
            raise LLMError("model answer was cut off or not JSON") from None

    async def _post(self, body):
        # A sleeping server refuses connections or answers 503 while it reloads the model.
        deadline, delay = time.monotonic() + self.timeout, 1.0
        while True:
            try:
                response = await self.client.post("chat/completions", json=body)
                if response.status_code != 503:
                    return response
            except httpx.ConnectError:
                response = None
            except httpx.HTTPError as e:
                raise LLMError(f"model server failed: {type(e).__name__}") from None
            if time.monotonic() + delay > deadline:
                raise LLMError("model server is not ready")
            await asyncio.sleep(delay)
            delay = min(delay * 2, 10)

    async def ready(self):
        """True when the server is up. /health does not wake a sleeping model."""
        try:
            return (await self.client.get("../health", timeout=3)).status_code == 200
        except httpx.HTTPError:
            return False
