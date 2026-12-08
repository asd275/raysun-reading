
package com.raysun.reading

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import java.io.File

data class ChatMsg(val me: Boolean, val text: String)

/* ================= AI 讲解 / 助手 ================= */
@Composable
fun AiScreen(question: QuestionCtx?, onBack: () -> Unit) {
    val scope = rememberCoroutineScope()
    var msgs by remember { mutableStateOf<List<ChatMsg>>(emptyList()) }
    var input by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        if (question != null) {
            busy = true
            try { msgs = listOf(ChatMsg(false, Loader.explain(question))) }
            catch (e: Exception) { msgs = listOf(ChatMsg(false, "讲解加载失败：" + ((e.message ?: "").ifBlank { e.javaClass.simpleName }))) }
            busy = false
        }
    }

    fun send() {
        val t = input.trim()
        if (t.isBlank() || busy) return
        input = ""
        val ctxText = if (question != null)
            "题目：" + question.stem + "\n正确答案：" + (question.answer ?: "") + "\n学生问：" + t
        else t
        msgs = msgs + ChatMsg(true, t)
        busy = true
        scope.launch {
            try { msgs = msgs + ChatMsg(false, Loader.ask(ctxText)) }
            catch (e: Exception) { msgs = msgs + ChatMsg(false, "出错了：" + ((e.message ?: "").ifBlank { e.javaClass.simpleName })) }
            busy = false
        }
    }

    PaperPage {
        TopBar(if (question != null) "AI 讲解" else "AI 老师", onBack)
        LazyColumn(
            Modifier.weight(1f),
            contentPadding = PaddingValues(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            items(msgs.size) { i ->
                val m = msgs[i]
                Row(Modifier.fillMaxWidth(), horizontalArrangement = if (m.me) Arrangement.End else Arrangement.Start) {
                    Column(
                        Modifier
                            .fillMaxWidth(if (m.me) 0.75f else 0.94f)
                            .background(if (m.me) Color(0xFFF3E7D8) else PaperCard, RoundedCornerShape(12.dp))
                            .border(1.dp, PaperLine, RoundedCornerShape(12.dp))
                            .padding(16.dp)
                    ) {
                        if (!m.me) {
                            Text("AI 老师", fontSize = 11.sp, color = Ochre, letterSpacing = 1.sp)
                            Spacer(Modifier.height(8.dp))
                        }
                        Text(
                            stripMd(m.text),
                            fontSize = 15.sp,
                            lineHeight = 26.sp,
                            fontFamily = FontFamily.Serif,
                            color = Ink
                        )
                    }
                }
            }
            if (busy) item { Text("思考中…", fontSize = 12.sp, color = Faint) }
            item { Spacer(Modifier.height(8.dp)) }
        }
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                Modifier
                    .weight(1f)
                    .height(46.dp)
                    .background(PaperCard, RoundedCornerShape(10.dp))
                    .border(1.dp, PaperLine, RoundedCornerShape(10.dp))
                    .padding(horizontal = 14.dp),
                contentAlignment = Alignment.CenterStart
            ) {
                if (input.isEmpty()) Text("还想问什么？", fontSize = 13.sp, color = Faint)
                BasicTextField(
                    value = input, onValueChange = { input = it },
                    singleLine = true,
                    textStyle = TextStyle(fontSize = 15.sp, color = Ink),
                    cursorBrush = SolidColor(Ochre),
                    modifier = Modifier.fillMaxWidth()
                )
            }
            Spacer(Modifier.width(10.dp))
            Box(
                Modifier
                    .height(46.dp)
                    .width(84.dp)
                    .background(if (input.isBlank() || busy) PaperLine else Ochre, RoundedCornerShape(10.dp))
                    .clickable(enabled = input.isNotBlank() && !busy) { send() },
                contentAlignment = Alignment.Center
            ) { Text("发送", fontSize = 15.sp, color = Color.White) }
        }
    }
}

private fun stripMd(s: String): String = s.replace("**", "").replace("`", "")

