# Raysun Reading

面向中学英语的阅读点读 + 智能刷题产品。线上地址：<https://raysun.asia>

## 这个仓库是什么

只放**源码与文档**。音频、图片、APK、数据库备份等大文件都在腾讯云 COS / CloudBase 上，密钥与令牌不入库。

## 目录

```
frontend/          静态站点（多页 HTML，无构建步骤）
  index.html       阅读器：分句点读、单词抽屉、中英对照
  practice.html    刷题：组卷、答题、错题本、薄弱点诊断、AI 讲解
  textbook.html    教材同步：北师大版 7 册 146 篇
  ai-quiz.html     AI 检索出题
  message.html     站内信
  app.html         App 下载页
  sw.js/v.txt      版本哨兵（Service Worker 已停用）

cloudfunctions/    腾讯云 CloudBase 云函数
  login/ account/ practice/ generate/ search/ notice/
  teacher/ workbench/ createUsers/ kpgen/ websearch/

android/           原生 Android 客户端源码（Kotlin + Compose）
tools/             部署与上传脚本
docs/              文档（含云资源与部署说明）
```

## 音频/内容在哪里

**不在仓库里**。全部在腾讯云 COS 桶 `raysun-audio-1339311273`（ap-beijing）：

| 前缀 | 内容 |
|---|---|
| `content/` | 目录、文章 JSON、知识点、教材索引、版本清单 |
| `segments/` | 句子音频 `<audioId>.mp3` |
| `words/f|m/` | 单词音频（女声/男声） |
| `app/` | APK 安装包（COS 默认域名禁止分发 APK，需走自家域名） |

完整说明（含 URL 拼接方式、向量桶、CloudBase、Cloudflare）见：

- [docs/云资源与使用说明.md](docs/云资源与使用说明.md)

## 本地预览

```powershell
cd frontend
python -m http.server 8080
# 打开 http://127.0.0.1:8080/
```

本地预览时 `index.html` 会自动把内容地址指向本地 `content/`、音频指向 `../build/cos-upload/segments/`；线上则走 COS。若只需要看页面、不准备本地内容，可直接看线上站点。

## 部署

```powershell
# 官网（Cloudflare Pages）
.\tools\deploy.ps1

# 国内镜像（腾讯云静态托管）
.\tools\deploy-mirror.ps1

# 云函数（必须 zip 模式，COS 模式会假成功）
tcb fn code update practice --dir cloudfunctions\practice --deployMode zip -e <envId>
```

详细步骤、所需密钥、版本号规则见 `docs/云资源与使用说明.md`。

## 重要约定

1. 改 `frontend/` 任何文件 → **必须**把 `sw.js` 的 `VERSION` 加一（`deploy.ps1` 会同步 `v.txt`）。
2. 云函数部署只用 **zip 模式**，部署后必须验证线上行为。
3. 密钥（Cloudflare Token、COS 密钥、JWT_SECRET、keystore）不入库，由项目负责人单独提供。
4. 音频只做预置播放，不做 TTS 合成。

## 许可

私有项目，未经授权请勿分发。
