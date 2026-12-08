---
title: 教师端 / 管理后台
owner: 你
paths: [frontend/teacher.html, frontend/admin.html]
contract: [frontend/teacher.html, frontend/admin.html]
depends_on: [cf-core, msg-ui]
verify: 教师账号进 teacher.html 看班级/学生/作业；管理员进 admin.html 建账号、分班
as_of: de5f79a0e6bc6442f968c45a821e13478a41da5292f5162508be90b574a1c102
as_of_date: 2026-11-06
---
## 负责什么
教师工作台（班级、学生、作业、站内信）和管理后台（建账号、分班、改密码）。

## 不能变
- 班级主字段是 classes（数组）；className 是旧的兼容字段，只在没有 classes 时兜底
- 管理员看全部班级，教师只看自己的 classes
- 首页**故意**不放"教师后台"按钮，入口在右上角用户名

## 踩过的坑
- 管理员端曾缺未读红点绑定
- 返回按钮统一用 raysun_back_to 记忆来源页
