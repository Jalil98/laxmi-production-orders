@echo off
title LAXMI Production
cd /d "%~dp0"

rem ---- 1. Aktifkan environment conda laxmi2 ----
call conda activate laxmi2 >nul 2>&1
if errorlevel 1 (
  if exist "%USERPROFILE%\anaconda3\Scripts\activate.bat" call "%USERPROFILE%\anaconda3\Scripts\activate.bat" laxmi2
  if exist "%USERPROFILE%\miniconda3\Scripts\activate.bat" call "%USERPROFILE%\miniconda3\Scripts\activate.bat" laxmi2
)
where pg_ctl >nul 2>&1
if errorlevel 1 (
  echo [X] pg_ctl tidak ditemukan. Pastikan environment conda "laxmi2" sudah terpasang PostgreSQL.
  pause
  exit /b 1
)

rem ---- 2. Nyalakan database jika belum berjalan ----
set "PGDATA=%USERPROFILE%\pgdata"
pg_ctl -D "%PGDATA%" status >nul 2>&1
if errorlevel 1 (
  echo Menyalakan database...
  tasklist | findstr /i "postgres.exe" >nul
  if errorlevel 1 if exist "%PGDATA%\postmaster.pid" del "%PGDATA%\postmaster.pid"
  pg_ctl -D "%PGDATA%" -l "%PGDATA%\log.txt" -w start
  if errorlevel 1 (
    echo [X] Database gagal menyala. Isi log terakhir:
    powershell -NoProfile -Command "Get-Content '%PGDATA%\log.txt' -Tail 15"
    pause
    exit /b 1
  )
) else (
  echo Database sudah berjalan.
)

rem ---- 3. Jalankan aplikasi, buka browser setelah server siap ----
set "APPPORT=3000"
for /f "tokens=2 delims==" %%p in ('findstr /b /c:"PORT=" .env 2^>nul') do set "APPPORT=%%p"
start "LAXMI tunggu server" /min powershell -NoProfile -Command "$u='http://localhost:%APPPORT%/api/health'; for($i=0;$i -lt 90;$i++){ try { $r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 $u; if($r.StatusCode -eq 200){ Start-Process 'http://localhost:%APPPORT%'; exit } } catch {}; Start-Sleep -Seconds 1 }"
npm start
pause
