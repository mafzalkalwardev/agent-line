@echo off
setlocal
cd /d "%~dp0"
title Agent Line laptop link
echo Agent Line laptop link — leave this window open during shop hours.
echo.
if not exist sip-bridge.py (
  echo Missing sip-bridge.py in this folder. Download it from Admin - Setup guide first.
  pause
  exit /b 1
)
if "%SIP_PASSWORD%"=="" (
  set /p SIP_PASSWORD=Enter the phone line password from your technician: 
)
if not exist siprelay.key (
  echo.
  echo NEEDS CONFIRMATION: siprelay.key was not found in this folder.
  echo Your technician must place the relay SSH key here. Downloads never include keys.
  pause
  exit /b 1
)
python sip-bridge.py --key siprelay.key
echo.
echo The link exited. If this was unexpected, ask your technician before restarting.
pause