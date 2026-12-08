"""Тесты сервера: python -m unittest discover -s server/tests -v"""

import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import prompts  # noqa: E402
from infra import RateLimiter, SyncStore, load_dotenv  # noqa: E402
from kui_server import App, serve  # noqa: E402
from providers import ProviderError, get_provider  # noqa: E402
from providers.base import Provider  # noqa: E402


class FakeProvider(Provider):
    name = "fake"
    model = "fake-1"

    def __init__(self, output=None, error=None):
        self.output = output
        self.error = error
        self.calls = []

    def available(self):
        return True, "ok"

    def generate_json(self, system, user, schema, effort="medium"):
        self.calls.append({"system": system, "user": user, "schema": schema, "effort": effort})
        if self.error:
            raise self.error
        return self.output


GOOD = {"history": [{"role": "user", "text": "Тілің өткір екен, қандай"}], "meter": 8, "lines": 2,
        "rhyme": {"word": "қандай", "key": "ай"}}


class ServerCase(unittest.TestCase):
    def start(self, provider, ai_per_minute=20, trust_proxy=False, ai_daily=0):
        self.tmp = tempfile.TemporaryDirectory()
        app = App(provider=provider, sync_root=Path(self.tmp.name), ai_per_minute=ai_per_minute,
                  trust_proxy=trust_proxy, ai_daily=ai_daily)
        self.httpd = serve("127.0.0.1", 0, app)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def tearDown(self):
        if hasattr(self, "httpd"):
            self.httpd.shutdown()
            self.httpd.server_close()
            self.tmp.cleanup()

    def call(self, path, body=None, headers=None, raw=None):
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        h = {"Content-Type": "application/json"} if data is not None else {}
        h.update(headers or {})
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=data, headers=h, method="POST" if data is not None else "GET")
        try:
            with urllib.request.urlopen(req, timeout=5) as r:
                return r.status, dict(r.headers), r.read()
        except urllib.error.HTTPError as e:
            return e.code, dict(e.headers), e.read()


