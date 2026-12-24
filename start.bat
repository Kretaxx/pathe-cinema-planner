@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required to run the Pathe Cinema Planner.
  echo Install it from https://nodejs.org and then run start.bat again.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo npm was not found. Reinstall Node.js from https://nodejs.org and try again.
  pause
  exit /b 1
)

netstat -ano | findstr ":5173" | findstr "LISTENING" >nul
if not errorlevel 1 (
  echo The planner is already running at http://127.0.0.1:5173
  start "" "http://127.0.0.1:5173"
  exit /b 0
)

if not exist "node_modules\" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo npm install failed.
    pause
    exit /b 1
  )
)

echo Starting Pathe Cinema Planner at http://127.0.0.1:5173
start "" cmd /c "timeout /t 3 /nobreak >nul & start http://127.0.0.1:5173"
call npm run dev
if errorlevel 1 (
  echo The planner stopped with an error.
  pause
  exit /b 1
)
