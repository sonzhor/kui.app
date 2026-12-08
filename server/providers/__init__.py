"""Реестр провайдеров ИИ. Выбор — переменная окружения KUI_AI_PROVIDER."""

from __future__ import annotations

import os

from .base import Provider, ProviderError
from .anthropic_provider import AnthropicProvider
from .deepseek_provider import DeepSeekProvider

REGISTRY = {
    "deepseek": DeepSeekProvider,
    "anthropic": AnthropicProvider,
}


class NoProvider(Provider):
    name = "none"

    def available(self):
        return False, "ЖИ өшірілген (KUI_AI_PROVIDER=none)"

    def generate_json(self, system, user, schema, effort="medium"):
        raise ProviderError("unavailable", "ЖИ өшірілген")


def get_provider() -> Provider:
    name = os.environ.get("KUI_AI_PROVIDER", "deepseek").strip().lower()
    if name in ("none", "off", ""):
        return NoProvider()
    cls = REGISTRY.get(name)
    if cls is None:
        p = NoProvider()
        p.available = lambda: (False, f"Белгісіз провайдер «{name}». Қолжетімділері: {', '.join(REGISTRY)}")
        return p
    return cls()


__all__ = ["Provider", "ProviderError", "get_provider", "REGISTRY"]
