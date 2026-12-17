@echo off
setlocal
title Demo Pharmacy POS - Local Offline Server (127.0.0.1:4173)

REM Change to project root directory (parent of scripts\)
cd /d "%~dp0.."

if not exist "dist\index.html" (
  echo [ERROR] Production build not found at "dist\index.html".
  echo Please run "npm run build" once while dependencies are installed before offline launch.
  pause
  exit /b 1
)

echo ========================================================================
echo  Demo Pharmacy Management - Offline-First Local PC Server
echo  URL: http://127.0.0.1:4173/pos
echo  Port 4173 is strictly enforced to protect IndexedDB origin isolation.
echo  Do not close this window while billing on the pharmacy PC.
echo ========================================================================
echo.

REM Open the Pharmacy POS in the default browser after 2 seconds
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:4173/pos"

REM Serve prebuilt static dist/ strictly on 127.0.0.1:4173 (never silently falls back to another port)
call npm run start:local
if errorlevel 1 (
  echo.
  echo [NOTICE] Server exited. If port 4173 is already in use, Demo Pharmacy POS may already be running at:
  echo          http://127.0.0.1:4173/pos
  echo          Never switch to a different port, as browser IndexedDB data is tied to port 4173.
  pause
  exit /b 1
)
