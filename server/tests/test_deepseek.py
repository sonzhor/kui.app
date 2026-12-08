"""DeepSeek transport contract without paid requests."""
import io
import json
import os
import sys
from pathlib import Path
import unittest
import threading
import tempfile
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import urlopen, Request

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from providers import get_provider
from providers.deepseek_provider import DeepSeekProvider
from providers.base import ProviderError
from prompts import GENERATE_SCHEMA
from kui_server import App, serve

class DeepSeekTests(unittest.TestCase):
    def setUp(self):
        env = patch.dict(os.environ, {"DEEPSEEK_API_KEY": "test-secret", "KUI_AI_PROVIDER": "deepseek", "KUI_MODEL": "deepseek-flash"})
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop("KUI_AI_PROVIDER")
        self.provider = get_provider()

    def complete(self, content, reason="stop"):
        packet = {"choices": [{"finish_reason": reason, "message": {"content": content}}]}
        return io.BytesIO(json.dumps(packet).encode())

    def generate(self):
        return self.provider.generate_json("system", "user", GENERATE_SCHEMA)

    @patch("providers.deepseek_provider.urlopen")
    def test_default_and_payload(self, send):
        self.assertIsInstance(self.provider, DeepSeekProvider)
        reply = {"lines": ["Өлең"], "gist": "Ой", "link": "Жауап"}
        send.return_value = self.complete(json.dumps(reply))
        self.assertEqual(self.generate(), reply)
        request = send.call_args.args[0]
        self.assertEqual(json.loads(request.data)["response_format"], {"type": "json_object"})
        self.assertEqual(request.get_header("Authorization"), "Bearer test-secret")
        self.assertNotIn(b"test-secret", request.data)

    @patch("providers.deepseek_provider.urlopen")
    def test_invalid_outputs(self, send):
        for value, reason in [(" ", "stop"), ("[]", "stop"), ("{}", "stop"), ("{}", "length")]:
            send.return_value = self.complete(value, reason)
            with self.assertRaises(ProviderError) as caught:
                self.generate()
            self.assertEqual(caught.exception.kind, "bad_output")

    @patch("providers.deepseek_provider.urlopen")
    def test_safe_errors(self, send):
        for status, kind in [(401, "auth"), (429, "rate_limit"), (503, "upstream")]:
            send.side_effect = HTTPError("https://api.deepseek.com", status, "test-secret", {}, None)
            with self.assertRaises(ProviderError) as caught:
                self.generate()
            self.assertEqual(caught.exception.kind, kind)
            self.assertNotIn("test-secret", str(caught.exception))

    @patch.dict(os.environ, {}, clear=True)
    def test_no_key(self):
        self.assertFalse(get_provider().available()[0])

    @patch("providers.deepseek_provider.urlopen")
    def test_browser_contract_and_secret(self, send):
        reply = {"lines": ["Сөз бастайын, ағайын", "Жыр бастайын, ағайын"], "gist": "Ой", "link": "Жауап"}
        judge = {"coherence": 0.9, "responds": True, "reason": "Жауап"}
        send.side_effect = [self.complete(json.dumps(reply)), self.complete(json.dumps(judge))]
        with tempfile.TemporaryDirectory() as directory:
            app = App(self.provider, sync_root=Path(directory))
            httpd = serve("127.0.0.1", 0, app)
            thread = threading.Thread(target=httpd.serve_forever, daemon=True)
            thread.start()
            try:
                base = "http://127.0.0.1:" + str(httpd.server_port)
                def fetch(path, data=None):
                    body = json.dumps(data).encode() if data is not None else None
                    request = Request(base + path, body, {"Content-Type": "application/json"})
                    with urlopen(request, timeout=5) as response:
                        result = response.read()
                    self.assertNotIn(b"test-secret", result)
                    return json.loads(result)
                self.assertEqual(fetch("/api/health")["ai"]["provider"], "deepseek")
                result = fetch("/api/rival/generate", {"opening": True, "history": [], "lines": 2, "meter": 7})
                self.assertEqual(result["lines"], reply["lines"])
                score = fetch("/api/rival/judge", {"context": ["Өлең"], "reply": reply["lines"]})
                self.assertTrue(score["responds"])
            finally:
                httpd.shutdown()
                httpd.server_close()
                thread.join()
