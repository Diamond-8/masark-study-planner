@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Installing it now...
  winget install --id OpenJS.NodeJS.LTS -e
  echo.
  echo Close this window, open a new one in the same folder, and type: setup
  pause
  exit /b 1
)
node scripts\setup.mjs
pause
