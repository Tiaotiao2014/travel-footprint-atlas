@echo off
setlocal
title Xingji - Travel Footprint Atlas
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [Xingji] Node.js was not found.
  echo Please install Node.js 20 or newer from https://nodejs.org/ and try again.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [Xingji] npm was not found. Please reinstall Node.js with npm included.
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo [Xingji] Installing dependencies for the first time...
  call npm install
  if errorlevel 1 (
    echo [Xingji] npm install failed. Check your network connection and try again.
    pause
    exit /b 1
  )
)

set "OPEN_ARG=--open"
if /i "%1"=="--no-open" set "OPEN_ARG="

echo [Xingji] Starting local server at http://127.0.0.1:5173 ...
echo [Xingji] Keep this window open while using the app. Press Ctrl+C to stop.
if defined OPEN_ARG (
  call npm run dev -- %OPEN_ARG%
) else (
  call npm run dev
)
if errorlevel 1 (
  echo.
  echo [Xingji] The server exited with an error.
  pause
)
endlocal
