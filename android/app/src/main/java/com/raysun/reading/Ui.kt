package com.raysun.reading

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

/* ============ 通用件 ============ */

@Composable
fun SunPage(content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxSize().background(Sun).systemBarsPadding()) { content() }
}

@Composable
fun PaperPage(content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxSize().background(Paper).systemBarsPadding()) { content() }
}

@Composable
fun ThinLine(color: Color = Line) {
    Box(Modifier.fillMaxWidth().height(1.dp).background(color))
}

@Composable
fun PrimaryButton(text: String, enabled: Boolean = true, onClick: () -> Unit) {
    Box(
        Modifier
            .fillMaxWidth()
            .height(52.dp)
            .background(if (enabled) Ochre else PaperLine, RoundedCornerShape(10.dp))
            .clickable(enabled = enabled) { onClick() },
        contentAlignment = Alignment.Center
    ) {
        Text(text, fontSize = 16.sp, fontFamily = FontFamily.Serif, color = Color.White, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
fun GhostButton(text: String, enabled: Boolean = true, onClick: () -> Unit) {
    Box(
        Modifier
            .fillMaxWidth()
            .height(50.dp)
            .background(PaperCard, RoundedCornerShape(10.dp))
            .border(1.dp, Color(0xFFC9A383), RoundedCornerShape(10.dp))
            .clickable(enabled = enabled) { onClick() },
        contentAlignment = Alignment.Center
    ) {
        Text(text, fontSize = 15.sp, fontFamily = FontFamily.Serif, color = Ochre)
    }
}

/* ============ 登录 ============ */

@Composable
fun LoginScreen(onLogged: (String, String) -> Unit) {
    var user by remember { mutableStateOf("") }
    var pass by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    fun doLogin(guest: Boolean) {
        if (busy) return
        busy = true; err = null
        scope.launch {
            try {
                val j = if (guest) Api.login("guest", "x", true) else Api.login(user.trim(), pass, false)
                val r = Api.parseLogin(j)
                if (r.token.isBlank()) throw RuntimeException(j.optString("message", "登录失败：没有拿到 token"))
                onLogged(r.name.ifBlank { if (guest) "游客" else user.trim() }, r.token)
            } catch (e: Exception) {
                err = (e.message ?: "").ifBlank { e.javaClass.simpleName }
            } finally { busy = false }
        }
    }

    Column(
        Modifier.fillMaxSize().background(Paper).systemBarsPadding().padding(horizontal = 44.dp),
    ) {
        Spacer(Modifier.height(70.dp))
        Text("Raysun Reading", fontSize = 13.sp, letterSpacing = 3.sp, color = Ochre)
        Spacer(Modifier.height(12.dp))
        Text("今天學點什麼？", fontSize = 40.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.Serif, color = Ink)
        Spacer(Modifier.height(10.dp))
        Text("讀一段，勝過掃十頁。", fontSize = 15.sp, color = InkSoft)
        Spacer(Modifier.height(44.dp))

        FieldLine("账号", user) { user = it }
        Spacer(Modifier.height(18.dp))
        FieldLine("密码", pass, true) { pass = it }
        if (err != null) {
            Spacer(Modifier.height(12.dp))
            Text(err!!, fontSize = 13.sp, color = Ochre)
        }
        Spacer(Modifier.height(26.dp))
        PrimaryButton(if (busy) "登录中…" else "登录", enabled = !busy && user.isNotBlank() && pass.isNotBlank()) { doLogin(false) }
        Spacer(Modifier.height(12.dp))
        GhostButton("游客体验", enabled = !busy) { doLogin(true) }
    }
}

@Composable
private fun FieldLine(label: String, value: String, password: Boolean = false, onChange: (String) -> Unit) {
    Column {
        Text(label, fontSize = 12.sp, color = Ochre)
        Spacer(Modifier.height(6.dp))
        Box(
            Modifier
                .fillMaxWidth()
                .height(52.dp)
                .background(PaperCard, RoundedCornerShape(8.dp))
                .border(1.dp, PaperLine, RoundedCornerShape(8.dp))
                .padding(horizontal = 14.dp),
            contentAlignment = Alignment.CenterStart
        ) {
            if (password) {
                BasicTextField(
                    value = value, onValueChange = onChange,
                    singleLine = true,
                    textStyle = TextStyle(fontSize = 16.sp, color = Ink),
                    cursorBrush = SolidColor(Ochre),
                    modifier = Modifier.fillMaxWidth(),
                    decorationBox = { inner ->
                        if (value.isEmpty()) Text("", fontSize = 16.sp, color = Faint)
                        inner()
                    }
                )
                Text("•••", color = Color.Transparent)
            } else {
                BasicTextField(
                    value = value, onValueChange = onChange,
                    singleLine = true,
                    textStyle = TextStyle(fontSize = 16.sp, color = Ink),
                    cursorBrush = SolidColor(Ochre),
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }
    }
}

/* ============ 主界面（阅读 / 刷题 / 错题 / 我的）============ */

@Composable
fun MainScreen(
    cards: List<Card>,
    loadErr: String?,
    loading: Boolean,
    onOpenArticle: (String) -> Unit,
    onPractice: () -> Unit,
    onMistakes: () -> Unit,
    onAi: () -> Unit,
    onKp: () -> Unit,
    onMessages: () -> Unit,
    onAbout: () -> Unit,
    onLogout: () -> Unit,
    onReload: () -> Unit
) {
    var tab by remember { mutableStateOf(0) }
    SunPage {
        // 品牌行（照抄网页 .brand-line）
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 26.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Box(
                Modifier
                    .size(34.dp)
                    .background(CardBg, RoundedCornerShape(9.dp))
                    .border(1.dp, Color(0xFFDDD0B6), RoundedCornerShape(9.dp)),
                contentAlignment = Alignment.Center
            ) { Text("R", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Ochre) }
            Spacer(Modifier.width(10.dp))
            Text("Raysun Reading Practice", fontSize = 13.sp, color = Color(0xFF8A7A5F), letterSpacing = 1.sp)
            Spacer(Modifier.weight(1f))
            Text(
                Api.username,
                fontSize = 12.sp,
                color = Color(0xFF5B4B8A),
                modifier = Modifier
                    .background(Color(0xAAFFFFFF), RoundedCornerShape(999.dp))
                    .border(1.dp, Color(0xE6FFFFFF), RoundedCornerShape(999.dp))
                    .padding(horizontal = 14.dp, vertical = 6.dp)
            )
        }
        ThinLine()

        // 顶部标签
        Row(Modifier.fillMaxWidth().background(CardBg)) {
            listOf("阅读", "刷题", "错题", "我的").forEachIndexed { i, t ->
                Box(
                    Modifier
                        .weight(1f)
                        .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { tab = i }
                        .padding(vertical = 12.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            t,
                            fontSize = 15.sp,
                            fontFamily = FontFamily.Serif,
                            color = if (i == tab) Accent else InkSoft,
                            fontWeight = if (i == tab) FontWeight.SemiBold else FontWeight.Normal
                        )
                        Spacer(Modifier.height(7.dp))
                        Box(
                            Modifier.width(24.dp).height(2.dp)
                                .background(if (i == tab) Accent else Color.Transparent)
                        )
                    }
                }
            }
        }
        ThinLine()

        when (tab) {
            0 -> ReadTab(cards, loadErr, loading, onOpenArticle, onReload)
            1 -> PracticeTab(onPractice, onMistakes, onAi)
            2 -> MistakesTab(onMistakes, onReload)
            else -> MineTab(onKp, onAi, onMessages, onAbout, onLogout)
        }
    }
}

@Composable
private fun ReadTab(cards: List<Card>, loadErr: String?, loading: Boolean, onOpen: (String) -> Unit, onReload: () -> Unit) {
    if (loadErr != null) {
        Column(Modifier.padding(26.dp)) {
            Text("目录加载失败", fontSize = 16.sp, color = Ochre)
            Spacer(Modifier.height(6.dp))
            Text(loadErr, fontSize = 13.sp, color = InkSoft)
            Spacer(Modifier.height(16.dp))
            GhostButton("重新加载") { onReload() }
        }
        return
    }
    if (cards.isEmpty()) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(if (loading) "正在加载目录…" else "目录是空的", fontSize = 14.sp, color = InkSoft)
                if (!loading) {
                    Spacer(Modifier.height(14.dp))
                    GhostButton("重新加载") { onReload() }
                }
            }
        }
        return
    }
    Row(Modifier.fillMaxSize()) {
        // 左侧文章列表（照抄网页 .side-item）
        LazyColumn(
            Modifier.width(232.dp).fillMaxHeight().padding(start = 16.dp, top = 14.dp, end = 6.dp)
        ) {
            items(cards.size) { i ->
                val c = cards[i]
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clickable { onOpen(c.key) }
                        .padding(vertical = 7.dp, horizontal = 6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        Modifier
                            .size(34.dp)
                            .background(Accent.copy(alpha = 0.10f), RoundedCornerShape(9.dp))
                            .border(1.dp, Accent.copy(alpha = 0.25f), RoundedCornerShape(9.dp)),
                        contentAlignment = Alignment.Center
                    ) { Text(c.num, fontSize = 10.sp, color = Accent, fontWeight = FontWeight.Bold) }
                    Spacer(Modifier.width(10.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            c.title, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                            color = Color(0xFF5C5140), maxLines = 1, overflow = TextOverflow.Ellipsis
                        )
                        Text(c.cn, fontSize = 10.sp, color = InkSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
        Box(Modifier.width(1.dp).fillMaxHeight().background(Line))

    LazyVerticalGrid(
        columns = GridCells.Fixed(3),
        contentPadding = PaddingValues(26.dp),
        horizontalArrangement = Arrangement.spacedBy(18.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp)
    ) {
        items(cards) { c ->
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(CardBg, RoundedCornerShape(12.dp))
                    .border(1.dp, Accent.copy(alpha = 0.28f), RoundedCornerShape(12.dp))
                    .clickable { onOpen(c.key) }
                    .padding(horizontal = 20.dp, vertical = 22.dp)
            ) {
                Text(c.num, fontSize = 11.sp, color = Accent, letterSpacing = 1.sp)
                Spacer(Modifier.height(10.dp))
                Text(
                    c.title,
                    fontSize = 22.sp,
                    fontFamily = FontFamily.Serif,
                    fontStyle = FontStyle.Italic,
                    fontWeight = FontWeight.Medium,
                    color = Accent,
                    lineHeight = 30.sp,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis
                )
                Spacer(Modifier.height(10.dp))
                Text(c.cn, fontSize = 12.sp, color = InkSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
    }
}

@Composable
private fun PracticeTab(onPractice: () -> Unit, onMistakes: () -> Unit, onAi: () -> Unit) {
    var st by remember { mutableStateOf<Loader.Stats?>(null) }
    var diag by remember { mutableStateOf<Loader.Diag?>(null) }
    LaunchedEffect(Unit) {
        try { st = Loader.stats() } catch (_: Exception) {}
        try { diag = Loader.diagnose() } catch (_: Exception) {}
    }
    LazyColumn(contentPadding = PaddingValues(26.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        item {
            // 阶段胶囊
            Text(
                "● " + stageName(st?.stage ?: 1),
                fontSize = 12.sp,
                color = Accent,
                modifier = Modifier
                    .background(CardBg, RoundedCornerShape(999.dp))
                    .border(1.dp, PaperLine, RoundedCornerShape(999.dp))
                    .padding(horizontal = 14.dp, vertical = 7.dp)
            )
        }
        item {
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(PaperCard, RoundedCornerShape(14.dp))
                    .border(1.dp, PaperLine, RoundedCornerShape(14.dp))
                    .padding(22.dp)
            ) {
                Text("🔥 连续打卡 " + (st?.streak ?: 0) + " 天", fontSize = 12.sp, color = Ochre)
                Spacer(Modifier.height(14.dp))
                Row(verticalAlignment = Alignment.Bottom) {
                    Text("" + (st?.todayQuestions ?: 0), fontSize = 44.sp, fontWeight = FontWeight.Bold, color = Ink)
                    Spacer(Modifier.width(6.dp))
                    Text("题 · " + (st?.todayPacks ?: 0) + " 组", fontSize = 14.sp, color = InkSoft, modifier = Modifier.padding(bottom = 8.dp))
                }
                Spacer(Modifier.height(4.dp))
                Text(
                    if ((st?.todayQuestions ?: 0) == 0) "今天还没有开始，来一组 15 题" else "继续保持，今天已经完成一组",
                    fontSize = 13.sp, color = InkSoft
                )
                Spacer(Modifier.height(18.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Box(Modifier.weight(1f)) { PrimaryButton("开始下一组") { onPractice() } }
                    Box(Modifier.weight(0.55f)) { GhostButton("AI 组卷") { onPractice() } }
                }
            }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                StatCard("" + (st?.todayPacks ?: 0), "今日题组", Modifier.weight(1f))
                StatCard(st?.todayAccuracy?.let { it.toString() + "%" } ?: "—", "今日正确率", Modifier.weight(1f))
                StatCard("" + (st?.totalQuestions ?: 0), "累计题数", Modifier.weight(1f))
            }
        }
        item {
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(PaperCard, RoundedCornerShape(14.dp))
                    .border(1.dp, PaperLine, RoundedCornerShape(14.dp))
                    .padding(20.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("错题本", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Ink, modifier = Modifier.weight(1f))
                    Text("共 " + (st?.mistakeCount ?: 0) + " 道", fontSize = 12.sp, color = Faint)
                }
                Spacer(Modifier.height(14.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("⚠", fontSize = 20.sp, color = Ochre, modifier = Modifier.padding(end = 12.dp))
                    Column(Modifier.weight(1f)) {
                        Text("" + (diag?.totalMistakes ?: 0) + " 道错题", fontSize = 14.sp, color = Ink, fontWeight = FontWeight.Medium)
                        Text("" + (diag?.dueTotal ?: 0) + " 道已到复习时间", fontSize = 12.sp, color = InkSoft)
                    }
                    Text(
                        "复习 " + (diag?.dueTotal ?: 0),
                        fontSize = 12.sp, color = Ochre,
                        modifier = Modifier
                            .background(Color(0xFFF9EFE6), RoundedCornerShape(8.dp))
                            .clickable { onMistakes() }
                            .padding(horizontal = 12.dp, vertical = 7.dp)
                    )
                }
            }
        }
        item {
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(PaperCard, RoundedCornerShape(14.dp))
                    .border(1.dp, PaperLine, RoundedCornerShape(14.dp))
                    .padding(20.dp)
            ) {
                Text("近 7 天", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Ink)
                Spacer(Modifier.height(14.dp))
                val days = (st?.recentDays ?: emptyList()).reversed()
                if (days.isEmpty()) {
                    Text("还没有刷题记录", fontSize = 12.sp, color = Faint)
                } else {
                    Row(
                        Modifier.fillMaxWidth().height(110.dp),
                        verticalAlignment = Alignment.Bottom,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        days.forEach { (d, acc) ->
                            Column(
                                Modifier.weight(1f),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.Bottom
                            ) {
                                Text("" + acc + "%", fontSize = 9.sp, color = InkSoft)
                                Spacer(Modifier.height(4.dp))
                                Box(
                                    Modifier
                                        .fillMaxWidth(0.55f)
                                        .height((10 + acc * 0.7f).dp)
                                        .background(if (acc >= 60) Accent else Ochre, RoundedCornerShape(4.dp))
                                )
                                Spacer(Modifier.height(6.dp))
                                Text(d.takeLast(2), fontSize = 9.sp, color = Faint)
                            }
                        }
                    }
                }
            }
        }
        item {
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(PaperCard, RoundedCornerShape(14.dp))
                    .border(1.dp, PaperLine, RoundedCornerShape(14.dp))
                    .padding(20.dp)
            ) {
                Text("题库剩余（未做过的选择题）", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Ink)
                Spacer(Modifier.height(12.dp))
                val remain = st?.remain ?: emptyList()
                if (remain.isEmpty()) {
                    Text("暂无数据", fontSize = 12.sp, color = Faint)
                } else {
                    remain.forEach { (k, v) ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                            Text("L" + k, fontSize = 12.sp, color = Ochre, modifier = Modifier.width(36.dp))
                            Text("" + v + " 道", fontSize = 12.sp, color = InkSoft, modifier = Modifier.weight(1f))
                            Box(
                                Modifier
                                    .width((v.coerceAtMost(400) / 4).dp.coerceAtLeast(4.dp))
                                    .height(6.dp)
                                    .background(Ochre.copy(alpha = 0.35f), RoundedCornerShape(3.dp))
                                    .align(Alignment.CenterVertically)
                            )
                        }
                    }
                }
            }
        }
        item {
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(PaperCard, RoundedCornerShape(14.dp))
                    .border(1.dp, PaperLine, RoundedCornerShape(14.dp))
                    .padding(20.dp)
            ) {
                Text("薄弱考点", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Ink)
                Spacer(Modifier.height(12.dp))
                val weak = diag?.weak ?: emptyList()
                if (weak.isEmpty()) {
                    Text("暂无足够数据，先做一组题", fontSize = 12.sp, color = Faint)
                } else {
                    weak.take(3).forEach { w ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 7.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(w.sub, fontSize = 14.sp, color = Ink, modifier = Modifier.weight(1f))
                            Text("掌握 " + w.mastery + "% · " + w.level, fontSize = 12.sp, color = InkSoft)
                        }
                        Box(Modifier.fillMaxWidth().height(4.dp).background(PaperLine, RoundedCornerShape(2.dp))) {
                            Box(
                                Modifier
                                    .fillMaxWidth((w.mastery.coerceIn(2, 100)) / 100f)
                                    .height(4.dp)
                                    .background(Ochre, RoundedCornerShape(2.dp))
                            )
                        }
                        Spacer(Modifier.height(6.dp))
                    }
                }
                Spacer(Modifier.height(8.dp))
                GhostButton("去错题本") { onMistakes() }
            }
        }
        item { Spacer(Modifier.height(20.dp)) }
    }
}

@Composable
private fun StatCard(value: String, label: String, modifier: Modifier = Modifier) {
    Column(
        modifier
            .background(PaperCard, RoundedCornerShape(12.dp))
            .border(1.dp, PaperLine, RoundedCornerShape(12.dp))
            .padding(horizontal = 16.dp, vertical = 14.dp)
    ) {
        Text(value, fontSize = 24.sp, fontWeight = FontWeight.Bold, color = Ink)
        Spacer(Modifier.height(4.dp))
        Text(label, fontSize = 11.sp, color = InkSoft)
    }
}

private fun stageName(stage: Int): String = when (stage) {
    1 -> "L1 基础巩固"; 2 -> "L2 基础进阶"; 3 -> "L3 核心提升"
    4 -> "L4 强化冲刺"; else -> "L5 挑战满分"
}

@Composable
private fun MistakesTab(onMistakes: () -> Unit, onReload: () -> Unit) {
    var diag by remember { mutableStateOf<Loader.Diag?>(null) }
    LaunchedEffect(Unit) { try { diag = Loader.diagnose() } catch (_: Exception) {} }
    Column(Modifier.padding(26.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Column(
            Modifier
                .fillMaxWidth()
                .background(PaperCard, RoundedCornerShape(14.dp))
                .border(1.dp, PaperLine, RoundedCornerShape(14.dp))
                .padding(22.dp)
        ) {
            Text("错题本", fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = Ink)
            Spacer(Modifier.height(8.dp))
            Text("共 " + (diag?.totalMistakes ?: 0) + " 道 · 到期 " + (diag?.dueTotal ?: 0) + " 道", fontSize = 13.sp, color = InkSoft)
            Spacer(Modifier.height(16.dp))
            PrimaryButton("查看错题") { onMistakes() }
        }
        val weak = diag?.weak ?: emptyList()
        if (weak.isNotEmpty()) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(PaperCard, RoundedCornerShape(14.dp))
                    .border(1.dp, PaperLine, RoundedCornerShape(14.dp))
                    .padding(22.dp)
            ) {
                Text("薄弱考点", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = Ink)
                Spacer(Modifier.height(12.dp))
                weak.take(4).forEach { w ->
                    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(w.sub, fontSize = 14.sp, color = Ink, modifier = Modifier.weight(1f))
                        Text(w.level, fontSize = 11.sp, color = Ochre)
                        Spacer(Modifier.width(8.dp))
                        Text("" + w.mastery + "%", fontSize = 12.sp, color = InkSoft)
                    }
                }
            }
        }
    }
}

