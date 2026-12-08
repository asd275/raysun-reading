package com.raysun.reading

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

/* ===== 阅读区皮肤（照抄网页 index.html :root）===== */
val Sun        = Color(0xFFF7F3EA)
val CardBg     = Color(0xFFFFFEF9)
val Ink        = Color(0xFF332D24)
val InkSoft    = Color(0xFF6E6350)
val Line       = Color(0xFFE8DEC8)
val Accent     = Color(0xFF5F7F4E)   // 苔绿
val AccentHi   = Color(0xFF9DB48A)
val PlayingBg  = Color(0xFFE9F0E2)

/* ===== 练习区皮肤（照抄网页 practice.html）===== */
val Paper      = Color(0xFFF7F2E6)
val PaperCard  = Color(0xFFFFFDF7)
val PaperLine  = Color(0xFFE7DCC7)
val Ochre      = Color(0xFF8C4A2F)
val OchreDeep  = Color(0xFF7A3F27)
val Faint      = Color(0xFFA89B86)
val Highlight  = Color(0xFFF7E0BD)

val Serif = FontFamily.Serif

private val scheme = lightColorScheme(
    primary = Accent,
    onPrimary = Color.White,
    background = Sun,
    onBackground = Ink,
    surface = CardBg,
    onSurface = Ink,
    outline = Line
)

private val type = Typography(
    displaySmall = TextStyle(fontFamily = Serif, fontWeight = FontWeight.SemiBold, fontSize = 34.sp, color = Ink),
    headlineSmall = TextStyle(fontFamily = Serif, fontWeight = FontWeight.SemiBold, fontSize = 22.sp, color = Ink),
    titleMedium = TextStyle(fontFamily = Serif, fontWeight = FontWeight.SemiBold, fontSize = 17.sp, color = Ink),
    bodyLarge = TextStyle(fontFamily = Serif, fontSize = 19.sp, lineHeight = 32.sp, color = Ink),
    bodyMedium = TextStyle(fontFamily = Serif, fontSize = 15.sp, lineHeight = 25.sp, color = InkSoft),
    labelSmall = TextStyle(fontFamily = Serif, fontSize = 12.sp, color = Faint)
)

@Composable
fun RaysunTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = scheme, typography = type, content = content)
}
