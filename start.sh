#!/bin/sh
# Küi: локальный сервер (статика + API). Откройте http://localhost:5173
cd "$(dirname "$0")" || exit 1
PY=$(command -v python3 || command -v python) || { echo "Нужен Python 3.9+"; exit 1; }
echo "Küi: откройте http://localhost:5173  (остановить: Ctrl+C)"
exec "$PY" server/kui_server.py "$@"
