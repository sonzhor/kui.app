"""Инфраструктура сервера: загрузка .env, лимит запросов, хранилище синхронизации."""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import time
from pathlib import Path


def load_dotenv(path: Path) -> None:
    """Простой загрузчик .env: KEY=VALUE, комментарии #. Уже заданные переменные не перезаписываются."""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k, v = k.strip(), v.strip().strip('"').strip("'")
        if k and k not in os.environ:
            os.environ[k] = v


class RateLimiter:
    """Token bucket на ключ (IP + группа): capacity запросов, пополнение per_minute в минуту."""

    def __init__(self, capacity: int, per_minute: float, clock=time.monotonic):
        self.capacity = capacity
        self.rate = per_minute / 60.0
        self.clock = clock
        self.buckets: dict[str, tuple[float, float]] = {}
        self.lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = self.clock()
        with self.lock:
            tokens, last = self.buckets.get(key, (float(self.capacity), now))
            tokens = min(self.capacity, tokens + (now - last) * self.rate)
            if tokens < 1:
                self.buckets[key] = (tokens, now)
                return False
            self.buckets[key] = (tokens - 1, now)
            if len(self.buckets) > 10000:  # не даём словарю расти бесконечно
                self.buckets = {k: v for k, v in self.buckets.items() if now - v[1] < 600}
            return True


SYNC_KEY_RE = re.compile(r"^[A-Za-z0-9_-]{32,128}$")
MAX_SYNC_BYTES = 256 * 1024


class SyncStore:
    """Хранит прогресс по секретному ключу синхронизации. На диске — только sha256 ключа."""

    def __init__(self, root: Path, max_files: int | None = None):
        self.root = root
        self.lock = threading.Lock()
        # Без потолка любой может создавать новые ключи и забить диск сервера.
        self.max_files = max_files if max_files is not None else int(os.environ.get("KUI_SYNC_MAX_FILES", "5000"))

    def _path(self, key: str) -> Path:
        if not SYNC_KEY_RE.match(key or ""):
            raise ValueError("Синхрондау кілтінің пішімі қате")
        return self.root / (hashlib.sha256(key.encode()).hexdigest() + ".json")

    def put(self, key: str, data) -> dict:
        p = self._path(key)
        blob = json.dumps({"saved_at": int(time.time()), "data": data}, ensure_ascii=False)
        if len(blob.encode()) > MAX_SYNC_BYTES:
            raise ValueError("Деректер көлемі тым үлкен")
        with self.lock:
            self.root.mkdir(parents=True, exist_ok=True)
            if not p.exists() and self.max_files and sum(1 for _ in self.root.glob("*.json")) >= self.max_files:
                raise ValueError("Сервердегі орын толды, синхрондау уақытша қолжетімсіз")
            tmp = p.with_suffix(".tmp")
            tmp.write_text(blob, encoding="utf-8")
            os.replace(tmp, p)
        return {"saved_at": json.loads(blob)["saved_at"]}

    def get(self, key: str):
        p = self._path(key)
        if not p.is_file():
            return None
        return json.loads(p.read_text(encoding="utf-8"))
