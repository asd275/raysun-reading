@echo off
chcp 65001 >nul
title Raysun 预览服务器
echo.
echo   正在启动预览服务器...
echo.
cd /d "%~dp0"
start "" http://127.0.0.1:8787/_editor-frame
"C:\Program Files\nodejs\node.exe" "C:\dev\raysun\tools\serve.js"
pause
