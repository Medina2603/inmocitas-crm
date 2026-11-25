@echo off
title InmoCitas CRM
echo.
echo  ====================================================
echo    InmoCitas CRM - iniciando agenda inmobiliaria
echo  ====================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo  [ERROR] Node.js no esta instalado.
  echo  Descargalo desde https://nodejs.org  ^(version 18 o superior^)
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo  Instalando dependencias por primera vez...
  echo  ^(esto puede tardar 1-2 minutos^)
  echo.
  call npm install
  if errorlevel 1 (
    echo  [ERROR] Fallo la instalacion de dependencias.
    pause
    exit /b 1
  )
)

echo  Iniciando servidor...
echo.
node server.js
pause
