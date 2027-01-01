@echo off
cd /d "%~dp0"
set "ORCA_CONTROL_PROJECTS_FILE=%~dp0tracker-projects.json"
if not exist "%ORCA_CONTROL_PROJECTS_FILE%" (
  echo Copy tracker-projects.example.json to tracker-projects.json and configure your project path.
  pause
  exit /b 1
)
echo Start Orca first. Open http://127.0.0.1:8788 and select Markdown Issues.
node server.mjs --live
pause
