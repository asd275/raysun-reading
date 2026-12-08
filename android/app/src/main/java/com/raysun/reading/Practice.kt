
package com.raysun.reading

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

@Composable
fun PracticeScreen(onBack: () -> Unit, onAskAi: (QuestionCtx) -> Unit) {
    val scope = rememberCoroutineScope()
    var pack by remember { mutableStateOf<Loader.Pack?>(null) }
    var answers = remember { mutableStateMapOf<String, String>() }
    var err by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(true) }
    var result by remember { mutableStateOf<Loader.SubmitResult?>(null) }

    fun load() {
        busy = true; err = null; result = null; answers.clear()
        scope.launch {
            try { pack = Loader.pack() } catch (e: Exception) { err = (e.message ?: "").ifBlank { e.javaClass.simpleName } }
            busy = false
        }
    }
    LaunchedEffect(Unit) { load() }

    PaperPage {
        TopBar("每日刷题", onBack) {
            Text(Api.username, fontSize = 12.sp, color = Faint)
        }
        when {
            busy -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("正在组卷…", fontSize = 14.sp, color = InkSoft)
            }
            err != null -> Column(Modifier.padding(24.dp)) {
                Text("组卷失败", fontSize = 16.sp, color = Ochre)
                Spacer(Modifier.height(6.dp))
                Text(err!!, fontSize = 13.sp, color = InkSoft)
                Spacer(Modifier.height(16.dp))
                GhostButton("重试") { load() }
            }
            result != null -> Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                CardBox {
                    Text("本组完成", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, fontFamily = FontFamily.Serif, color = Ink)
                    Spacer(Modifier.height(10.dp))
                    Row {
                        ResultNum("" + result!!.right, "答对")
                        Spacer(Modifier.width(22.dp))
                        ResultNum("" + result!!.wrong, "答错")
                        Spacer(Modifier.width(22.dp))
                        ResultNum("" + result!!.remain, "错题本")
                    }
                }
                PrimaryButton("再来一组") { load() }
                GhostButton("返回") { onBack() }
            }
            pack != null -> {
                val p = pack!!
                Box(Modifier.fillMaxSize()) {
                    LazyColumn(
                        contentPadding = PaddingValues(start = 24.dp, end = 24.dp, top = 16.dp, bottom = 110.dp),
                        verticalArrangement = Arrangement.spacedBy(14.dp)
                    ) {
                        items(p.questions.size) { i ->
                            val q = p.questions[i]
                            Column(
                                Modifier
                                    .fillMaxWidth()
                                    .background(PaperCard, RoundedCornerShape(14.dp))
                                    .border(1.dp, PaperLine, RoundedCornerShape(14.dp))
                                    .padding(20.dp)
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Text(
                                        "第 " + (i + 1) + " 题",
                                        fontSize = 12.sp,
                                        color = Ochre,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                    if (q.category.isNotBlank()) {
                                        Spacer(Modifier.width(10.dp))
                                        Text(
                                            q.category,
                                            fontSize = 11.sp,
                                            color = InkSoft,
                                            modifier = Modifier
                                                .background(Color(0xFFF3EADF), RoundedCornerShape(999.dp))
                                                .padding(horizontal = 9.dp, vertical = 3.dp)
                                        )
                                    }
                                }
                                Spacer(Modifier.height(12.dp))
                                Text(
                                    q.stem,
                                    fontSize = 17.sp,
                                    lineHeight = 29.sp,
                                    fontFamily = FontFamily.Serif,
                                    color = Ink
                                )
                                Spacer(Modifier.height(14.dp))
                                q.options.forEachIndexed { k, opt ->
                                    val letter = ('A' + k).toString()
                                    val chosen = answers[q.id] == letter
                                    Row(
                                        Modifier
                                            .fillMaxWidth()
                                            .padding(vertical = 5.dp)
                                            .background(if (chosen) Color(0xFFF9EFE6) else PaperCard, RoundedCornerShape(10.dp))
                                            .border(1.dp, if (chosen) Ochre else PaperLine, RoundedCornerShape(10.dp))
                                            .clickable { answers[q.id] = letter }
                                            .padding(horizontal = 14.dp, vertical = 11.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Box(
                                            Modifier
                                                .size(24.dp)
                                                .background(if (chosen) Ochre else Color(0xFFF3EADF), CircleShape),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            Text(
                                                letter,
                                                fontSize = 12.sp,
                                                color = if (chosen) Color.White else Ochre,
                                                fontWeight = FontWeight.SemiBold
                                            )
                                        }
                                        Spacer(Modifier.width(12.dp))
                                        Text(opt, fontSize = 15.sp, lineHeight = 24.sp, color = Ink, modifier = Modifier.weight(1f))
                                    }
                                }
                                Spacer(Modifier.height(8.dp))
                                Text(
                                    "问 AI 这道题",
                                    fontSize = 12.sp,
                                    color = Ochre,
                                    modifier = Modifier.clickable {
                                        onAskAi(QuestionCtx(q.id, q.stem, q.options, null, null))
                                    }
                                )
                            }
                        }
                    }
                    // 底部提交条
                    Row(
                        Modifier
                            .align(Alignment.BottomCenter)
                            .fillMaxWidth()
                            .background(CardBg)
                            .padding(horizontal = 24.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("已答 " + answers.size + " / " + p.questions.size, fontSize = 13.sp, color = InkSoft, modifier = Modifier.weight(1f))
                        Box(Modifier.width(160.dp)) {
                            PrimaryButton("提交", enabled = answers.isNotEmpty() && !busy) {
                                scope.launch {
                                    busy = true
                                    try { result = Loader.submit(p.packId, answers) }
                                    catch (e: Exception) { err = (e.message ?: "").ifBlank { e.javaClass.simpleName } }
                                    busy = false
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ResultNum(value: String, label: String) {
    Column {
        Text(value, fontSize = 26.sp, fontWeight = FontWeight.Bold, color = Ink)
        Text(label, fontSize = 11.sp, color = InkSoft)
    }
}

@Composable
fun MistakesScreen(onBack: () -> Unit, onAskAi: (QuestionCtx) -> Unit) {
    var list by remember { mutableStateOf<List<Loader.Mistake>?>(null) }
    var err by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(Unit) {
        try { list = Loader.mistakes() } catch (e: Exception) { err = (e.message ?: "").ifBlank { e.javaClass.simpleName } }
    }
    PaperPage {
        TopBar("错题本", onBack) {
            Text("共 " + (list?.size ?: 0) + " 道", fontSize = 12.sp, color = Faint)
        }
        when {
            err != null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("加载失败：" + err, fontSize = 14.sp, color = Ochre)
            }
            list == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("加载中…", fontSize = 14.sp, color = InkSoft)
            }
            else -> LazyColumn(
                contentPadding = PaddingValues(24.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                items(list!!.size) { i ->
                    val m = list!![i]
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .background(PaperCard, RoundedCornerShape(14.dp))
                            .border(1.dp, PaperLine, RoundedCornerShape(14.dp))
                            .padding(20.dp)
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                m.sub,
                                fontSize = 11.sp,
                                color = Ochre,
                                modifier = Modifier
                                    .background(Color(0xFFF9EFE6), RoundedCornerShape(999.dp))
                                    .padding(horizontal = 9.dp, vertical = 3.dp)
                            )
                            Spacer(Modifier.weight(1f))
                            if (m.due) Text("到期复习", fontSize = 11.sp, color = Ochre)
                        }
                        Spacer(Modifier.height(10.dp))
                        Text(m.stem, fontSize = 16.sp, lineHeight = 27.sp, fontFamily = FontFamily.Serif, color = Ink)
                        Spacer(Modifier.height(10.dp))
                        Text("答案：" + m.answer, fontSize = 13.sp, color = Ochre, fontWeight = FontWeight.Medium)
                        if (m.explanation.isNotBlank()) {
                            Spacer(Modifier.height(6.dp))
                            Text(m.explanation, fontSize = 13.sp, lineHeight = 22.sp, color = InkSoft)
                        }
                        Spacer(Modifier.height(10.dp))
                        Text(
                            "问 AI 这道题",
                            fontSize = 12.sp,
                            color = Ochre,
                            modifier = Modifier.clickable {
                                onAskAi(QuestionCtx(m.qid, m.stem, m.options, m.answer, m.explanation))
                            }
                        )
                    }
                }
            }
        }
    }
}
