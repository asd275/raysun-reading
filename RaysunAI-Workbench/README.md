# Raysun AI 工作台 · 原生安卓 App（v0.2）

单界面原生 App：**登录页 + AI 工作台对话**。后端全部复用现有 TCB 云函数（login / workbench / notice），零改动。

## 技术栈
- Kotlin 2.0 + Jetpack Compose（Material 3）
- 网络：OkHttp + org.json
- 存储：SharedPreferences（登录态 + 对话历史，网页版 localStorage 的对应物）
- minSdk 24 / targetSdk 34 / compileSdk 34

## 怎么用（安卓 Studio 打开）
1. 电脑装 [Android Studio](https://developer.android.com/studio)（建议最新稳定版，自带 JDK/Gradle）。
2. `File → Open` 选择本项目根目录 `RaysunAI-Workbench`，等待 Gradle 同步完成（首次会下载依赖，需要网络）。
3. 手机开 USB 调试连电脑，或直接点绿色 ▶ 装到模拟器。
4. 登录：教师/管理员账号（与网页版同一套账号）。

## 已实现功能（与网页版 v141/v142 对齐）
| 功能 | 说明 |
|---|---|
| 登录页 | 账号密码登录，JWT 存本地，记住登录态 |
| 对话 | 纯气泡无头像（assistant 左 / user 右），玻璃质感（白边+阴影+半透明） |
| 打字机 | 逐字输出回复（原生端比网页端更顺滑） |
| 工具链 | "正在检索题库并组卷…" 状态条 → 结果卡片 |
| 试卷卡片 | 出卷结果内嵌展示 + **下载 Word（系统保存对话框）** + 复制全文 |
| 发消息 | 结果卡片显示"已发送给XX" + 撤回按钮 |
| 学生档案 | 班级 / 薄弱项展示 |
| 用量面板（管理员） | 余额 + Prompt/Completion/总Token/调用次数 + 按功能/模型分布条（底部弹层） |
| 历史记忆 | 对话记录本地持久化，重开 App 自动恢复 |

## 工程结构
```
RaysunAI-Workbench/
├── settings.gradle.kts / build.gradle.kts / gradle.properties
├── gradle/libs.versions.toml        # 依赖版本目录
└── app/src/main/
    ├── AndroidManifest.xml
    ├── res/values/                  # strings / themes
    ├── res/mipmap-*/                # 启动图标（蓝紫太阳）
    └── java/com/raysun/workbench/
        ├── MainActivity.kt          # 单 Activity：登录态判断 + 页面切换
        ├── Api.kt                   # OkHttp 封装（login/chat/withdraw/balance/usage）
        ├── AuthStore.kt             # 登录态 + 历史持久化
        ├── Models.kt                # 与后端 JSON 对齐的数据模型
        └── ui/
            ├── theme/Theme.kt       # 工作台蓝紫主题
            ├── LoginScreen.kt       # 登录页
            └── ChatScreen.kt        # AI 工作台对话界面（打字机/工具卡片/用量面板/Word下载）
```

## 下一步可扩展（按优先级）
1. **真流式**：后端加 SSE 中转（TCB 云函数不支持，需自建小服务器），Compose 端换流式渲染。
2. **推送通知**：接 FCM/厂商通道，学生回复时老师手机弹通知。
3. **消息列表**：App 内直接看学生回复（现为网页版消息页）。
4. **上架**：APK 直装即可；国内应用商店需软著/备案，暂不涉及。

## 构建产物
- `./gradlew assembleDebug` → `app/build/outputs/apk/debug/app-debug.apk`
- 正式签名 APK（release）：配好 keystore 后 `./gradlew assembleRelease`
