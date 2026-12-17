@echo off
REM One-command local start: embedded Postgres + API + worker + sample API + web
python "%~dp0scripts\dev.py" %*
