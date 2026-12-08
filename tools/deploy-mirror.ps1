# 把 frontend/ 同步到腾讯云静态托管（国内节点）
# 用法：.\tools\deploy-mirror.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$frontend = Join-Path $root 'frontend'
$env:Path = "$env:APPDATA\npm;$env:Path"
Write-Host "== 同步目录: $frontend" -ForegroundColor Cyan
& tcb.cmd hosting deploy $frontend / -e raysun-reading-d5gxx923460e3b723
Write-Host "== 完成：https://raysun-reading-d5gxx923460e3b723-1339311273.tcloudbaseapp.com/index.html" -ForegroundColor Green