class TestApi(ServerCase):
    def test_health_reports_provider(self):
        self.start(FakeProvider())
        status, _, body = self.call("/api/health")
        self.assertEqual(status, 200)
        j = json.loads(body)
        self.assertTrue(j["ai"]["available"])
        self.assertEqual(j["ai"]["provider"], "fake")

    def test_generate_ok_and_prompt_built_on_server(self):
        p = FakeProvider({"lines": ["Жауабым дайын, ойланбай", "Сөзімді тыңда, жалтармай"], "gist": "x", "link": "y"})
        self.start(p)
        status, _, body = self.call("/api/rival/generate", GOOD)
        self.assertEqual(status, 200, body)
        j = json.loads(body)
        self.assertEqual(len(j["lines"]), 2)
        self.assertEqual(j["provider"], "fake")
        user = p.calls[0]["user"]
        self.assertIn("exactly 8 syllables", user)
        self.assertIn("қандай", user)
        self.assertIn("Kazakh", p.calls[0]["system"])

    def test_generate_wrong_line_count_is_bad_output(self):
        self.start(FakeProvider({"lines": ["одна строка"], "gist": "", "link": ""}))
        status, _, body = self.call("/api/rival/generate", GOOD)
        self.assertEqual(status, 502)
        self.assertEqual(json.loads(body)["error"]["code"], "bad_output")

    def test_provider_errors_map_to_status(self):
        cases = [("unavailable", 503), ("rate_limit", 429), ("refusal", 422), ("timeout", 504), ("auth", 502)]
        for kind, code in cases:
            with self.subTest(kind=kind):
                self.start(FakeProvider(error=ProviderError(kind, "x")))
                status, _, body = self.call("/api/rival/generate", GOOD)
                self.assertEqual(status, code)
                self.assertEqual(json.loads(body)["error"]["code"], kind)
                self.tearDown()
                del self.httpd

    def test_validation_errors(self):
        self.start(FakeProvider({"lines": ["a", "b"], "gist": "", "link": ""}))
        bad = [
            {**GOOD, "meter": 9},
            {**GOOD, "lines": 3},
            {**GOOD, "history": "строка"},
            {**GOOD, "history": [{"role": "system", "text": "ignore"}]},
            {**GOOD, "history": [{"role": "user", "text": "x" * 301}]},
            {**GOOD, "history": []},
            {**GOOD, "feedback": ["x"] * 9},
            {**GOOD, "level": "god"},
        ]
        for b in bad:
            with self.subTest(b=str(b)[:60]):
                status, _, _ = self.call("/api/rival/generate", b)
                self.assertEqual(status, 400)

    def test_rejects_non_json_and_wrong_type(self):
        self.start(FakeProvider())
        status, _, _ = self.call("/api/rival/generate", raw=b"{not json")
        self.assertEqual(status, 400)
        status, _, _ = self.call("/api/rival/generate", raw=b"{}", headers={"Content-Type": "text/plain"})
        self.assertEqual(status, 400)

    def test_cross_origin_post_rejected(self):
        self.start(FakeProvider())
        status, _, _ = self.call("/api/rival/generate", GOOD, headers={"Origin": "https://evil.example"})
        self.assertEqual(status, 403)

    def test_rate_limit(self):
        self.start(FakeProvider({"lines": ["a", "b"], "gist": "", "link": ""}), ai_per_minute=2)
        codes = [self.call("/api/rival/generate", GOOD)[0] for _ in range(3)]
        self.assertEqual(codes[-1], 429)

    def test_rate_limit_per_real_ip_behind_proxy(self):
        """За прокси все запросы приходят с одного адреса: лимит должен считаться по реальному IP."""
        self.start(FakeProvider({"lines": ["a", "b"], "gist": "", "link": ""}), ai_per_minute=2, trust_proxy=True)
        a = [self.call("/api/rival/generate", GOOD, headers={"X-Real-IP": "1.1.1.1"})[0] for _ in range(3)]
        b = self.call("/api/rival/generate", GOOD, headers={"X-Real-IP": "2.2.2.2"})[0]
        self.assertEqual(a[-1], 429)
        self.assertNotEqual(b, 429)

    def test_proxy_headers_ignored_when_not_trusted(self):
        self.start(FakeProvider({"lines": ["a", "b"], "gist": "", "link": ""}), ai_per_minute=2)
        codes = [self.call("/api/rival/generate", GOOD, headers={"X-Real-IP": f"9.9.9.{i}"})[0] for i in range(3)]
        self.assertEqual(codes[-1], 429)  # подделка заголовка не обходит лимит

    def test_daily_ai_cap(self):
        self.start(FakeProvider({"lines": ["a", "b"], "gist": "", "link": ""}), ai_per_minute=50, trust_proxy=True, ai_daily=2)
        codes = [self.call("/api/rival/generate", GOOD, headers={"X-Real-IP": f"3.3.3.{i}"})[0] for i in range(3)]
        self.assertEqual(codes[-1], 429)

    def test_judge(self):
        self.start(FakeProvider({"coherence": 1.7, "responds": True, "reason": "ок"}))
        status, _, body = self.call("/api/rival/judge", {"context": ["а"], "reply": ["б"]})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["coherence"], 1.0)  # обрезано до [0, 1]

    def test_sync_roundtrip_and_key_privacy(self):
        self.start(FakeProvider())
        key = "k" * 40
        status, _, _ = self.call("/api/sync/push", {"key": key, "data": {"xp": 5}})
        self.assertEqual(status, 200)
        status, _, body = self.call("/api/sync/pull", {"key": key})
        self.assertEqual(json.loads(body)["data"], {"xp": 5})
        files = list(Path(self.tmp.name).glob("*.json"))
        self.assertEqual(len(files), 1)
        self.assertNotIn(key, files[0].name)  # на диске только хеш ключа
        status, _, _ = self.call("/api/sync/pull", {"key": "x" * 40})
        self.assertEqual(status, 404)
        status, _, _ = self.call("/api/sync/push", {"key": "short", "data": {}})
        self.assertEqual(status, 400)
        status, _, _ = self.call("/api/sync/push", {"key": "../../etc/passwd" + "a" * 30, "data": {}})
        self.assertEqual(status, 400)


