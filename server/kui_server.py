"""Küi: локальный сервер. Отдаёт фронтенд из web/ и обслуживает API:

  GET  /api/health          — состояние сервера и ИИ-провайдера
  POST /api/rival/generate  — реплика соперника (промпт собирается на сервере)
  POST /api/rival/judge     — оценка смысловой связности ответа
  POST /api/sync/push       — сохранить прогресс по ключу синхронизации
  POST /api/sync/pull       — получить прогресс по ключу

Запуск: python server/kui_server.py [--port 5173] [--host 127.0.0.1]
Только стандартная библиотека Python 3.10+; для ИИ — пакет anthropic (requirements.txt).
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, unquote

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))

from infra import RateLimiter, SyncStore, load_dotenv  # noqa: E402
import prompts  # noqa: E402
from providers import ProviderError, get_provider  # noqa: E402

WEB_ROOT = ROOT / "web"
MAX_BODY = 300 * 1024

CSP = "; ".join([
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
])

TYPES = {
    ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8",
    ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
    ".webmanifest": "application/manifest+json", ".md": "text/plain; charset=utf-8",
}

ERROR_STATUS = {
    "unavailable": HTTPStatus.SERVICE_UNAVAILABLE, "auth": HTTPStatus.BAD_GATEWAY,
    "rate_limit": HTTPStatus.TOO_MANY_REQUESTS, "refusal": HTTPStatus.UNPROCESSABLE_ENTITY,
    "bad_output": HTTPStatus.BAD_GATEWAY, "upstream": HTTPStatus.BAD_GATEWAY, "timeout": HTTPStatus.GATEWAY_TIMEOUT,
}


class App:
    """Состояние сервера; провайдер и хранилище можно подменить в тестах."""

    def __init__(self, provider=None, sync_root: Path | None = None, ai_per_minute: int = 20,
                 trust_proxy: bool | None = None, ai_daily: int | None = None):
        self.provider = provider or get_provider()
        self.sync = SyncStore(sync_root or ROOT / "data" / "sync")
        self.ai_limit = RateLimiter(ai_per_minute, ai_per_minute)
        self.sync_limit = RateLimiter(30, 30)
        # За прокси (Railway, Render, nginx) client_address — это адрес прокси, общий для всех.
        # Тогда лимит «на IP» становится одним лимитом на весь сайт. Реальный адрес берём
        # из заголовков прокси, но только если явно сказано, что прокси доверенный.
        if trust_proxy is None:
            trust_proxy = os.environ.get("KUI_TRUST_PROXY", "").strip().lower() in ("1", "true", "yes")
        self.trust_proxy = trust_proxy
        # Общий потолок запросов к модели: защищает платный ключ от выкачивания.
        if ai_daily is None:
            ai_daily = int(os.environ.get("KUI_AI_DAILY_LIMIT", "3000"))
        self.ai_daily = RateLimiter(ai_daily, ai_daily / 1440.0) if ai_daily > 0 else None


def make_handler(app: App):
    class Handler(BaseHTTPRequestHandler):
        server_version = "Kui/2.0"
        sys_version = ""
        timeout = 30  # медленный клиент не держит поток вечно

        def _client_ip(self):
            if app.trust_proxy:
                real = self.headers.get("X-Real-IP", "").strip()
                if real:
                    return real
                fwd = [x.strip() for x in self.headers.get("X-Forwarded-For", "").split(",") if x.strip()]
                if fwd:
                    return fwd[-1]  # последний адрес добавил наш прокси, его не подделать
            return self.client_address[0]

        def log_message(self, fmt, *args):  # без IP в логах
            sys.stderr.write("%s %s\n" % (self.command, fmt % args))

        # ---------- ответы ----------
        def _headers(self, status, ctype, length, extra=None):
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(length))
            self.send_header("Content-Security-Policy", CSP)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Permissions-Policy", "microphone=(self), camera=(), geolocation=()")
            self.send_header("Cross-Origin-Opener-Policy", "same-origin")
            self.send_header("Cache-Control", "no-cache")
            if app.trust_proxy and self.headers.get("X-Forwarded-Proto", "") == "https":
                self.send_header("Strict-Transport-Security", "max-age=31536000")
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()

        def _json(self, status, obj):
            data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self._headers(status, "application/json; charset=utf-8", len(data))
            self.wfile.write(data)

        def _error(self, status, code, message):
            self._json(status, {"error": {"code": code, "message": message}})

        # ---------- статика ----------
        def do_HEAD(self):
            self.do_GET(head=True)

        def do_GET(self, head=False):
            path = urlsplit(self.path).path
            if path == "/api/health":
                ok, why = app.provider.available()
                return self._json(HTTPStatus.OK, {
                    "ok": True, "version": "2.0",
                    "ai": {"available": ok, "provider": app.provider.name, "model": getattr(app.provider, "model", ""), "detail": why},
                    "sync": True,
                })
            if path.startswith("/api/"):
                return self._error(HTTPStatus.NOT_FOUND, "not_found", "Мұндай API әдісі жоқ")
            self._static(path, head)

        def _static(self, path, head):
            rel = unquote(path).lstrip("/") or "index.html"
            if rel.endswith("/"):
                rel += "index.html"
            target = (WEB_ROOT / rel).resolve()
            try:
                target.relative_to(WEB_ROOT.resolve())
            except ValueError:
                return self._error(HTTPStatus.FORBIDDEN, "forbidden", "Кіруге тыйым салынған")
            if target.is_dir():
                target = target / "index.html"
            if not target.is_file() or any(part.startswith(".") for part in target.relative_to(WEB_ROOT.resolve()).parts):
                return self._error(HTTPStatus.NOT_FOUND, "not_found", "Файл табылмады")
            ctype = TYPES.get(target.suffix.lower()) or mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            data = target.read_bytes()
            self._headers(HTTPStatus.OK, ctype, len(data))
            if not head:
                self.wfile.write(data)

        # ---------- API ----------
        def _read_json(self):
            if self.headers.get("Content-Type", "").split(";")[0].strip() != "application/json":
                raise prompts.ValidationError("Content-Type: application/json керек")
            origin = self.headers.get("Origin")
            host = self.headers.get("Host", "")
            if origin and urlsplit(origin).netloc != host:
                raise PermissionError("Басқа сайттан келген сұрау қабылданбады")
            if self._body is None:
                raise prompts.ValidationError("Сұрау денесі бос немесе тым үлкен")
            try:
                return json.loads(self._body.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                raise prompts.ValidationError("Сұрау денесі JSON емес")

        def _take_body(self):
            """Сразу дочитать тело запроса. Если ответить, не прочитав его, Windows рвёт
            соединение (WinError 10053) и клиент вместо ответа 404/429 получает ошибку."""
            self._body = None
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                length = -1
            if 0 < length <= MAX_BODY:
                self._body = self.rfile.read(length)
            elif length != 0:
                self.close_connection = True  # тело не читаем: соединение после ответа закрываем

        def do_POST(self):
            self._take_body()
            path = urlsplit(self.path).path
            routes = {
                "/api/rival/generate": self._generate,
                "/api/rival/judge": self._judge,
                "/api/sync/push": self._sync_push,
                "/api/sync/pull": self._sync_pull,
            }
            fn = routes.get(path)
            if not fn:
                return self._error(HTTPStatus.NOT_FOUND, "not_found", "Мұндай API әдісі жоқ")
            ip = self._client_ip()
            is_sync = path.startswith("/api/sync")
            limiter = app.sync_limit if is_sync else app.ai_limit
            if not limiter.allow(ip):
                return self._error(HTTPStatus.TOO_MANY_REQUESTS, "rate_limited", "Сұрау тым көп, бір минут күтіңіз")
            if not is_sync and app.ai_daily and not app.ai_daily.allow("all"):
                return self._error(HTTPStatus.TOO_MANY_REQUESTS, "rate_limited", "Бүгінгі ЖИ сұрауларының шегі бітті, кейінірек көріңіз")
            try:
                body = self._read_json()
                fn(body)
            except PermissionError as e:
                self._error(HTTPStatus.FORBIDDEN, "forbidden", str(e))
            except prompts.ValidationError as e:
                self._error(HTTPStatus.BAD_REQUEST, "bad_request", str(e))
            except ProviderError as e:
                self._error(ERROR_STATUS.get(e.kind, HTTPStatus.BAD_GATEWAY), e.kind, e.message)

        def _generate(self, body):
            p = prompts.parse_generate(body)
            raw = app.provider.generate_json(prompts.SYSTEM_RIVAL, prompts.build_generate_prompt(p), prompts.GENERATE_SCHEMA, effort="medium")
            try:
                out = prompts.clean_generate_output(raw, p["lines"])
            except ValueError as e:
                raise ProviderError("bad_output", f"Модель жауабының пішімі сәйкес емес: {e}")
            out["provider"] = app.provider.name
            out["model"] = getattr(app.provider, "model", "")
            self._json(HTTPStatus.OK, out)

        def _judge(self, body):
            p = prompts.parse_judge(body)
            raw = app.provider.generate_json(prompts.SYSTEM_JUDGE, prompts.build_judge_prompt(p), prompts.JUDGE_SCHEMA, effort="low")
            try:
                self._json(HTTPStatus.OK, prompts.clean_judge_output(raw))
            except ValueError:
                raise ProviderError("bad_output", "Модель бағасының пішімі сәйкес емес")

        def _sync_push(self, body):
            try:
                res = app.sync.put(str(body.get("key", "")), body.get("data"))
            except ValueError as e:
                raise prompts.ValidationError(str(e))
            self._json(HTTPStatus.OK, res)

        def _sync_pull(self, body):
            try:
                res = app.sync.get(str(body.get("key", "")))
            except ValueError as e:
                raise prompts.ValidationError(str(e))
            if res is None:
                return self._error(HTTPStatus.NOT_FOUND, "not_found", "Бұл кілт бойынша ештеңе сақталмаған")
            self._json(HTTPStatus.OK, res)

    return Handler


def serve(host: str, port: int, app: App | None = None) -> ThreadingHTTPServer:
    app = app or App()
    httpd = ThreadingHTTPServer((host, port), make_handler(app))
    httpd.daemon_threads = True
    return httpd


def main():
    # В консоли Windows с кодировкой cp1251 печать «ü» и казахских букв роняла сервер.
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass
    load_dotenv(ROOT / ".env")
    ap = argparse.ArgumentParser(description="Küi server")
    ap.add_argument("--host", default=os.environ.get("KUI_HOST", "127.0.0.1"))
    ap.add_argument("--port", type=int, default=int(os.environ.get("KUI_PORT", "5173")))
    a = ap.parse_args()
    app = App()
    ok, why = app.provider.available()
    httpd = serve(a.host, a.port, app)
    print(f"Küi: http://{'localhost' if a.host in ('127.0.0.1', '0.0.0.0') else a.host}:{a.port}", flush=True)
    print(f"ЖИ-қарсылас: {'қосылды (' + app.provider.name + ', ' + getattr(app.provider, 'model', '') + ')' if ok else 'қосылмаған — ' + why}")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
