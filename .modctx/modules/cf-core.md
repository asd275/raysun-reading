---
title: 云函数：账号与题库
owner: 你
paths: [cloudfunctions/login/**, cloudfunctions/account/**, cloudfunctions/createUsers/**, cloudfunctions/practice/**, cloudfunctions/generate/**, cloudfunctions/search/**, cloudbaserc.json]
contract: [cloudfunctions/login/index.js, cloudfunctions/account/index.js, cloudfunctions/practice/index.js, cloudfunctions/generate/index.js]
depends_on: []
verify: 线上真实调一次：登录拿 token → 出一套题 → 提交看判分 → 教师端能看到该记录
as_of: 186c2ab1ad61ec306e16d3586f078253d606f91706c21300be22e599262293a0
as_of_date: 2026-11-06
---
## 负责什么
学生/教师端共用的后端：登录（含游客）、账号资料、刷题判分、AI 讲解追问、题库向量检索、批量建号。
环境：腾讯云开发，环境 ID raysun-reading。

## 不能变
- 环境变量：DEEPSEEK_API_KEY / JWT_SECRET / 其它 —— 部署时不能把已有变量冲掉
- generate 内置联网搜索（searchMode='web'）；独立的 websearch 函数**前端从没调用**，是遗留
- deploy 只用 zip 模式（COS 模式会"假成功"）
- 删 action 或改参数名 → 前端"没反应"而不是报错

## 踩过的坑
- max_tokens 太小 → 题目 JSON 被截断 → 解析失败 → 原始 JSON 当正文显示
- reasoner 模式不支持 JSON mode，只能靠容错解析
- 博查返回结构是 data.webPages.value
- 改环境变量后要重新部署才生效

## 当前状态（2026-11-06 核查）
本地与云上已**分叉**，见 docs/云函数分叉核查-20261106.md。
结论：不要用云上代码直接覆盖本地。
