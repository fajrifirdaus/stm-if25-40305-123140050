@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

where python >nul 2>nul
if %errorlevel%==0 (
  set PY=python
) else (
  where py >nul 2>nul
  if %errorlevel%==0 (
    set PY=py
  ) else (
    echo Python tidak ditemukan. Pasang Python dulu dari https://www.python.org/downloads/
    pause
    exit /b 1
  )
)

rem Cari port bebas mulai dari 8123 agar tidak bentrok dengan server lain.
set PORT=
for /l %%p in (8123,1,8140) do (
  if not defined PORT (
    netstat -ano | findstr /r /c:":%%p .*LISTENING" >nul
    if errorlevel 1 set PORT=%%p
  )
)
if not defined PORT (
  echo Tidak ada port bebas antara 8123 dan 8140.
  pause
  exit /b 1
)

echo Folder : %cd%
echo Alamat : http://localhost:%PORT%/
echo Tutup jendela ini atau tekan Ctrl+C untuk menghentikan server.
start "" "http://localhost:%PORT%/"
%PY% -m http.server %PORT% --bind 127.0.0.1
pause
