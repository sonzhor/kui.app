@echo off
chcp 65001 >nul
cd /d "%~dp0"
python -c "import sys; sys.exit(sys.version_info < (3, 9))" >nul 2>nul
if not errorlevel 1 (
  python server\kui_server.py %*
) else (
  py -3 server\kui_server.py %*
)
if errorlevel 1 pause
