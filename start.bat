@echo off
title MediConnect

echo Menyiapkan data demo...
cd /d "%~dp0backend"
call npm run seed

echo Starting MediConnect...
start "Backend" cmd /k "cd /d "%~dp0backend" && npm run dev"

timeout /t 3 /nobreak >nul

start "Frontend" cmd /k "cd /d "%~dp0frontend" && npm run dev"

timeout /t 6 /nobreak >nul

start http://localhost:5173

exit
