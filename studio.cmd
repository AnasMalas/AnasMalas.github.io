@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed yet.
  echo Install the current LTS version from https://nodejs.org/
  pause
  exit /b 1
)

rem node_modules is made by pnpm; npm can't read it. corepack comes with Node.
if not exist "node_modules\@11ty\eleventy\package.json" (
  echo Installing the site tools. This only happens once...
  call corepack pnpm install --frozen-lockfile --config.confirm-modules-purge=false
  if errorlevel 1 goto :failed
)

echo.
echo Starting Anas Malas Studio...
echo.
node tools\studio-server.js
goto :end

:failed
echo.
echo Studio setup failed. Use the error above to troubleshoot.
pause
exit /b 1

:end
echo.
echo Studio stopped.
pause
