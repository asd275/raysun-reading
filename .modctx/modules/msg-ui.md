---
title: 站内信（组件 + notice 云函数）
owner: 你
paths: [frontend/cdn/msg-ui.js, cloudfunctions/notice/**]
contract: [frontend/cdn/msg-ui.js, cloudfunctions/notice/index.js]
depends_on: [cf-core]
verify: 教师发一条 → 学生 3 秒内收到 → 学生回 → 教师收到；未读数、撤回、标已读各试一次
as_of: fece8eac02a34f5b93de84c302657e635bb9cf6cf6dc510da6cb5e155d580fd3
as_of_date: 2026-11-06
---
## 负责什么
教师↔学生一对一站内信：收件箱、会话、发送、撤回、标已读、删除、按班级筛选。
前端一个自包含组件 cdn/msg-ui.js；后端 notice 云函数 + messages 集合。

## 不能变
- 学生端零入口：没有未读时页面不留痕迹
- 未读不可删，已读才可删；教师只能撤回未读
- 学生只能看自己的（studentId 必须来自 token）
- 教师只能给绑定班级的学生发，跨班应 403
- **样式暂不纸化**：你明确说过先别动消息中心，保持玻璃风格

## 已知问题
- 样式和全站纸张/赭色不搭（已知，故意没改）
- 撤回、未读、多端同步没做过完整回归

## 踩过的坑
- SDK 懒加载期间既无实时也无轮询 → 点开是死数据
- Service Worker 用 ignoreSearch 匹配缓存，把 ?v= 废掉 → 改了不生效
- 毛玻璃糊到背后工作台页面 → 看起来"脏"

## 怎么确认没改坏
教师发 → 学生秒收 → 学生回 → 教师收到 → 标已读 → 撤回未读。
