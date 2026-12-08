---
title: 学生端页面
owner: 你
paths: [frontend/index.html, frontend/ai-quiz.html, frontend/practice.html, frontend/login.html, frontend/message.html, frontend/manifest.json]
contract: [frontend/index.html, frontend/ai-quiz.html, frontend/practice.html, frontend/login.html]
depends_on: [cf-core, msg-ui]
verify: 无痕窗口打开 raysun.asia/ai-quiz：登录（含游客）→ 提问一次 → 点开站内信 → 教师点右上角名字能进后台
as_of: b31a3723302f0eda1eb90f28bd2b545168b535e2c4fd445945404285ae3ab43d
as_of_date: 2026-11-06
---
## 负责什么
学生看到的网页：首页、AI 题库、每日刷题、登录页、站内信壳。
不含：消息界面实现（在 cdn/msg-ui.js），不含出题判分（在云函数）。

## 不能变
- 引用的 cdn 资源必须带 ?v= 编号；改了文件就要改编号
- 右上角名字：教师 → teacher.html，管理员 → admin.html，学生 → "我的"面板（故意这么设计，别改）
- 所有后端调用写 action:'xxx'；删/改 action 名会让功能**静默失败**（页面不报错，只是没反应）
- login.html 会调 action:'guest'（游客体验），后端必须保留这个分支

## 已知
- 故意不做：离线缓存、AI 生成题目、TTS 语音合成、真流式输出
- 学生端没有删除错题的入口（只能清空 AI 对话记录）

## 踩过的坑
- 引用版本号没改 → 用户永远看旧版
- requestIdleCallback 在部分浏览器不触发 → 初始化不跑（v108 教训）
- 平板分栏时顶栏压左栏；列表太长把上面的按钮 flex 压扁

## 怎么确认没改坏
无痕窗口：登录（账号 + 游客各一次）→ 刷题 → 站内信 → 教师入口。
