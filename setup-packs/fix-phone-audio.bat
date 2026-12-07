@echo off
setlocal
cd /d "%~dp0"
title Agent Line - fix phone audio
echo Re-arms the phone so calls stay up after pickup:
echo Shizuku running, in-app call capture on, Direct telephony, earpiece unmuted.
echo Run it with NO call in progress. Keep the phone on adb (USB or wireless debugging).
echo.
if not exist sip-bridge.py (
  echo Missing sip-bridge.py in this folder. Download it from Admin - Setup guide first.
  pause
  exit /b 1
)
if not exist siprelay.key (
  echo siprelay.key is missing from this folder. Ask your technician.
  pause
  exit /b 1
)
where adb >nul 2>nul
if errorlevel 1 (
  echo adb was not found. Install Google platform-tools and add it to PATH.
  pause
  exit /b 1
)
adb start-server >nul 2>nul
if "%SIP_PASSWORD%"=="" (
  set /p SIP_PASSWORD=Enter the phone line password from your technician: 
)
python sip-bridge.py --key siprelay.key --no-update --phone-only --diag phone-check.txt %*
echo.
echo Done. Lines starting with [phone] FIX: tell you what is still wrong.
echo The full check is saved in phone-check.txt in this folder.
pause
