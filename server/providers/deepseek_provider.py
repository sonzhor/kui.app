"""Server-side adapter for the official DeepSeek Chat Completions API."""
import json
import math
import os
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from .base import Provider, ProviderError


def matches(value, schema):
    """Validate the JSON types used by Küi's generation and judging schemas."""
    kind = schema["type"]
    if kind == "object":
        fields = schema["properties"]
        return (isinstance(value, dict) and set(value) == set(fields)
                and all(matches(value[key], field) for key, field in fields.items()))
    if kind == "array":
        return isinstance(value, list) and all(matches(item, schema["items"]) for item in value)
    if kind == "number":
        return type(value) in (int, float) and math.isfinite(value)
    return type(value) is {"string": str, "boolean": bool}[kind]


class DeepSeekProvider(Provider):
    name = "deepseek"

    def __init__(self):
        self.model = os.environ.get("KUI_MODEL") or "deepseek-flash"
        self._key = os.environ.get("DEEPSEEK_API_KEY", "").strip()

    def available(self):
        return (True, "ok") if self._key else (False, "Серверде DeepSeek кілті көрсетілмеген")

    def generate_json(self, system, user, schema, effort="medium"):
        if not self._key:
            raise ProviderError("unavailable", self.available()[1])
        payload = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system + "\nRequired JSON schema: " + json.dumps(schema)},
                {"role": "user", "content": user},
            ],
            "response_format": {"type": "json_object"},
            "thinking": {"type": "disabled"},
            "max_tokens": 1400,
        }
        request = Request("https://api.deepseek.com/chat/completions",
                          data=json.dumps(payload).encode(),
                          headers={"Content-Type": "application/json"})
        request.add_unredirected_header("Authorization", "Bearer " + self._key)
        try:
            with urlopen(request, timeout=35) as response:
                choice = json.load(response)["choices"][0]
            if choice["finish_reason"] == "content_filter":
                raise ProviderError("refusal", "Модель жауап беруден бас тартты")
            if choice["finish_reason"] != "stop":
                raise ValueError("incomplete response")
            result = json.loads(choice["message"]["content"])
            if not matches(result, schema):
                raise ValueError("schema mismatch")
            return result
        except HTTPError as exc:
            kind = {401: "auth", 403: "auth", 429: "rate_limit", 408: "timeout",
                    504: "timeout"}.get(exc.code, "upstream")
            exc.close()
            raise ProviderError(kind, f"DeepSeek API қатесі (HTTP {exc.code})") from exc
        except TimeoutError as exc:
            raise ProviderError("timeout", "DeepSeek уақытында жауап бермеді") from exc
        except URLError as exc:
            if isinstance(exc.reason, TimeoutError):
                raise ProviderError("timeout", "DeepSeek уақытында жауап бермеді") from exc
            raise ProviderError("upstream", "DeepSeek қызметімен байланыс жоқ") from exc
        except OSError as exc:
            raise ProviderError("upstream", "DeepSeek қызметімен байланыс жоқ") from exc
        except (IndexError, TypeError, KeyError, ValueError, OverflowError) as exc:
            raise ProviderError("bad_output", "DeepSeek жауабының пішімі сәйкес емес") from exc