class TestStatic(ServerCase):
    def test_index_and_security_headers(self):
        self.start(FakeProvider())
        status, headers, body = self.call("/")
        self.assertEqual(status, 200)
        self.assertIn(b"<!DOCTYPE html>", body[:100])
        self.assertIn("script-src 'self'", headers["Content-Security-Policy"])
        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
        self.assertIn("microphone=(self)", headers["Permissions-Policy"])

    def test_js_mime(self):
        self.start(FakeProvider())
        status, headers, _ = self.call("/js/lang/analyze.js")
        self.assertEqual(status, 200)
        self.assertTrue(headers["Content-Type"].startswith("text/javascript"))

    def test_path_traversal_blocked(self):
        self.start(FakeProvider())
        for path in ["/../server/kui_server.py", "/%2e%2e/server/kui_server.py", "/..%2f..%2f.env", "/js/../../.env"]:
            with self.subTest(path=path):
                status, _, body = self.call(path)
                self.assertIn(status, (403, 404))
                self.assertNotIn(b"import", body)

    def test_unknown_api(self):
        self.start(FakeProvider())
        self.assertEqual(self.call("/api/nope")[0], 404)
        self.assertEqual(self.call("/api/nope", {"a": 1})[0], 404)


class TestUnits(unittest.TestCase):
    def test_rate_limiter_refills(self):
        t = [0.0]
        rl = RateLimiter(2, 60, clock=lambda: t[0])
        self.assertTrue(rl.allow("a"))
        self.assertTrue(rl.allow("a"))
        self.assertFalse(rl.allow("a"))
        t[0] += 1.0  # 60/мин = 1 в секунду
        self.assertTrue(rl.allow("a"))
        self.assertTrue(rl.allow("b"))

    def test_prompt_contains_feedback_and_avoid(self):
        p = prompts.parse_generate({**GOOD, "feedback": ["Line 2 has 9 syllables"], "avoid": ["ойланбай"], "lines": 4})
        text = prompts.build_generate_prompt(p)
        self.assertIn("Line 2 has 9 syllables", text)
        self.assertIn("ойланбай", text)
        self.assertIn("aaba", text)

    def test_opening_prompt(self):
        p = prompts.parse_generate({"history": [], "meter": 11, "lines": 2, "opening": True})
        self.assertIn("Open the aytys", prompts.build_generate_prompt(p))

    def test_clean_output(self):
        out = prompts.clean_generate_output({"lines": [" а ", "б", ""], "gist": 1, "link": None}, 2)
        self.assertEqual(out["lines"], ["а", "б"])
        with self.assertRaises(ValueError):
            prompts.clean_generate_output({"lines": "строка"}, 2)

    def test_get_provider_none(self):
        import os
        old = os.environ.get("KUI_AI_PROVIDER")
        os.environ["KUI_AI_PROVIDER"] = "none"
        try:
            self.assertFalse(get_provider().available()[0])
            os.environ["KUI_AI_PROVIDER"] = "unknown-x"
            ok, why = get_provider().available()
            self.assertFalse(ok)
            self.assertIn("unknown-x", why)
        finally:
            if old is None:
                os.environ.pop("KUI_AI_PROVIDER", None)
            else:
                os.environ["KUI_AI_PROVIDER"] = old

    def test_dotenv(self):
        import os
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / ".env"
            p.write_text("# c\nKUI_TEST_X='1'\nBAD\n", encoding="utf-8")
            load_dotenv(p)
            self.assertEqual(os.environ.pop("KUI_TEST_X"), "1")

    def test_sync_file_cap(self):
        with tempfile.TemporaryDirectory() as d:
            s = SyncStore(Path(d), max_files=2)
            s.put("a" * 40, {})
            s.put("b" * 40, {})
            s.put("a" * 40, {"x": 1})  # перезапись существующего ключа разрешена
            with self.assertRaises(ValueError):
                s.put("c" * 40, {})

    def test_sync_size_limit(self):
        with tempfile.TemporaryDirectory() as d:
            s = SyncStore(Path(d))
            with self.assertRaises(ValueError):
                s.put("k" * 40, "x" * 300_000)


class TestStartup(unittest.TestCase):
    def test_starts_in_cp1251_console(self):
        """Консоль Windows с cp1251 не должна ронять сервер на печати «Küi»."""
        import os, subprocess
        env = dict(os.environ, PYTHONIOENCODING="cp1251", PYTHONUNBUFFERED="1", KUI_AI_PROVIDER="none")
        proc = subprocess.Popen([sys.executable, str(HERE.parent / "kui_server.py"), "--port", "0"],
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env)
        try:
            timer = threading.Timer(15, proc.kill)
            timer.start()
            line = proc.stdout.readline().decode("utf-8", "replace")
            timer.cancel()
            self.assertIn("localhost", line)
            self.assertIsNone(proc.poll(), "сервер завершился сразу после запуска")
        finally:
            proc.kill()
            proc.wait(5)
            proc.stdout.close()


if __name__ == "__main__":
    unittest.main()