@Composable
private fun MineTab(onKp: () -> Unit, onAi: () -> Unit, onMessages: () -> Unit, onAbout: () -> Unit, onLogout: () -> Unit) {
    Column(Modifier.padding(26.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(
            Modifier
                .fillMaxWidth()
                .background(PaperCard, RoundedCornerShape(14.dp))
                .border(1.dp, PaperLine, RoundedCornerShape(14.dp))
                .padding(22.dp)
        ) {
            Text(Api.username, fontSize = 20.sp, fontWeight = FontWeight.SemiBold, color = Ink)
            Spacer(Modifier.height(4.dp))
            Text("账号与网页端通用", fontSize = 12.sp, color = Faint)
        }
        GhostButton("知识点卡片") { onKp() }
        GhostButton("AI 助手") { onAi() }
        GhostButton("消息") { onMessages() }
        GhostButton("关于与更新") { onAbout() }
        Spacer(Modifier.height(8.dp))
        GhostButton("退出登录") { onLogout() }
    }
}


@Composable
fun TopBar(title: String, onBack: (() -> Unit)? = null, right: @Composable RowScope.() -> Unit = {}) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        if (onBack != null) {
            Text(
                "‹", fontSize = 30.sp, color = Ochre,
                modifier = Modifier.clickable { onBack() }.padding(end = 12.dp)
            )
        }
        Text(title, fontSize = 19.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.Serif, color = Ink, modifier = Modifier.weight(1f))
        right()
    }
    ThinLine(PaperLine)
}

@Composable
fun CardBox(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier
            .fillMaxWidth()
            .background(PaperCard, RoundedCornerShape(12.dp))
            .border(1.dp, PaperLine, RoundedCornerShape(12.dp))
            .padding(18.dp)
    ) { content() }
}
