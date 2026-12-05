@echo off
if /I "%~1"=="provider" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\launch-provider-demo.ps1" -OpenBrowser
  exit /b
)
if /I "%~1"=="stop-provider" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop-provider-demo.ps1"
  exit /b
)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\launch-demo.ps1" -OpenBrowser
if errorlevel 1 (
  echo.
  echo The demo launcher reported an error. See the message above.
)
echo.
echo Keep this window available for the local launch instructions.
echo Stop only launcher-owned processes with:
echo   powershell -ExecutionPolicy Bypass -File ".\scripts\stop-demo.ps1"
pause
