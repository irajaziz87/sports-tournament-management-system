@echo off
title Sports Tournament Server
cd /d "%~dp0backend"
if not exist node_modules (
  echo Installing dependencies...
  call npm install
)
echo Starting server at http://localhost:5000  (close this window to stop it)
call npm run dev
pause