/* ================= 知识点 ================= */
@Composable
fun KpScreen(onBack: () -> Unit) {
    var list by remember { mutableStateOf<List<Loader.KpPoint>?>(null) }
    var err by remember { mutableStateOf<String?>(null) }
    var selected by remember { mutableStateOf<Loader.KpPoint?>(null) }
    LaunchedEffect(Unit) {
        try { list = Loader.knowledge() }
        catch (e: Exception) { err = (e.message ?: "").ifBlank { e.javaClass.simpleName } }
    }
    PaperPage {
        TopBar(selected?.title ?: "知识点", if (selected != null) { { selected = null } } else onBack)
        when {
            err != null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("加载失败：" + err, fontSize = 14.sp, color = Ochre)
            }
            list == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("加载中…", fontSize = 14.sp, color = InkSoft)
            }
            selected != null -> KpDetail(selected!!)
            else -> LazyColumn(
                contentPadding = PaddingValues(20.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                items(list!!.size) { i ->
                    val kp = list!![i]
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .background(PaperCard, RoundedCornerShape(12.dp))
                            .border(1.dp, PaperLine, RoundedCornerShape(12.dp))
                            .clickable { selected = kp }
                            .padding(horizontal = 16.dp, vertical = 14.dp)
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(kp.title, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Ink, modifier = Modifier.weight(1f))
                            Text(kp.level2, fontSize = 11.sp, color = Ochre)
                        }
                        if (kp.lead.isNotBlank()) {
                            Spacer(Modifier.height(5.dp))
                            Text(stripMd(kp.lead), fontSize = 12.sp, color = InkSoft, maxLines = 2)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun KpDetail(kp: Loader.KpPoint) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp)
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .background(PaperCard, RoundedCornerShape(14.dp))
                .border(1.dp, PaperLine, RoundedCornerShape(14.dp))
                .padding(20.dp)
        ) {
            Text(kp.level1 + " · " + kp.level2, fontSize = 11.sp, color = Ochre, letterSpacing = 1.sp)
            Spacer(Modifier.height(8.dp))
            Text(kp.title, fontSize = 22.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.Serif, color = Ink)
            if (kp.lead.isNotBlank()) {
                Spacer(Modifier.height(10.dp))
                Text(stripMd(kp.lead), fontSize = 15.sp, lineHeight = 26.sp, color = Ink)
            }
        }

        if (kp.structure.isNotEmpty()) {
            KpSection("结构") {
                kp.structure.forEachIndexed { i, s ->
                    Row(Modifier.padding(vertical = 4.dp)) {
                        Text("" + (i + 1) + ".", fontSize = 13.sp, color = Ochre, modifier = Modifier.width(22.dp))
                        Text(stripMd(s), fontSize = 14.sp, lineHeight = 24.sp, color = Ink, modifier = Modifier.weight(1f))
                    }
                }
            }
        }

        if (kp.points.isNotEmpty()) {
            KpSection("要点") {
                kp.points.forEach { (h, b) ->
                    Column(Modifier.padding(vertical = 6.dp)) {
                        Text(stripMd(h), fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = OchreDeep)
                        Spacer(Modifier.height(4.dp))
                        Text(stripMd(b), fontSize = 14.sp, lineHeight = 24.sp, color = InkSoft)
                    }
                }
            }
        }

        if (kp.examples.isNotEmpty()) {
            KpSection("例句") {
                kp.examples.forEach { (en, zh, note) ->
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .padding(vertical = 5.dp)
                            .background(Color(0xFFFBF6EC), RoundedCornerShape(8.dp))
                            .padding(12.dp)
                    ) {
                        Text(stripMd(en), fontSize = 14.5.sp, lineHeight = 24.sp, fontFamily = FontFamily.Serif, color = Ink)
                        if (zh.isNotBlank()) {
                            Spacer(Modifier.height(4.dp))
                            Text(stripMd(zh), fontSize = 12.5.sp, color = InkSoft)
                        }
                        if (note.isNotBlank()) {
                            Spacer(Modifier.height(4.dp))
                            Text(stripMd(note), fontSize = 12.sp, color = Ochre)
                        }
                    }
                }
            }
        }

        if (kp.traps.isNotEmpty()) {
            KpSection("易错") {
                kp.traps.forEach { t ->
                    Row(Modifier.padding(vertical = 4.dp)) {
                        Text("·", fontSize = 14.sp, color = Ochre, modifier = Modifier.width(16.dp))
                        Text(stripMd(t), fontSize = 14.sp, lineHeight = 23.sp, color = Ink, modifier = Modifier.weight(1f))
                    }
                }
            }
        }

        if (kp.check.isNotEmpty()) {
            KpSection("自检") {
                kp.check.forEach { c ->
                    Row(Modifier.padding(vertical = 4.dp)) {
                        Text("□", fontSize = 13.sp, color = InkSoft, modifier = Modifier.width(20.dp))
                        Text(stripMd(c), fontSize = 14.sp, lineHeight = 23.sp, color = InkSoft, modifier = Modifier.weight(1f))
                    }
                }
            }
        }

        if (kp.related.isNotEmpty()) {
            KpSection("相关") {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    kp.related.take(3).forEach { r ->
                        Text(
                            r,
                            fontSize = 11.5.sp,
                            color = Ochre,
                            modifier = Modifier
                                .background(Color(0xFFF9EFE6), RoundedCornerShape(999.dp))
                                .padding(horizontal = 10.dp, vertical = 4.dp)
                        )
                    }
                }
            }
        }
        Spacer(Modifier.height(30.dp))
    }
}

