---
title: 云函数：孤儿（建议删除）
owner: 你
paths: [cloudfunctions/kpgen/**, cloudfunctions/websearch/**]
contract: [cloudfunctions/kpgen/index.js, cloudfunctions/websearch/index.js]
depends_on: []
verify: 删除前先确认：全站没有任何地方调用 kpgen / websearch（grep 前端与其它云函数）
as_of: e88f795255366baa4f870dfdf48e26d3ed7154a4ba1bd5d2546fc32878cd6bd1
as_of_date: 2026-11-06
---
## 这是什么
两个已经没用的云函数，还挂在云上。

- kpgen：生成知识点卡片，一次性任务，已跑完
- websearch：独立联网搜索，前端从没调用；真正的联网搜索在 generate 内置

## 为什么留着危险
孤儿函数会让人误以为"这里有功能"，也可能被误调用。
删之前必须先确认没人用。

## 删除前要做的
1. 在前端和所有云函数里 grep 这两个名字
2. 确认没有定时触发器
3. 备份一份代码到 docs/ 或 _cloud_pull/
