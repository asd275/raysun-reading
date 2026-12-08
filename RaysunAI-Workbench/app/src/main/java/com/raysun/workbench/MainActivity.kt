package com.raysun.workbench

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.raysun.workbench.ui.theme.RaysunTheme

/**
 * 单 Activity 单界面：已登录 → 直接进 AI 工作台；未登录 → 登录页。
 * 导航用最简单的状态切换（本项目只有两个画面，不需要 NavHost 依赖）。
 */
class MainActivity : ComponentActivity() {

    private var loggedIn by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        // 透明沉浸式状态栏/导航栏：内容绘制到系统栏后面，scrim 全部透明；
        // light 样式 = 浅色背景配深色图标（与 windowLightStatusBar=true 一致）。
        // 各页面自行用 statusBarsPadding/navigationBarsPadding 避让内容。
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT)
        )
        super.onCreate(savedInstanceState)
        loggedIn = AuthStore.token(this).isNotEmpty() && AuthStore.user(this) != null

        // 注册 App 内更新的"下载完成"广播（下载到通知栏后弹安装确认）
        UpdateManager.register(this)

        setContent {
            RaysunTheme {
                if (loggedIn) {
                    ChatScreen(
                        onLogout = { AuthStore.clear(this); loggedIn = false }
                    )
                } else {
                    LoginScreen(
                        onSuccess = {
                            loggedIn = true
                            // 登录后静默检查新版本（有新版自动弹窗，不用找链接下载）
                            AuthStore.token(this)?.takeIf { it.isNotEmpty() }
                                ?.let { UpdateManager.check(this, it) }
                        }
                    )
                }
            }
        }
        // 已登录冷启动时也检查一次更新
        val t = AuthStore.token(this)
        if (loggedIn && !t.isNullOrEmpty()) UpdateManager.check(this, t)
    }
}