@Composable
private fun KpSection(title: String, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 16.dp)) {
        Text(title, fontSize = 12.sp, color = Ochre, letterSpacing = 2.sp)
        Spacer(Modifier.height(8.dp))
        Column(
            Modifier
                .fillMaxWidth()
                .background(PaperCard, RoundedCornerShape(12.dp))
                .border(1.dp, PaperLine, RoundedCornerShape(12.dp))
                .padding(16.dp)
        ) { content() }
    }
}

/* ================= 消息 ================= */
@Composable
fun MessagesScreen(onBack: () -> Unit) {
    var list by remember { mutableStateOf<List<Loader.Msg>?>(null) }
    var err by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) {
        try { list = Loader.messages() }
        catch (e: Exception) { err = (e.message ?: "").ifBlank { e.javaClass.simpleName } }
    }
    PaperPage {
        TopBar("消息", onBack) {
            Text("" + (list?.size ?: 0) + " 条", fontSize = 12.sp, color = Faint)
        }
        when {
            err != null -> Column(Modifier.padding(24.dp)) {
                Text("消息加载失败", fontSize = 15.sp, color = Ochre)
                Spacer(Modifier.height(6.dp))
                Text(err!!, fontSize = 12.sp, color = InkSoft)
            }
            list == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("加载中…", fontSize = 14.sp, color = InkSoft)
            }
            list!!.isEmpty() -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("还没有消息", fontSize = 14.sp, color = InkSoft)
            }
            else -> LazyColumn(
                contentPadding = PaddingValues(20.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                items(list!!.size) { i ->
                    val m = list!![i]
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .background(PaperCard, RoundedCornerShape(12.dp))
                            .border(1.dp, PaperLine, RoundedCornerShape(12.dp))
                            .padding(16.dp)
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            if (m.unread) {
                                Box(Modifier.size(6.dp).background(Ochre, CircleShape))
                                Spacer(Modifier.width(8.dp))
                            }
                            Text(m.title, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Ink, modifier = Modifier.weight(1f))
                            Text(m.time, fontSize = 11.sp, color = Faint)
                        }
                        Spacer(Modifier.height(6.dp))
                        Text(stripMd(m.content), fontSize = 14.sp, lineHeight = 23.sp, color = InkSoft)
                        if (m.from.isNotBlank()) {
                            Spacer(Modifier.height(6.dp))
                            Text("来自 " + m.from, fontSize = 11.sp, color = Faint)
                        }
                    }
                }
            }
        }
    }
}

/* ================= 关于与更新 ================= */
@Composable
fun AboutScreen(onBack: () -> Unit) {
    val ctx = LocalContext.current
    var info by remember { mutableStateOf<UpdateInfo?>(null) }
    var msg by remember { mutableStateOf<String?>(null) }
    var crash by remember { mutableStateOf<String?>(null) }

    PaperPage {
        TopBar("关于与更新", onBack)
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            CardBox {
                Text("Raysun 阅读", fontSize = 20.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.Serif, color = Ink)
                Spacer(Modifier.height(6.dp))
                Text("当前版本 " + BuildConfig.VERSION_NAME + "（" + BuildConfig.VERSION_CODE + "）", fontSize = 13.sp, color = InkSoft)
                Spacer(Modifier.height(4.dp))
                Text("账号：" + Api.username, fontSize = 13.sp, color = InkSoft)
            }
            PrimaryButton("检查更新") {
                msg = "检查中…"
                Thread {
                    val r = Update.check()
                    info = r
                    msg = if (r == null) "已是最新版本" else "发现新版本 " + r.versionName
                }.start()
            }
            if (info != null) {
                CardBox {
                    Text("新版本 " + info!!.versionName, fontSize = 15.sp, color = Ochre)
                    Spacer(Modifier.height(4.dp))
                    Text(info!!.notes.ifBlank { "包含改进与修复" }, fontSize = 13.sp, color = InkSoft)
                    Spacer(Modifier.height(10.dp))
                    PrimaryButton("下载并安装") {
                        if (!Update.canInstall(ctx)) {
                            msg = "请先在系统设置里允许安装未知应用"
                        } else {
                            Update.download(ctx, info!!)
                            msg = "已开始下载，完成后点「立即安装」"
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    GhostButton("立即安装") {
                        try { Update.install(ctx) } catch (e: Exception) { msg = "安装失败：" + e.message }
                    }
                }
            }
            if (msg != null) Text(msg!!, fontSize = 13.sp, color = Ochre)
            Spacer(Modifier.height(6.dp))
            GhostButton("查看崩溃日志") {
                crash = try {
                    val f = File(ctx.filesDir, "crash.log")
                    if (f.exists()) f.readText().takeLast(1500) else "没有崩溃记录"
                } catch (e: Exception) { "读取失败" }
            }
            if (crash != null) CardBox { Text(crash!!, fontSize = 11.sp, color = InkSoft) }
            Spacer(Modifier.height(20.dp))
        }
    }
}
