"""Интерфейс провайдера ИИ. Чтобы подключить другую модель, реализуйте Provider
и зарегистрируйте класс в providers/__init__.py."""

from __future__ import annotations


class ProviderError(Exception):
    """kind: unavailable | auth | rate_limit | refusal | bad_output | upstream | timeout"""

    def __init__(self, kind: str, message: str):
        super().__init__(message)
        self.kind = kind
        self.message = message


class Provider:
    name = "base"
    model = ""

    def available(self) -> tuple[bool, str]:
        """(готов ли провайдер, пояснение для /api/health)."""
        raise NotImplementedError

    def generate_json(self, system: str, user: str, schema: dict, effort: str = "medium") -> dict:
        """Вернуть объект, соответствующий JSON-схеме schema. Ошибки — ProviderError."""
        raise NotImplementedError
