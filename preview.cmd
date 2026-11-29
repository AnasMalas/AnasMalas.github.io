@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed yet.
  echo Install the current LTS version from https://nodejs.org/
  echo Then close this window and run preview.cmd again.
  pause
  exit /b 1
)

where corepack >nul 2>nul
if errorlevel 1 (
  echo corepack was not found. Reinstall Node.js from https://nodejs.org/
  pause
  exit /b 1
)

rem node_modules is made by pnpm; npm can't read it.
if not exist "node_modules\@11ty\eleventy\package.json" (
  echo Installing the site tools. This only happens once...
  call corepack pnpm install --frozen-lockfile --config.confirm-modules-purge=false
  if errorlevel 1 goto :failed
)

echo.
echo Starting the website at http://localhost:8080 ...
echo Keep this window open while you write. Press Ctrl+C to stop.
echo.
start "" "http://localhost:8080"
call corepack pnpm run dev
goto :end

:failed
echo.
echo Setup failed. Keep this window open and use the error above to troubleshoot.
pause
exit /b 1

:end
echo.
echo Preview stopped.
pause
