package com.raysun.workbench.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// 与网页端工作台同款配色（液态玻璃蓝紫）
val Accent = Color(0xFF5B6CFF)
val Accent2 = Color(0xFF8B5BFF)
val Ink = Color(0xFF1B1F2E)
val Sub = Color(0xFF6B7394)
val UserBubble = Color(0xFF5B6CFF)

private val LightColors = lightColorScheme(
    primary = Accent,
    onPrimary = Color.White,
    secondary = Accent2,
    background = Color(0xFFF4F6FF),
    surface = Color(0xFFF4F6FF),
    onBackground = Ink,
    onSurface = Ink,
    outline = Color(0x33FFFFFF)
)

@Composable
fun RaysunTheme(content: @Composable () -> Unit) {
    // 固定浅色：全界面（消息/气泡/顶栏/预览）均为浅色硬编码（白底深字）。
    // 若跟随系统深色模式切换 background，会与硬编码文字色撞色，导致深色模式下消息不可见（v0.5.1 实测问题）。
    MaterialTheme(
        colorScheme = LightColors,
        content = content
    )
}
