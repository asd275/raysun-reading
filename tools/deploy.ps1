# Raysun 网站端一键发版
#   .\deploy.ps1                 → 部署 current frontend/ 并清缓存
#   .\deploy.ps1 -SkipPurge      → 只部署，不清缓存
#
# 前置：wrangler 已登录（wrangler login），.cf_token 存有 CF API Token
param([switch]$SkipPurge)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$frontend = Join-Path $root 'frontend'
$tokenFile = Join-Path $root '.cf_token'
$env:Path = "$env:APPDATA\npm;$env:Path"

Write-Host "== 发布目录: $frontend" -ForegroundColor Cyan
$files = (Get-ChildItem $frontend -Recurse -File | Measure-Object).Count
Write-Host "   文件数: $files"

# 版本哨兵：把 sw.js 的 VERSION 写进 v.txt，页面据此判断是否需要自动刷新
$swText = Get-Content (Join-Path $frontend 'sw.js') -Raw -Encoding UTF8
$m = [regex]::Match($swText, "const VERSION = '([^']+)'")
if ($m.Success) {
  Set-Content -Path (Join-Path $frontend 'v.txt') -Value $m.Groups[1].Value -NoNewline -Encoding ascii
  Write-Host "   v.txt = $($m.Groups[1].Value)"
}

Write-Host "`n== 1/2 上传到 Cloudflare Pages" -ForegroundColor Cyan
& wrangler.cmd pages deploy $frontend --project-name=raysun-reading-pages --commit-dirty=true
if ($LASTEXITCODE -ne 0) { throw "wrangler 部署失败" }

if (-not $SkipPurge) {
  Write-Host "`n== 2/2 清空边缘缓存" -ForegroundColor Cyan
  if (Test-Path $tokenFile) { $env:CF_TOKEN = (Get-Content $tokenFile -Raw).Trim() }
  & "C:\Program Files\nodejs\node.exe" (Join-Path $PSScriptRoot 'cf_purge.js')
  Remove-Item Env:\CF_TOKEN -ErrorAction SilentlyContinue
}

Write-Host "`n== 校验（网络不稳时不视为失败）==" -ForegroundColor Cyan
$ErrorActionPreference = 'Continue'
try {
  $h = & curl.exe -sS -I --max-time 20 --retry 2 "https://raysun.asia/ai-quiz" 2>$null
  if ($h) {
    ($h | Select-String -Pattern "^cache-control" | Select-Object -First 1).Line
    $sw = (& curl.exe -sS --max-time 20 --retry 2 "https://raysun.asia/sw.js" 2>$null) -join "`n"
    if ($sw) { [regex]::Match($sw, "const VERSION = '([^']+)'").Value }
  } else {
    Write-Host "  校验跳过：网络超时（部署本身已完成）" -ForegroundColor Yellow
  }
} catch {
  Write-Host "  校验跳过：$($_.Exception.Message)" -ForegroundColor Yellow
}
Write-Host "完成。" -ForegroundColor Green
