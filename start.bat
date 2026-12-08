@echo off
chcp 65001 >nul
cd /d "%~dp0"
where python >nul 2>nul || (echo Нужен Python 3.9+: https://www.python.org/downloads/ & pause & exit /b 1)
echo Küi: откройте http://localhost:5173  (остановить: Ctrl+C)
python server\kui_server.py %*
pause
