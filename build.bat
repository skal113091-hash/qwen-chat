@echo off
rem Rebuilds QwenChat.exe and _internal in this folder. The data folder is not touched.
rem Needs Python 3.12 or newer. Close Qwen Chat first.
rem If PyInstaller is already installed globally it is used directly (no internet needed).
setlocal
set "SRC=%~dp0"
set "SRC=%SRC:~0,-1%"
set "TMPB=%TEMP%\qwen-chat-build-%RANDOM%%RANDOM%"
set "PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
echo Building QwenChat.exe. This takes a few minutes and may show nothing for a while.
echo Wait for "Done". Quit Qwen Chat from its tray icon first.
mkdir "%TMPB%" || goto fail

rem --- Find a Python that already has PyInstaller, so no download is needed ---
set "PYCMD="
if exist "%PY%" "%PY%" -m PyInstaller --version >nul 2>&1 set "PYCMD=%PY%"
if not defined PYCMD py -3 -m PyInstaller --version >nul 2>&1 && for /f "usebackq delims=" %%i in (`py -3 -c "import sys;print(sys.executable)"`) do set "PYCMD=%%i"
if defined PYCMD goto build

rem --- Otherwise make a fresh venv and install PyInstaller (needs internet) ---
if exist "%PY%" ("%PY%" -m venv "%TMPB%\venv") else (py -3 -m venv "%TMPB%\venv")
if errorlevel 1 goto fail
set "PYCMD=%TMPB%\venv\Scripts\python.exe"
"%PYCMD%" -m pip install --quiet --disable-pip-version-check pyinstaller || goto fail

:build
"%PYCMD%" -m PyInstaller --noconfirm --log-level WARN --windowed --onedir --name QwenChat --icon "%SRC%\icon.ico" --add-data "%SRC%\web;web" --distpath "%TMPB%\dist" --workpath "%TMPB%\work" --specpath "%TMPB%" "%SRC%\server.py" || goto fail
copy /y "%TMPB%\dist\QwenChat\QwenChat.exe" "%SRC%\QwenChat.exe" >nul || goto fail
robocopy "%TMPB%\dist\QwenChat\_internal" "%SRC%\_internal" /MIR /R:2 /W:1 /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 goto fail
rd /s /q "%TMPB%"
echo Done: "%SRC%\QwenChat.exe"
pause
exit /b 0
:fail
echo Build failed. If Qwen Chat is running, quit it from the tray icon and try again.
if exist "%TMPB%" rd /s /q "%TMPB%"
pause
exit /b 1