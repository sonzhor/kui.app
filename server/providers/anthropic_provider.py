"""Провайдер Claude (Anthropic) через официальный Python SDK `anthropic`.

Учётные данные SDK ищет сам: ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN или профиль
`ant auth login`. Ключ никогда не уходит в браузер.
"""

from __future__ import annotations

import json
import os

from .base import Provider, ProviderError

try:  # SDK — необязательная зависимость: без него сервер работает в офлайн-режиме
    import anthropic
except ImportError:  # pragma: no cover - зависит от окружения
    anthropic = None


class AnthropicProvider(Provider):
    name = "anthropic"

    def __init__(self, model: str | None = None, timeout: float = 60.0):
        self.model = model or os.environ.get("KUI_MODEL", "claude-opus-5-5")
        self.timeout = timeout
        self._client = None

    def available(self) -> tuple[bool, str]:
        if anthropic is None:
            return False, "anthropic пакеті орнатылмаған: pip install -r requirements.txt"
        has_env = bool(os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"))
        explicit = os.environ.get("KUI_AI_PROVIDER", "").lower() == "anthropic"
        if not (has_env or explicit):
            return False, "Кілт жоқ: .env файлында ANTHROPIC_API_KEY көрсетіңіз (немесе `ant auth login` кейін KUI_AI_PROVIDER=anthropic)"
        return True, "ok"

    def _get_client(self):
        if self._client is None:
            self._client = anthropic.Anthropic(timeout=self.timeout, max_retries=2)
        return self._client

    def generate_json(self, system: str, user: str, schema: dict, effort: str = "medium") -> dict:
        ok, why = self.available()
        if not ok:
            raise ProviderError("unavailable", why)
        client = self._get_client()
        try:
            response = client.beta.messages.create(
                model=self.model,
                max_tokens=16000,
                system=system,
                messages=[{"role": "user", "content": user}],
                output_config={"effort": effort, "format": {"type": "json_schema", "schema": schema}},
                # при отказе по политике запрос сам перезапускается на резервной модели
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
            )
        except anthropic.AuthenticationError as e:
            raise ProviderError("auth", "API кілті қате") from e
        except anthropic.PermissionDeniedError as e:
            raise ProviderError("auth", "Кілттің модельге рұқсаты жоқ") from e
        except anthropic.RateLimitError as e:
            raise ProviderError("rate_limit", "Модельге сұрау шегінен асты") from e
        except anthropic.APITimeoutError as e:
            raise ProviderError("timeout", "Модель уақытында жауап бермеді") from e
        except anthropic.APIConnectionError as e:
            raise ProviderError("upstream", "API-мен байланыс жоқ") from e
        except anthropic.APIStatusError as e:
            raise ProviderError("upstream", f"API қатесі: {e.status_code}") from e

        if response.stop_reason == "refusal":
            raise ProviderError("refusal", "Модель бұл сұрауға жауап беруден бас тартты")
        if response.stop_reason == "max_tokens":
            raise ProviderError("bad_output", "Модель жауабы толық емес")
        text = next((b.text for b in response.content if b.type == "text"), "")
        try:
            return json.loads(text)
        except json.JSONDecodeError as e:
            raise ProviderError("bad_output", "Модель JSON емес жауап қайтарды") from e
