---
title: 部署与版本号
owner: 你
paths: [frontend/sw.js, frontend/v.txt, frontend/_headers, frontend/_redirects, tools/**]
contract: [frontend/sw.js]
depends_on: []
verify: 部署后：无痕窗口打开 → 地址栏访问 raysun.asia/v.txt 确认版本号是新的一档
as_of: 29b893a1c62e84efa3e0ae6e1f1a73348626f2f7603ad59ab09e477344967100
as_of_date: 2026-11-06
---
## 负责什么
把网页发到 Cloudflare Pages，并管住"用户看到新版还是旧版"。
tools/deploy.ps1 会自动把版本写进 v.txt；sw.js 里 VERSION 决定缓存名（raysun-<版本>）。

## 不能变（这是全项目最容易出事的地方）
- 改 frontend/ 下任何文件 → **必须**递增 sw.js 的 VERSION
- 只改云函数 → 不用动版本号
- 缓存名规则：raysun-<版本>；另有 raysun-libs-v1 是第三方库缓存，别动
- 云函数部署只用 --deployMode zip（COS 模式会假成功）

## 踩过的坑
- 版本号没递增 → 浏览器不换缓存 → "部署了还是旧版"
- _headers 有时不生效 → 只能靠 ?v= 编号兜底
- 部署后流程：关掉所有标签页 → 无痕窗口打开一次 → 再刷新一次
