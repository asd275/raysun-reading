---
title: 云函数：安卓后端 workbench
owner: 你
paths: [cloudfunctions/workbench/**, RaysunAI-Workbench/**]
contract: [cloudfunctions/workbench/index.js]
depends_on: [cf-core]
verify: 装 APK 后登录、看题、批改一轮；覆盖安装确认记录还在
as_of: 50b7efb65287efd672e6e67035ebc88bf48b97df45e87c5aa6631dfcbc5d9ff9
as_of_date: 2026-11-06
---
## 负责什么
安卓 App（Kotlin/Compose）以及它的后端 workbench 云函数。
App 里有 AI 工作台：出卷、编辑卷子、发消息、查学生、题库检索。

## 不能变
- raysun-release.keystore 是终身签名身份，丢了所有老师只能卸载重装、记录全没 → 必须另存备份
- LATEST_CODE / LATEST_NAME / LATEST_URL / LATEST_NOTE 决定 App 内更新提示，改错会推错包
- 与网页共用 users / 题库结构，字段要一致

## 当前状态
云上 workbench 有本地没有的东西：LATEST_CODE=11012106 / 1.2.0、search 工具、send_message 工具、
generate_paper 工具。本地版更长（多 496 行），但缺这些。两边已经分叉。
