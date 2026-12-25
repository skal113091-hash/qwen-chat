@echo off
chcp 65001 >nul
title Qwen Chat
cd /d "%~dp0"
where py >nul 2>nul && (py -3 server.py & goto end)
if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" ("%LOCALAPPDATA%\Programs\Python\Python312\python.exe" server.py & goto end)
python server.py
:end
if errorlevel 1 pause
