@echo off
rem PULSEFRAME Studio: update, build and start. Double-click this file, or run it from a command window.
rem Written 2026-11-26; not yet run on Windows by anyone. If a step fails the window stays open with the message.
cd /d "%~dp0"
if exist "%~dp0.artifacts\speech\venv\Scripts\python.exe" if not defined PF_SPEECH_PYTHON set "PF_SPEECH_PYTHON=%~dp0.artifacts\speech\venv\Scripts\python.exe"
if exist "%~dp0.artifacts\speech\tts-venv\Scripts\python.exe" if not defined PF_VOICE_PYTHON set "PF_VOICE_PYTHON=%~dp0.artifacts\speech\tts-venv\Scripts\python.exe"
rem Checked before anything runs (whole-system audit 2026-12-02): Node 22.12 or newer, pnpm and ffmpeg on PATH.
where node >nul 2>nul || (echo Node.js was not found. Install it with: winget install OpenJS.NodeJS.LTS - then open a new window. & goto failed)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=12)?0:1)" || (echo Node 22.12 or newer is needed. Update it with: winget upgrade OpenJS.NodeJS.LTS & goto failed)
where pnpm >nul 2>nul || (echo pnpm was not found. Install it with: npm install -g pnpm@10.28.0 - then open a new window. & goto failed)
where ffmpeg >nul 2>nul || echo WARNING: ffmpeg was not found on PATH. Import and export need it: winget install Gyan.FFmpeg - then open a new window.
echo [1/4] git pull
rem No network (or a local change) must not stop the editor: the version already here starts.
call git pull --ff-only || echo WARNING: git pull did not succeed. Starting the version already on this computer.
echo [2/4] pnpm install
call pnpm install || goto failed
echo [3/4] pnpm build
call pnpm build || goto failed
echo [4/4] pnpm start
echo Open the "Editor (owner)" link that appears below in Chrome. Ctrl+C in this window stops the editor.
rem Restart loop (whole-system audit 2026-12-02): an unexpected stop starts the editor again, at most 3 times per window.
rem Not restarted: a clean close (exit 0), Ctrl+C (130 or 0xC000013A), a refused start such as a port in use (3, main.ts).
set "PF_RESTARTS=0"
:run
if not defined PF_OPEN_BROWSER set "PF_OPEN_BROWSER=1"
call pnpm start
set "PF_EXIT=%ERRORLEVEL%"
if "%PF_EXIT%"=="0" goto done
if "%PF_EXIT%"=="3" goto failed
if "%PF_EXIT%"=="130" goto done
if "%PF_EXIT%"=="-1073741510" goto done
set /a PF_RESTARTS+=1
if %PF_RESTARTS% GTR 3 goto failed
echo.
echo The editor stopped unexpectedly, exit code %PF_EXIT%. Starting it again in 5 seconds, attempt %PF_RESTARTS% of 3. Close this window to stop.
timeout /t 5 /nobreak >nul 2>nul || ping -n 6 127.0.0.1 >nul
rem the browser tab already open reconnects by itself: do not open another one
set "PF_OPEN_BROWSER=0"
goto run
:failed
echo.
echo A step failed. Copy everything in this window and send it.
:done
pause
