package com.raysun.reading

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.ClickableText
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val Kicker = Color(0xFFA8846A)

@Composable
fun ReaderScreen(key: String, onBack: () -> Unit) {
    var art by remember { mutableStateOf<Article?>(null) }
    var err by remember { mutableStateOf<String?>(null) }
    var playing by remember { mutableStateOf<String?>(null) }
    var showCn by remember { mutableStateOf(true) }
    var word by remember { mutableStateOf<WordSpan?>(null) }

    LaunchedEffect(key) {
        try { art = Loader.article(key) } catch (e: Exception) {
            err = (e.message ?: "").ifBlank { e.javaClass.simpleName }
        }
    }
    DisposableEffect(Unit) { onDispose { Audio.stop() } }

    Column(Modifier.fillMaxSize().background(Sun).systemBarsPadding()) {
        // 顶部：返回 + 编号 + 中文开关
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text("‹", fontSize = 30.sp, color = Accent, modifier = Modifier.clickable { onBack() }.padding(end = 10.dp))
            Text(
                key.uppercase(),
                fontSize = 12.sp,
                letterSpacing = 2.sp,
                color = Accent,
                modifier = Modifier.weight(1f)
            )
            Text(
                if (showCn) "中英对照" else "仅英文",
                fontSize = 12.sp,
                color = Accent,
                modifier = Modifier
                    .border(1.dp, Line, RoundedCornerShape(999.dp))
                    .clickable { showCn = !showCn }
                    .padding(horizontal = 12.dp, vertical = 5.dp)
            )
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Line))

        when {
            err != null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("文章加载失败", color = Ochre, fontSize = 15.sp)
                    Spacer(Modifier.height(6.dp))
                    Text(err!!, color = InkSoft, fontSize = 12.sp)
                }
            }
            art == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("正在加载…", color = Faint, fontSize = 14.sp)
            }
            else -> {
                val a = art!!
                LazyColumn(
                    contentPadding = PaddingValues(horizontal = 24.dp, vertical = 20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    item {
                        Column(
                            Modifier
                                .widthIn(max = 780.dp)
                                .fillMaxWidth()
                                .background(CardBg, RoundedCornerShape(14.dp))
                                .border(1.dp, Accent.copy(alpha = 0.20f), RoundedCornerShape(14.dp))
                                .padding(horizontal = 30.dp, vertical = 30.dp)
                        ) {
                            // 标题区
                            Text(
                                a.kicker.uppercase(),
                                fontSize = 11.sp,
                                letterSpacing = 3.sp,
                                color = Kicker
                            )
                            Spacer(Modifier.height(10.dp))
                            Text(
                                a.title,
                                fontSize = 27.sp,
                                fontWeight = FontWeight.SemiBold,
                                fontFamily = FontFamily.Serif,
                                color = Ink,
                                lineHeight = 36.sp
                            )
                            if (a.cnTitle.isNotBlank()) {
                                Spacer(Modifier.height(8.dp))
                                Text(a.cnTitle, fontSize = 15.sp, color = InkSoft)
                            }
                            Spacer(Modifier.height(14.dp))
                            // 词频图例
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                LegendDot(Color(0xFFC96A4E), "高频词")
                                Spacer(Modifier.width(14.dp))
                                LegendDot(Color(0xFF5B86B8), "中频词")
                                Spacer(Modifier.width(14.dp))
                                LegendDot(Color(0xFF8B6DA8), "低频词")
                                Spacer(Modifier.width(14.dp))
                                LegendDot(Color(0xFF5E9A68), "简单词")
                            }
                            Spacer(Modifier.height(18.dp))
                            Box(Modifier.fillMaxWidth().height(1.dp).background(Line))

                            // 正文：逐段（英句 + 中文对照）
                            a.paras.forEachIndexed { idx, p ->
                                if (idx > 0) {
                                    Spacer(Modifier.height(18.dp))
                                    Box(Modifier.fillMaxWidth().height(1.dp).background(Line.copy(alpha = 0.45f)))
                                }
                                Spacer(Modifier.height(16.dp))
                                Row(verticalAlignment = Alignment.Top) {
                                    if (p.num != null) {
                                        Text(
                                            p.num,
                                            fontSize = 11.sp,
                                            color = InkSoft,
                                            modifier = Modifier.padding(end = 8.dp, top = 8.dp)
                                        )
                                    }
                                    Column(Modifier.weight(1f)) {
                                        // 英文：句子内联，可点句/点词
                                        val text = remember(p, playing) { buildPara(p, playing) }
                                        ClickableText(
                                            text = text,
                                            style = MaterialTheme.typography.bodyLarge.copy(
                                                fontFamily = FontFamily.Serif,
                                                fontSize = 19.sp,
                                                lineHeight = 32.sp,
                                                color = Ink
                                            ),
                                            onClick = { offset ->
                                                val w = text.getStringAnnotations("w", offset, offset).firstOrNull()
                                                if (w != null) {
                                                    val parts = w.item.split("\u0001")
                                                    val wordText = parts.getOrElse(0) { "" }
                                                    val ph = parts.getOrElse(1) { "" }
                                                    val mn = parts.getOrElse(2) { "" }
                                                    word = WordSpan(wordText, wordText, ph, mn)
                                                    Audio.play("w_" + wordText, Api.wordUrl(wordText), { playing = "w_" + wordText }) { playing = null }
                                                } else {
                                                    val s = text.getStringAnnotations("s", offset, offset).firstOrNull()
                                                    if (s != null) {
                                                        val id = s.item
                                                        Audio.play(id, Api.segmentUrl(id), { playing = id }) { playing = null }
                                                    }
                                                }
                                            }
                                        )
                                        if (showCn && p.cn.isNotBlank()) {
                                            Spacer(Modifier.height(6.dp))
                                            Text(
                                                p.cn,
                                                fontFamily = FontFamily.Serif,
                                                fontSize = 16.sp,
                                                lineHeight = 30.sp,
                                                color = InkSoft
                                            )
                                        }
                                    }
                                }
                            }
                            Spacer(Modifier.height(10.dp))
                        }
                    }
                    item { Spacer(Modifier.height(30.dp)) }
                }
            }
        }
    }

    if (word != null) {
        val w0 = word!!
        AlertDialog(
            onDismissRequest = { word = null },
            containerColor = PaperCard,
            shape = RoundedCornerShape(14.dp),
            confirmButton = {
                TextButton(onClick = { word = null }) { Text("知道了", color = Ochre) }
            },
            title = {
                Column {
                    Text(w0.word ?: "", fontSize = 22.sp, fontFamily = FontFamily.Serif, color = Ink)
                    if (!w0.phonetic.isNullOrBlank()) {
                        Spacer(Modifier.height(4.dp))
                        Text(w0.phonetic!!, fontSize = 14.sp, color = Ochre, fontStyle = FontStyle.Italic)
                    }
                }
            },
            text = {
                Text(w0.meaning ?: "（暂无释义）", fontSize = 15.sp, lineHeight = 24.sp, color = InkSoft)
            }
        )
    }
}

