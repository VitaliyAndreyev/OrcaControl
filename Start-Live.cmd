@echo off
cd /d "%~dp0"
echo Use an approved test workspace; verify Orca permissions before starting.
echo Open http://127.0.0.1:8788 in your browser.
node server.mjs --live
pause
