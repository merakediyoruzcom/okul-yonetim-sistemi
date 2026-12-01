@echo off
chcp 65001 > nul
title OkulYönetim — Çevrimdışı Okul Yönetim Sistemi
cd /d "%~dp0"

where node > nul 2>&1
if errorlevel 1 (
  echo [HATA] Node.js bulunamadi. Lutfen Node.js 22+ kurun.
  pause
  exit /b 1
)

echo Sunucu baslatiliyor: http://localhost:3456
start "" cmd /c "timeout /t 2 /nobreak > nul && start http://localhost:3456"
node server.js
pause
