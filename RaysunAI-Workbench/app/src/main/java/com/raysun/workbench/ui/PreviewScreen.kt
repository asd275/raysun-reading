package com.raysun.workbench.ui

import android.webkit.WebView
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.raysun.workbench.ui.theme.Accent
import com.raysun.workbench.ui.theme.Sub
import org.json.JSONObject

/**
 * 试卷 App 内预览页（全屏覆盖）：
 * 所见即所得渲染 buildDocHtml 正式排版（与下载后 Word 打开的样子一致，不落盘）；
 * 底部输入条直接发指令让 DeepSeek 改卷，编辑后 latestPaperJson 变化 → 预览实时刷新。
 * 只有点"保存到手机"才写入系统下载目录。
 */
@Composable
fun PreviewScreen(
    initialPaperJson: String,
    latestPaperJson: String,
    onSendEdit: (String, (Boolean, String?) -> Unit) -> Unit,
    onClose: () -> Unit
) {
    val ctx = LocalContext.current

    // 当前展示的卷子：初始为打开预览时的卷子；编辑完成后回调直接同步最新卷子（最可靠），响应式 latestPaperJson 变化作兜底
    var displayJson by remember { mutableStateOf(initialPaperJson) }
    LaunchedEffect(latestPaperJson) {
        if (latestPaperJson.isNotEmpty() && latestPaperJson != displayJson) {
            displayJson = latestPaperJson
        }
    }
    val paper = remember(displayJson) { runCatching { JSONObject(displayJson) }.getOrNull() }
    val title = paper?.optString("title", "AI 试卷") ?: "AI 试卷"

    // WebView：只负责展示（不执行 JS），每次卷子变化重载正式排版 HTML
    val webView = remember {
        WebView(ctx).apply {
            settings.javaScriptEnabled = false
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
        }
    }
    LaunchedEffect(displayJson) {
        webView.loadDataWithBaseURL(null, buildDocHtml(JSONObject(displayJson)), "text/html", "utf-8", null)
    }

    var editInput by remember { mutableStateOf("") }
    var editing by remember { mutableStateOf(false) }

    fun submit() {
        val c = editInput.trim()
        if (c.isEmpty() || editing) return
        editInput = ""
        editing = true
        // 整轮改卷结束（成功或失败）都会回调：复位输入态、同步最新卷子刷新预览、明确提示结果
        onSendEdit(c) { ok, latest ->
            editing = false
            if (ok && !latest.isNullOrEmpty() && latest != displayJson) {
                displayJson = latest   // 编辑后直接同步最新卷子 → LaunchedEffect(displayJson) 重载 WebView
            }
            Toast.makeText(
                ctx,
                if (ok) "改卷完成，预览已更新" else "改卷失败，详情见对话记录",
                Toast.LENGTH_SHORT
            ).show()
        }
    }

    Surface(modifier = Modifier.fillMaxSize(), color = Color.White) {
        Column {
            // 顶部栏：返回 / 卷名 / 保存到手机
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color.White)
                    .statusBarsPadding()
                    .padding(horizontal = 6.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                TextButton(onClick = onClose) {
                    Text("‹返回", color = Accent, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                }
                Text(
                    title,
                    modifier = Modifier.weight(1f).padding(horizontal = 6.dp),
                    color = Color(0xFF1F2328),
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center,
                    maxLines = 1
                )
                TextButton(
                    onClick = {
                        val p = runCatching { JSONObject(displayJson) }.getOrNull() ?: return@TextButton
                        val saved = savePaperDoc(ctx, p)
                        Toast.makeText(
                            ctx,
                            if (saved != null) "已保存到 下载/${paperFileName(p)}" else "保存失败，请重试",
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                ) { Text("保存到手机", color = Accent, fontSize = 13.sp, fontWeight = FontWeight.SemiBold) }
            }

            // 预览区：正式试卷排版
            Box(modifier = Modifier.weight(1f).fillMaxWidth().background(Color(0xFFFAFAF8))) {
                AndroidView(factory = { webView }, update = {})
            }

            // 编辑输入条：直接发指令改卷（走 Agent，编辑结果实时刷新上方预览）
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color.White)
                    .navigationBarsPadding()
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                OutlinedTextField(
                    value = editInput,
                    onValueChange = { editInput = it },
                    modifier = Modifier.weight(1f),
                    enabled = !editing,
                    placeholder = { Text(if (editing) "正在改卷…（约需 20~40 秒）" else "直接说怎么改，如：去掉答案、改标题…", color = Sub, fontSize = 13.sp) },
                    shape = RoundedCornerShape(20.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = Accent,
                        unfocusedBorderColor = Color(0xFFE4E4DF),
                        cursorColor = Accent
                    ),
                    maxLines = 2
                )
                Spacer(Modifier.width(8.dp))
                Button(
                    onClick = { submit() },
                    enabled = !editing,
                    shape = RoundedCornerShape(20.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Accent)
                ) { Text(if (editing) "改卷中" else "发送", color = Color.White, fontSize = 13.sp) }
            }
        }
    }
}