@Composable
private fun LegendDot(color: Color, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.width(6.dp).height(6.dp).background(color, RoundedCornerShape(3.dp)))
        Spacer(Modifier.width(5.dp))
        Text(label, fontSize = 11.sp, color = InkSoft)
    }
}

/* 把一段英文拼成一个可点击的 AnnotatedString：
   句子 -> "s" 注解（音频 id）；单词 -> "w" 注解（词|音标|释义） */
private fun buildPara(p: Para, playing: String?): AnnotatedString = buildAnnotatedString {
    p.segments.forEach { seg ->
        val isPlaying = seg.audioId != null && seg.audioId == playing
        pushStringAnnotation("s", seg.audioId ?: "")
        withStyle(
            SpanStyle(
                background = if (isPlaying) PlayingBg else Color.Transparent
            )
        ) {
            seg.spans.forEach { ws ->
                if (ws.word != null) {
                    pushStringAnnotation("w", ws.word + "\u0001" + (ws.phonetic ?: "") + "\u0001" + (ws.meaning ?: ""))
                    withStyle(
                        SpanStyle(
                            color = Ink,
                            textDecoration = TextDecoration.Underline
                        )
                    ) { append(ws.text) }
                    pop()
                } else {
                    append(ws.text)
                }
            }
        }
        pop()
        append(" ")
    }
}
