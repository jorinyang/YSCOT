@echo off
setlocal
cd /d "%~dp0"
where.exe node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js 20 or newer is required.
  pause
  exit /b 1
)
node.exe tests\preview.mjs 18761 --showcase --open
if errorlevel 1 pause
