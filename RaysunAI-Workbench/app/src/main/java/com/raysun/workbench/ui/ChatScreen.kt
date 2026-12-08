package com.raysun.workbench

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.RenderEffect
import android.graphics.Shader
import android.os.Build
import android.widget.Toast
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.mikepenz.markdown.m3.Markdown
import com.raysun.workbench.ui.DocCard
import com.raysun.workbench.ui.NoticeCard
import com.raysun.workbench.ui.PreviewScreen
import com.raysun.workbench.ui.paperFileName
import com.raysun.workbench.ui.savePaperDoc
import com.raysun.workbench.ui.theme.Accent
import com.raysun.workbench.ui.theme.Accent2
import com.raysun.workbench.ui.theme.Ink
import com.raysun.workbench.ui.theme.Sub
import dev.chrisbanes.haze.ExperimentalHazeApi
import dev.chrisbanes.haze.HazeDefaults
import dev.chrisbanes.haze.HazeInputScale
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.HazeStyle
import dev.chrisbanes.haze.HazeTint
import dev.chrisbanes.haze.hazeEffect
import dev.chrisbanes.haze.hazeSource
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/** 展示行模型：消息 + 工具链 + 用量（本地持久化用同一结构） */
data class Row(
    val role: String,          // "user" / "assistant"
    val text: String,
    val tools: List<ToolCall>,
    val usage: String?
)

/* ===== 液态玻璃的光学三件套（胶囊/输入框共用） =====
 * 纯白背景上，玻璃体本身必须"淡"，显形交给：
 *  ① 顶部镜面高光 Sheen —— 上亮下透，模拟光从上方打在弧面上；
 *  ② 渐隐描边 Rim      —— 上沿亮、下沿淡，模拟玻璃边缘的折射亮线；
 *  ③ 柔和投影          —— 让胶囊"浮"在纸面上。
 * 三者组合 = iOS Liquid Glass 在白底上的观感，不依赖灰色实心块。 */
private val GlassSheen = Brush.verticalGradient(
    0f to Color.White.copy(alpha = 0.55f),
    0.42f to Color.White.copy(alpha = 0.10f),
    1f to Color.Transparent
)
private val GlassRim = Brush.verticalGradient(
    0f to Color.White.copy(alpha = 0.95f),
    0.60f to Color.White.copy(alpha = 0.55f),
    1f to Color.White.copy(alpha = 0.35f)
)

/**
 * AI 工作台对话界面（唯一主界面）。
 * 与网页版 v141 对齐：无任何头像、纯气泡、打字机逐字输出、工具状态条→结果卡片。
 */
@Composable
fun ChatScreen(onLogout: () -> Unit) {
    val ctx = LocalContext.current
    val user = remember { AuthStore.user(ctx) }
    val scope = rememberCoroutineScope()
    val listState = androidx.compose.foundation.lazy.rememberLazyListState(initialFirstVisibleItemIndex = AuthStore.scrollIndex(ctx))

    var items by remember { mutableStateOf<List<Row>>(AuthStore.loadHistory(ctx).filterNot { it.role == "assistant" && (it.text.startsWith("出错了") || it.text.startsWith("网络错误")) }) }
    var input by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var showLogoutDialog by remember { mutableStateOf(false) }
    // L3 长期记忆面板
    var showMemory by remember { mutableStateOf(false) }
    var memoryItems by remember { mutableStateOf<List<String>>(emptyList()) }
    var memoryLoading by remember { mutableStateOf(false) }
    LaunchedEffect(showMemory) {
        if (showMemory) {
            memoryLoading = true
            memoryItems = Api.memory(AuthStore.token(ctx))
            memoryLoading = false
        }
    }

    // ===== 学生回复：长轮询 + 本地通知（全部在聊天流内处理，不另开界面）=====
    var notices by remember { mutableStateOf<List<InboxItem>>(emptyList()) }
    val appToken = AuthStore.token(ctx)

    // 通知权限（Android 13+ 需要运行时申请）
    val permLauncher = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.RequestPermission()
    ) { }
    LaunchedEffect(Unit) {
        if (android.os.Build.VERSION.SDK_INT >= 33 &&
            ctx.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) !=
            android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            permLauncher.launch(android.Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    // 前后台感知：只有界面在前台才轮询，切后台立刻停（省电、省云函数调用）
    var isResumed by remember { mutableStateOf(true) }
    val lifecycleOwner = androidx.compose.ui.platform.LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val obs = androidx.lifecycle.LifecycleEventObserver { _, event ->
            when (event) {
                androidx.lifecycle.Lifecycle.Event.ON_RESUME -> isResumed = true
                androidx.lifecycle.Lifecycle.Event.ON_PAUSE -> {
                    isResumed = false
                    AuthStore.saveScroll(ctx, listState.firstVisibleItemIndex)
                }
                else -> {}
            }
        }
        lifecycleOwner.lifecycle.addObserver(obs)
        onDispose { lifecycleOwner.lifecycle.removeObserver(obs) }
    }

    // 长轮询：服务端最多挂 15 秒，有新回复立即返回（体感 ≈1 秒）
    LaunchedEffect(isResumed) {
        if (!isResumed) return@LaunchedEffect
        var since = System.currentTimeMillis()
        var fails = 0
        while (isResumed) {
            val r = Api.inbox(appToken, since, 15)
            if (r == null) {
                fails++
                delay(if (fails >= 3) 8000L else 3000L)
                continue
            }
            fails = 0
            since = r.serverTime
            if (r.items.isNotEmpty()) {
                notices = (notices + r.items).takeLast(30)
                val lastOne = r.items.last()
                Notifier.notifyReplies(ctx, r.items.size, lastOne.fromName + "：" + lastOne.content.take(40))
            }
        }
    }

    // 会话当前试卷（供 DeepSeek 编辑文档）：出卷/改卷后更新并持久化（含全文 JSON，编辑时随请求回传）
    var currentPaperId by remember { mutableStateOf(AuthStore.paperId(ctx)) }
    var currentPaperJson by remember { mutableStateOf(AuthStore.paperJson(ctx)) }

    // 试卷预览页：从卡片"预览"打开；编辑后 currentPaperJson 更新驱动预览刷新
    var showPreview by remember { mutableStateOf(false) }
    var previewPaperJson by remember { mutableStateOf("") }

    // 管理员用量面板
    var showUsage by remember { mutableStateOf(false) }
    var usage by remember { mutableStateOf<Api.UsageStats?>(null) }
    LaunchedEffect(showUsage) { if (showUsage) usage = Api.usage(AuthStore.token(ctx)) }

    // 打字机状态：正在打字的行下标 + 已显示字数
    var typingIndex by remember { mutableStateOf(-1) }
    var shownChars by remember { mutableStateOf(0) }

    fun save() = AuthStore.saveHistory(ctx, items.filterNot { it.role == "assistant" && (it.text.startsWith("出错了") || it.text.startsWith("网络错误")) })

    /** 发送一条用户消息（对话输入条与试卷预览页共用）：完整走 Agent 链路，工具结果回填对话流并更新会话当前卷子。
     *  onDone 在整轮完成或失败时回调（true=成功，false=失败/未发送），第二个参数为完成时的最新卷子 JSON（供预览页直接同步刷新，不依赖响应式传递）。
     *  forceDeliver=true（预览页入口）：改卷请求结束，无论 AI 本轮是否调工具，都保证对话流末尾出现最新文件卡片。 */
    fun send(q: String, onDone: ((Boolean, String?) -> Unit)? = null, forceDeliver: Boolean = false) {
        val query = q.trim()
        if (query.isEmpty() || sending) { onDone?.invoke(false, null); return }
        sending = true
        input = ""
        items = items + Row("user", query, emptyList(), null)
        save()
        val hist = items.filter { it.text.isNotEmpty() }
            // 回传 40 条给后端：prompt 只取最近 8 条，其余供后端滚动压缩成会话摘要（L2 中期记忆）
            .takeLast(40)
            .map { HistoryItem(it.role, it.text) }
        scope.launch {
            // 先插入空的 AI 行：立即显示"正在思考…"三点动画，覆盖工具执行等待期
            items = items + Row("assistant", "", emptyList(), null)
            val idx = items.size - 1
            typingIndex = idx
            shownChars = 0
            listState.scrollToItem(idx)   // 仅发送时滚动一次；打字中不滚动，避免 Compose 状态冲突
            save()
            var ok = false
            try {
                val turn = Api.chat(AuthStore.token(ctx), query, hist, currentPaperId, currentPaperJson)
                // 工具返回后填充该行：工具链 + 用量
                items = items.mapIndexed { i, row -> if (i == idx) row.copy(tools = turn.tools, usage = turn.usage) else row }
                // 记住会话最新试卷（生成/编辑后返回完整卷子 JSON），供后续"编辑文档"使用
                turn.tools.forEach { t ->
                    val r = t.result
                    val pid = r.optString("paperId", "")
                    val p = r.optJSONObject("paper")
                    if (p != null) {
                        currentPaperJson = p.toString()
                        AuthStore.savePaper(ctx, currentPaperJson)
                        if (pid.isNotEmpty() && pid != currentPaperId) {
                            currentPaperId = pid
                            AuthStore.savePaperId(ctx, pid)
                        }
                    }
                }
                save()
                // 改卷/出卷后对话流末尾必出现最新文件卡片：AI 调了工具且返回 paper → 上方渲染链路自然有卡；
                // AI 判断"无需改动"（未调工具/未返回卷子）→ App 兜底补一张最新卷子卡，保证"改完必有文件可点开"，不依赖 AI 自觉
                val hadPaper = turn.tools.any { it.result.optJSONObject("paper") != null }
                if (currentPaperJson.isNotEmpty() && !hadPaper && (forceDeliver || looksLikeEditIntent(query))) {
                    val fakeResult = JSONObject().put("paper", JSONObject(currentPaperJson))
                    items = items.mapIndexed { i, row -> if (i == idx) row.copy(tools = row.tools + ToolCall("edit_paper", JSONObject(), fakeResult, fresh = false)) else row }
                }
                val full = turn.reply
                // 打字机逐字播放（每帧 2 字，约 20ms；不再期间滚动）
                while (shownChars < full.length) {
                    shownChars = minOf(full.length, shownChars + 2)
                    val cur = full.take(shownChars)
                    items = items.mapIndexed { i, row -> if (i == idx) row.copy(text = cur) else row }
                    delay(20)
                }
                listState.scrollToItem(idx)   // 打字完成后统一滚动到底
                ok = true
            } catch (e: Exception) {
                items = items.mapIndexed { i, row -> if (i == idx) row.copy(text = "出错了：${e.message ?: "网络异常"}") else row }
            }
            typingIndex = -1
            save()
            sending = false
            onDone?.invoke(ok, currentPaperJson)
        }
    }

    // 首次进入欢迎语
    LaunchedEffect(Unit) {
        if (items.isEmpty()) {
            val welcome = "你好，${user?.name ?: "老师"}。我是 Raysun AI 工作台，可以正常聊天，也可以直接对我说：\n" +
                "· 出卷：\"帮我出 10 道定语从句的题，组成试卷\"\n" +
                "· 发消息：\"给夏艺函发个通知，提醒他交作业\"\n" +
                "· 查学生：\"夏艺函最近学习情况怎么样\"\n" +
                (if (AuthStore.isAdmin(ctx)) "· 用量：\"查看余额\"" else "")
            items = listOf(Row("assistant", welcome, emptyList(), null))
        }
        listState.scrollToItem(items.size - 1)
    }
    // 注：不设"新行滚到底"全局监听——与打字机滚动并发会触发
    // "Current mutation had a higher priority"（Compose 状态冲突）；滚动统一在 send() 协程内串行执行

    // 毛玻璃：Haze（GitHub 开源库 chrisbanes/haze 1.5.1，Compose 毛玻璃标准实现）。
    // LazyColumn 作为 hazeSource 源，胶囊 hazeEffect 自动取背后内容做 RenderEffect 真模糊（Android 12+），
    // 不再手写录制/偏移/裁剪，彻底规避全屏误模糊问题。
    val hazeState = remember { HazeState() }
    // 液态玻璃（Liquid Glass）配色：不再靠灰色实心块压暗来换对比度。
    // 取近白冷调 #F7F8FC + 50% 透光，让背后的模糊内容真正透出来；
    // 与纯白背景的边界改由「顶部镜面高光 + 渐隐描边 + 柔和投影」三件套承担。
    val glassColor = Color(0xFFF7F8FC)
    val hazeStyle = HazeDefaults.style(
        backgroundColor = glassColor,
        tint = HazeTint(glassColor.copy(alpha = 0.30f)),
        blurRadius = 26.dp,
        noiseFactor = 0.02f,
    )
    // 滚动边缘笼罩用的薄雾：几乎不染色（白 10%），只负责把贴边内容糊开，不抢胶囊的材质
    val veilStyle = HazeDefaults.style(
        backgroundColor = Color.White,
        tint = HazeTint(Color.White.copy(alpha = 0.10f)),
        blurRadius = 24.dp,
        noiseFactor = 0f,
    )

    // edge-to-edge 透明系统栏后，取状态栏/导航栏高度，叠加到消息列表留白，
    // 保证首/末条消息不被悬浮胶囊永久遮挡（消息滚动时仍可从胶囊后面穿过）。
    val density = LocalDensity.current
    val statusBarTop = WindowInsets.statusBars.getTop(density)
    val navBarBottom = WindowInsets.navigationBars.getBottom(density)

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.White)
    ) {
        // 消息层（全屏滚动）：作为毛玻璃采样源，胶囊背后内容实时模糊
        LazyColumn(
            state = listState,
            modifier = Modifier
                .fillMaxSize()
                .hazeSource(state = hazeState),
            contentPadding = PaddingValues(
                start = 14.dp,
                end = 14.dp,
                top = with(density) { statusBarTop.toDp() } + 76.dp,
                bottom = with(density) { navBarBottom.toDp() } + 92.dp
            )
        ) {
            itemsIndexed(items) { idx, row ->
                when (row.role) {
                    "user" -> UserBubble(row.text)
                    else -> AssistantBubble(
                        text = row.text,
                        tools = row.tools,
                        usage = row.usage,
                        isTyping = idx == typingIndex,
                        scope = scope,
                        onPreview = { paper ->
                            previewPaperJson = paper.toString()
                            showPreview = true
                        }
                    )
                }
            }
            // 学生回复卡（挂在聊天流末尾；不写入对话历史、不喂给模型）
            // 点「回复」只是把输入框预填成「回张长乐：」，不跳任何页面——全部在本界面完成
            itemsIndexed(notices) { _, item ->
                NoticeCard(item) { input = "回${item.fromName}：" }
            }
        }

        // 滚动边缘笼罩（iOS 26 Scroll Edge Effect 的安卓等价物）：
        // 消息滚到屏幕顶/底时先局部糊开、再淡入白底，消除"文字硬贴屏幕边缘"的隔离感。
        ScrollEdgeVeil(hazeState, veilStyle, top = true)
        ScrollEdgeVeil(hazeState, veilStyle, top = false)

        // 顶部悬浮毛玻璃胶囊（退出 / Raysun AI / 记忆 / 流量）
        TopCaps(
            hazeState = hazeState,
            hazeStyle = hazeStyle,
            isAdmin = AuthStore.isAdmin(ctx),
            onBack = { showLogoutDialog = true },
            onUsage = { showUsage = true },
            onMemory = { showMemory = true },
            modifier = Modifier.align(Alignment.TopCenter)
        )

        // 底部悬浮毛玻璃输入胶囊
        InputCaps(
            hazeState = hazeState,
            hazeStyle = hazeStyle,
            value = input,
            onValueChange = { input = it },
            sending = sending,
            onSend = { send(input) },
            modifier = Modifier.align(Alignment.BottomCenter)
        )

        // 管理员用量面板（底部弹层，对标网页版完整面板）
        if (showUsage) {
            UsageSheet(
                stats = usage,
                onClose = { showUsage = false }
            )
        }

        // L3 长期记忆面板（查看 / 清空）
        if (showMemory) {
            MemoryDialog(
                items = memoryItems,
                loading = memoryLoading,
                onClear = {
                    scope.launch {
                        Api.memoryClear(AuthStore.token(ctx))
                        memoryItems = Api.memory(AuthStore.token(ctx))
                    }
                },
                onClose = { showMemory = false }
            )
        }

        // 退出登录确认（防误触；退出只清登录态，聊天记录保留在本机）
        if (showLogoutDialog) {
            AlertDialog(
                onDismissRequest = { showLogoutDialog = false },
                title = { Text("退出登录", fontWeight = FontWeight.Bold) },
                text = { Text("确定要退出登录吗？\n退出后聊天记录仍保留在本机，下次登录可继续查看。") },
                confirmButton = {
                    TextButton(onClick = { showLogoutDialog = false; onLogout() }) {
                        Text("退出", color = Color(0xFFDC2626))
                    }
                },
                dismissButton = {
                    TextButton(onClick = { showLogoutDialog = false }) { Text("取消") }
                }
            )
        }

        // 试卷 App 内预览（全屏覆盖）：所见即所得 + 底部直接发指令改卷，改完预览实时刷新
        if (showPreview && previewPaperJson.isNotEmpty()) {
            PreviewScreen(
                initialPaperJson = previewPaperJson,
                latestPaperJson = currentPaperJson,
                onSendEdit = { cmd, done -> send(cmd, done, forceDeliver = true) },
                onClose = { showPreview = false }
            )
        }
    }
}

/* ============ 用量面板 ============ */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun UsageSheet(stats: Api.UsageStats?, onClose: () -> Unit) {
    ModalBottomSheet(onDismissRequest = onClose) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 20.dp, end = 20.dp, bottom = 28.dp)
        ) {
            Text("DeepSeek 用量", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Ink)
            Spacer(Modifier.height(14.dp))

            if (stats == null) {
                Text("加载中…", color = Sub, fontSize = 13.sp)
            } else {
                // 余额
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    UsageCell("总余额", "¥${stats.balanceText}")
                }
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    UsageCell("Prompt Tokens", fmtNum(stats.prompt))
                    UsageCell("Completion", fmtNum(stats.completion))
                    UsageCell("总 Token", fmtNum(stats.total))
                    UsageCell("调用次数", "${stats.calls}")
                }
                Spacer(Modifier.height(14.dp))

                Text("按功能分布", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Ink)
                Spacer(Modifier.height(6.dp))
                stats.byFeature.forEach { (k, v) -> BarRow(k, v, stats.byFeature.firstOrNull()?.second ?: 1L) }
                Spacer(Modifier.height(12.dp))

                Text("按模型分布", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = Ink)
                Spacer(Modifier.height(6.dp))
                stats.byModel.forEach { (k, v) -> BarRow(k, v, stats.byModel.firstOrNull()?.second ?: 1L) }
            }
            Spacer(Modifier.height(18.dp))
            Button(
                onClick = onClose,
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFF0F0EC))
            ) { Text("关闭", color = Sub) }
        }
    }
}

@Composable
private fun RowScope.UsageCell(label: String, value: String) {
    Column(
        modifier = Modifier
            .weight(1f)
            .clip(RoundedCornerShape(14.dp))
            .background(Color(0xFFF0F0EC))
            .padding(vertical = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(label, color = Sub, fontSize = 10.5.sp)
        Text(value, color = Accent, fontSize = 16.sp, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun BarRow(name: String, value: Long, max: Long) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(name, modifier = Modifier.width(72.dp), color = Sub, fontSize = 11.5.sp)
        Box(
            modifier = Modifier
                .weight(1f)
                .height(8.dp)
                .clip(RoundedCornerShape(999.dp))
                .background(Color(0x1A5A64A0))
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth(if (max > 0) value.toFloat() / max else 0.05f)
                    .height(8.dp)
                    .clip(RoundedCornerShape(999.dp))
                    .background(Brush.horizontalGradient(listOf(Accent, Accent2)))
            )
        }
        Text(fmtNum(value), modifier = Modifier.width(56.dp), textAlign = TextAlign.End, color = Ink, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
    }
}

private fun fmtNum(n: Long): String = when {
    n >= 1_000_000L -> "%.2fM".format(n / 1_000_000.0)
    n >= 10_000L -> "%.1fK".format(n / 1000.0)
    else -> n.toString()
}

/* ============ 顶部 3 个悬浮毛玻璃胶囊（退出 / Raysun AI / 流量），不是整栏 ============ */
@Composable
private fun TopCaps(
    hazeState: HazeState,
    hazeStyle: HazeStyle,
    isAdmin: Boolean,
    onBack: () -> Unit,
    onUsage: () -> Unit,
    onMemory: () -> Unit,
    modifier: Modifier = Modifier
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .padding(horizontal = 14.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        // 左：退出胶囊
        GlassCap(
            hazeState = hazeState,
            hazeStyle = hazeStyle,
            onClick = onBack
        ) {
            Text("‹ 退出", color = Ink, fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold)
        }

        // 中：标题胶囊
        GlassCap(
            hazeState = hazeState,
            hazeStyle = hazeStyle,
            onClick = null,
            contentPadding = PaddingValues(horizontal = 22.dp, vertical = 10.dp)
        ) {
            Text("Raysun AI", color = Ink, fontSize = 15.sp, fontWeight = FontWeight.Bold)
        }

        // 右：记忆 + 流量（仅管理员）；学生回复全部在聊天流里处理，不再单独开「消息」界面
        Row(verticalAlignment = Alignment.CenterVertically) {
            GlassCap(
                hazeState = hazeState,
                hazeStyle = hazeStyle,
                onClick = onMemory,
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 9.dp)
            ) {
                Text("记忆", color = Sub, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }
            if (isAdmin) {
                Spacer(Modifier.width(7.dp))
                GlassCap(
                    hazeState = hazeState,
                    hazeStyle = hazeStyle,
                    onClick = onUsage,
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 9.dp)
                ) {
                    Text("流量", color = Sub, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }
    }
}

/* ===== 滚动边缘笼罩（Scroll Edge Effect）=====
 * 参照 iOS 26 Liquid Glass 的 "Scroll Edge Effect"：内容滚到屏幕边界时应当**柔和溶解**，
 * 而不是被屏幕边缘硬切一刀（那正是"隔离感太强"的来源）。这里用两层叠加实现：
 *   ① 真模糊薄雾：贴边 54dp 内，Haze 取背后 LazyColumn 内容做 RenderEffect 真模糊；
 *   ② 渐变笼罩：白 → 透明，把已糊开的内容继续溶入背景，形成无边界过渡。
 * 两层都放在胶囊之前绘制，所以不会盖住顶栏/输入框。 */
@OptIn(ExperimentalHazeApi::class)
@Composable
private fun BoxScope.ScrollEdgeVeil(
    hazeState: HazeState,
    veilStyle: HazeStyle,
    top: Boolean
) {
    val edge = if (top) Alignment.TopCenter else Alignment.BottomCenter
    Box(
        modifier = Modifier
            .align(edge)
            .fillMaxWidth()
            .height(112.dp)
    ) {
        // ① 真模糊薄雾（只覆盖贴边的一窄条）
        Box(
            modifier = Modifier
                .align(edge)
                .fillMaxWidth()
                .height(54.dp)
                .hazeEffect(state = hazeState, style = veilStyle) { inputScale = HazeInputScale.None }
        )
        // ② 白→透明渐变笼罩
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    if (top) Brush.verticalGradient(
                        0f to Color.White,
                        0.45f to Color.White.copy(alpha = 0.86f),
                        1f to Color.Transparent
                    ) else Brush.verticalGradient(
                        0f to Color.Transparent,
                        0.55f to Color.White.copy(alpha = 0.86f),
                        1f to Color.White
                    )
                )
        )
    }
}

/** 单个悬浮毛玻璃胶囊：Haze hazeEffect 自动取背后 hazeSource 内容做真模糊（Android 12+ 用 RenderEffect），
 *  白色 tint 叠层出玻璃质感，低版本自动退化为半透明遮罩；阴影+白描边强化悬浮轮廓。 */
@OptIn(ExperimentalHazeApi::class)
@Composable
private fun GlassCap(
    hazeState: HazeState,
    hazeStyle: HazeStyle,
    onClick: (() -> Unit)?,
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(22.dp),
    contentPadding: PaddingValues = PaddingValues(horizontal = 16.dp, vertical = 9.dp),
    content: @Composable RowScope.() -> Unit
) {
    Box(
        modifier = modifier
            .defaultMinSize(minWidth = 60.dp, minHeight = 40.dp)
            .shadow(
                10.dp, shape, clip = false,
                ambientColor = Color(0x2E5050A0), spotColor = Color(0x2E5050A0)
            )
            .clip(shape)
            .hazeEffect(state = hazeState, style = hazeStyle) { inputScale = HazeInputScale.None }
            .border(1.dp, GlassRim, shape)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
    ) {
        // ① 镜面高光层：贴着玻璃弧面的一层反光，不参与点击
        Box(Modifier.matchParentSize().background(GlassSheen))
        // 清晰内容层（文字不模糊，可点击）：高度由内容决定，禁止 fillMaxSize 撑满整屏
        Row(
            modifier = Modifier
                .defaultMinSize(minHeight = 40.dp)
                .padding(contentPadding),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
            content = content
        )
    }
}

/* ============ 用户消息气泡：保留容器（浅蓝底+描边，右对齐），只有顶栏/输入框是透明层 ============ */
@Composable
private fun UserBubble(text: String) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
        // 宽度跟随文字：外层 Box 只提供「最大可用宽度」，Text 按内容自适应，短消息就窄
        Box(modifier = Modifier.fillMaxWidth(0.75f), contentAlignment = Alignment.CenterEnd) {
        Text(
            text,
            modifier = Modifier
                .clip(RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp, bottomEnd = 6.dp, bottomStart = 20.dp))
                .background(Accent.copy(alpha = 0.13f))
                .border(1.dp, Accent.copy(alpha = 0.24f), RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp, bottomEnd = 6.dp, bottomStart = 20.dp))
                .padding(horizontal = 15.dp, vertical = 12.dp),
            color = Ink,
            fontSize = 14.5.sp,
            lineHeight = 22.sp
        )
        }
    }
}

@Composable
private fun AssistantBubble(
    text: String,
    tools: List<ToolCall>,
    usage: String?,
    isTyping: Boolean,
    scope: kotlinx.coroutines.CoroutineScope,
    onPreview: (JSONObject) -> Unit
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        tools.forEach { tool -> ToolBlock(tool, onPreview) }
        if (text.isNotEmpty() || isTyping) {
            // AI 消息气泡：宽度跟随内容（外层 Box 只给上限，短回复就窄，长回复到上限换行）
            Box(modifier = Modifier.fillMaxWidth(0.90f), contentAlignment = Alignment.CenterStart) {
            Column(
                modifier = Modifier
                    .clip(RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp, bottomEnd = 20.dp, bottomStart = 6.dp))
                    .background(Color(0xFFF0F0EC))
                    .border(1.dp, Color(0xFFE4E4DF), RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp, bottomEnd = 20.dp, bottomStart = 6.dp))
                    .padding(horizontal = 16.dp, vertical = 12.dp)
            ) {
                if (text.isEmpty()) {
                    ThinkingDots()
                } else if (isPlainShort(text)) {
                    // 短句走普通 Text：宽度只跟文字走，不会被 Markdown 渲染器撑满
                    Text(text, color = Ink, fontSize = 14.5.sp, lineHeight = 22.sp)
                } else {
                    Markdown(content = text)
                }
            }
            }
        }
        if (usage != null && !isTyping) {
            Text(
                "（$usage）",
                modifier = Modifier.padding(top = 5.dp),
                color = Sub,
                fontSize = 11.sp
            )
        }
    }
}

/** 判断是否"纯短文本"：没有 Markdown 结构、没有多行，用普通 Text 渲染即可保持气泡贴内容。
 *  Markdown 渲染器按最大可用宽度布局，两个字也会撑满；短句交给 Text 才能收缩。 */
private fun isPlainShort(text: String): Boolean {
    if (text.length > 90) return false
    if (text.contains('\n')) return false
    val md = listOf("**", "* ", "# ", "|", "```", "> ", "- ", "1. ", "[", "](")
    return md.none { text.contains(it) }
}

/** "正在思考…"三点跳动动画（发送后 / 工具执行中显示） */
@Composable
private fun ThinkingDots() {
    val infinite = rememberInfiniteTransition()
    val dots = (0..2).map { i ->
        infinite.animateFloat(
            initialValue = 0.25f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(
                animation = tween(420, delayMillis = i * 150),
                repeatMode = RepeatMode.Reverse
            )
        )
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text("正在思考", color = Sub, fontSize = 13.sp)
        Spacer(Modifier.width(6.dp))
        dots.forEach { a ->
            Box(
                modifier = Modifier
                    .padding(horizontal = 2.dp)
                    .size(6.dp)
                    .clip(RoundedCornerShape(999.dp))
                    .background(Accent.copy(alpha = a.value))
            )
        }
    }
}

/* ============ 工具块：状态条 → 结果卡片（仅本轮新执行播动画；历史恢复直接显结果） ============ */
@Composable
private fun ToolBlock(tool: ToolCall, onPreview: (JSONObject) -> Unit) {
    // 历史恢复（fresh=false）：直接结果卡片，不再重播"正在…"转圈
    if (!tool.fresh) {
        ToolResultCard(tool, onPreview)
        return
    }
    var phase by remember { mutableStateOf(0) }   // 0=执行中 1=结果卡片
    LaunchedEffect(Unit) { delay(900); phase = 1 }

    if (phase == 0) {
        // 工具执行中状态条：保留容器（与消息气泡同视觉语言）
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 6.dp)
                .clip(RoundedCornerShape(14.dp))
                .background(Color(0xFFF0F0EC))
                .padding(horizontal = 14.dp, vertical = 11.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            CircularProgressIndicator(
                modifier = Modifier.size(15.dp),
                strokeWidth = 2.dp,
                color = Accent
            )
            Spacer(Modifier.width(9.dp))
            Text(tool.cnLabel, color = Accent, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        }
    } else {
        ToolResultCard(tool, onPreview)
    }
}

/* ============ 工具结果卡片 ============ */
@Composable
private fun ToolResultCard(tool: ToolCall, onPreview: (JSONObject) -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val r = tool.result
    val ok = r.optBoolean("success", false)

    Column(
        modifier = Modifier
            .widthIn(max = 340.dp)
            .padding(vertical = 6.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(Color.White)
            .border(1.dp, Color(0xFFEAEAE6), RoundedCornerShape(16.dp))
            .padding(12.dp)
    ) {
        Text(tool.doneLabel, color = Accent, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(6.dp))

        when (tool.tool) {
            "generate_paper" -> PaperCard(r, onPreview)
            "edit_paper" -> PaperCard(r, onPreview)
            "create_doc", "edit_doc", "export_doc" -> {
                if (r.has("fileBase64")) DocCard(r) else {
                    Text(
                        r.optString("message").ifBlank { "文档已更新（可继续修改或导出）" },
                        color = Ink, fontSize = 13.sp, lineHeight = 19.sp
                    )
                }
            }

            "send_message" -> {
                if (ok) {
                    Text(
                        "已发送${if (r.has("toName")) "给 ${r.optString("toName")}" else ""}",
                        color = Color(0xFF16A34A),
                        fontSize = 13.sp
                    )
                    val mid = r.optString("messageId", "")
                    if (mid.isNotEmpty()) {
                        var withdrawn by remember { mutableStateOf(false) }
                        TextButton(
                            onClick = {
                                if (!withdrawn) {
                                    scope.launch {
                                        val (s, _) = Api.withdraw(AuthStore.token(ctx), mid)
                                        if (s) withdrawn = true
                                    }
                                }
                            },
                            enabled = !withdrawn
                        ) { Text(if (withdrawn) "已撤回" else "撤回", color = Accent, fontSize = 12.sp) }
                    }
                } else {
                    Text(r.optString("message", "发送失败"), color = Color(0xFFDC2626), fontSize = 13.sp)
                }
            }

            "get_student" -> {
                if (ok) {
                    val s = r.optJSONObject("student")
                    if (s != null) {
                        Text("学生：${s.optString("name", s.optString("username", "-"))}", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        Text("班级：${s.optString("className", "-")}", color = Sub, fontSize = 12.sp)
                        val mem = r.optJSONObject("memory")
                        val wt = mem?.optJSONArray("weakTags")
                        if (wt != null && wt.length() > 0) {
                            Text(
                                "薄弱项：" + (0 until wt.length()).joinToString("、") { wt.optString(it) },
                                color = Sub,
                                fontSize = 12.sp
                            )
                        }
                    }
                } else {
                    Text(r.optString("message", "查询失败"), color = Color(0xFFDC2626), fontSize = 13.sp)
                }
            }

            "get_balance", "get_usage" -> {
                if (ok) {
                    val b = r.optJSONObject("balance")
                    if (b != null) {
                        Text(
                            "状态：${if (b.optBoolean("is_available")) "可用" else "不可用"}",
                            color = Color(0xFF16A34A),
                            fontSize = 13.sp
                        )
                        val infos = b.optJSONArray("balance_infos")
                        var total = 0.0
                        if (infos != null) for (i in 0 until infos.length()) {
                            total += infos.optJSONObject(i)?.optDouble("total_balance", 0.0) ?: 0.0
                        }
                        Text("总余额：¥%.2f".format(total), fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        Text("（历史快照，点右上角「用量」看最新）", color = Sub, fontSize = 10.5.sp)
                    }
                } else {
                    Text(r.optString("message", "查询失败"), color = Color(0xFFDC2626), fontSize = 13.sp)
                }
            }

            else -> Text(r.optString("message", ""), color = Sub, fontSize = 12.sp)
        }
    }
}

/* ============ 试卷卡片 ============ */
@Composable
private fun PaperCard(r: JSONObject, onPreview: (JSONObject) -> Unit) {
    val ctx = LocalContext.current
    val paper = r.optJSONObject("paper") ?: return
    val title = paper.optString("title", "AI 试卷")
    val summary = paper.optString("summary", "")
    val sections = paper.optJSONArray("sections")

    /** 生成 Word 文档内容（HTML 格式，同网页版，可被 Word/WPS 打开；正式试卷排版）—— 顶层 buildDocHtml(paper) 渲染，卡片与预览页同源 */
    fun buildPlainText(): String {
        val sb = StringBuilder("$title\n$summary\n")
        if (sections != null) for (s in 0 until sections.length()) {
            val sec = sections.optJSONObject(s) ?: continue
            sb.append("\n").append(sec.optString("type", "")).append("\n")
            val items = sec.optJSONArray("items") ?: continue
            for (i in 0 until items.length()) {
                val it = items.optJSONObject(i) ?: continue
                sb.append(it.optString("no", (i + 1).toString())).append(". ").append(it.optString("stem", "")).append("\n")
                val opts = it.optJSONArray("options")
                if (opts != null) sb.append((0 until opts.length()).joinToString("　") { opts.optString(it) }).append("\n")
                val ans = it.optString("answer", "")
                if (ans.isNotEmpty()) sb.append("答案：").append(ans).append("\n")
            }
        }
        return sb.toString()
    }

    // 下载统一收进预览页（"AI 发文件 → 点开才能下载"）：卡片本身 = 文件入口，点卡片或"打开"进入预览，预览页内保存到手机
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(Color.White)
            .clickable { onPreview(paper) }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(Accent.copy(alpha = 0.10f))
                .padding(14.dp)
        ) {
            Text(title, color = Accent, fontSize = 15.sp, fontWeight = FontWeight.Bold)
            if (summary.isNotEmpty()) Text(summary, color = Sub, fontSize = 12.sp)
        }

        if (sections != null) {
            for (s in 0 until sections.length()) {
                val sec = sections.optJSONObject(s) ?: continue
                val type = sec.optString("type", "")
                val items = sec.optJSONArray("items") ?: continue
                if (type.isNotEmpty()) Text(
                    type,
                    modifier = Modifier.padding(start = 14.dp, top = 10.dp),
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold
                )
                for (i in 0 until items.length()) {
                    val it = items.optJSONObject(i) ?: continue
                    val stem = it.optString("stem", "")
                    val opts = it.optJSONArray("options")
                    val ans = it.optString("answer", "")
                    Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 4.dp)) {
                        Text("${it.optString("no", (i + 1).toString())}. $stem", fontSize = 13.sp, lineHeight = 19.sp)
                        if (opts != null) {
                            Text((0 until opts.length()).joinToString("　") { opts.optString(it) }, color = Sub, fontSize = 12.sp)
                        }
                        if (ans.isNotEmpty()) Text("答案：$ans", color = Sub, fontSize = 12.sp)
                    }
                }
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth().padding(10.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)
        ) {
            OutlinedButton(
                onClick = {
                    val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    cm.setPrimaryClip(ClipData.newPlainText("paper", buildPlainText()))
                },
                shape = RoundedCornerShape(12.dp)
            ) { Text("复制全文", color = Accent, fontSize = 12.sp) }

            Button(
                onClick = { onPreview(paper) },
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Accent)
            ) { Text("打开", color = Color.White, fontSize = 12.sp) }
        }
    }
}


/* ============ 底部悬浮毛玻璃输入胶囊（Haze hazeEffect，发送键在胶囊内） ============ */
@OptIn(ExperimentalHazeApi::class)
@Composable
private fun InputCaps(
    hazeState: HazeState,
    hazeStyle: HazeStyle,
    value: String,
    onValueChange: (String) -> Unit,
    sending: Boolean,
    onSend: () -> Unit,
    modifier: Modifier = Modifier
) {
    val shape = RoundedCornerShape(26.dp)
    Box(
        modifier = modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .padding(horizontal = 14.dp, vertical = 10.dp)
            .shadow(10.dp, shape, clip = false, ambientColor = Color(0x2E5050A0), spotColor = Color(0x2E5050A0))
            .clip(shape)
            .hazeEffect(state = hazeState, style = hazeStyle) { inputScale = HazeInputScale.None }
            .border(1.dp, GlassRim, shape)
    ) {
        // ① 镜面高光层（与顶栏胶囊同一套光学修饰）
        Box(Modifier.matchParentSize().background(GlassSheen))
        // 清晰内容层：输入框 + 发送键。高度由 TextField/按钮决定，只填宽度——
        // 禁止 fillMaxSize（父容器是自适应高度的悬浮胶囊，fillMaxSize 会把高度撑满整屏）
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 18.dp, end = 8.dp, top = 5.dp, bottom = 5.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            // 用 BasicTextField 而不是 Material3 TextField：后者自带 56dp 最小高度，
            // 会把胶囊撑成一条粗框。BasicTextField 高度完全由行高+padding 决定，单行约 44dp。
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                modifier = Modifier.weight(1f).heightIn(min = 40.dp),
                textStyle = TextStyle(color = Ink, fontSize = 14.sp, lineHeight = 20.sp),
                maxLines = 4,
                decorationBox = { inner ->
                    Box(contentAlignment = Alignment.CenterStart) {
                        if (value.isEmpty()) {
                            Text("向 Raysun AI 提问…", color = Color(0xFF9AA1C0), fontSize = 14.sp)
                        }
                        inner()
                    }
                }
            )
            FilledIconButton(
                onClick = onSend,
                enabled = !sending && value.isNotBlank(),
                modifier = Modifier.size(40.dp),
                colors = IconButtonDefaults.filledIconButtonColors(
                    containerColor = Accent,
                    contentColor = Color.White
                )
            ) {
                if (sending) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(17.dp),
                        strokeWidth = 2.2.dp,
                        color = Color.White
                    )
                } else {
                    Text("➤", fontSize = 16.sp, textAlign = TextAlign.Center)
                }
            }
        }
    }
}

/** L3 长期记忆面板：让老师看见 AI 记住了什么，并且能一键清空（信任 > 功能）。 */
@Composable
private fun MemoryDialog(
    items: List<String>,
    loading: Boolean,
    onClear: () -> Unit,
    onClose: () -> Unit
) {
    var confirmClear by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("AI 对我的记忆", fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Ink) },
        text = {
            Column(modifier = Modifier.heightIn(max = 380.dp)) {
                Text(
                    "只记稳定的偏好与习惯（例如你带哪几个班、出卷习惯），学生成绩这类会变的数据不会记。超过 90 天自动淡出。",
                    fontSize = 12.sp, color = Sub
                )
                Spacer(Modifier.height(10.dp))
                if (loading) {
                    Text("读取中…", fontSize = 13.sp, color = Sub)
                } else if (items.isEmpty()) {
                    Text("还没有积累记忆。多用几次工作台，它会记住你的习惯。", fontSize = 13.sp, color = Sub)
                } else {
                    Column(modifier = Modifier.verticalScroll(rememberScrollState())) {
                        items.forEachIndexed { i, t ->
                            Row(modifier = Modifier.padding(vertical = 4.dp)) {
                                Text("${i + 1}. ", fontSize = 13.sp, color = Sub)
                                Text(t, fontSize = 13.sp, color = Ink, lineHeight = 19.sp)
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onClose) { Text("关闭", color = Accent) }
        },
        dismissButton = {
            if (items.isNotEmpty()) {
                TextButton(onClick = {
                    if (confirmClear) { onClear(); confirmClear = false } else confirmClear = true
                }) {
                    Text(if (confirmClear) "确认清空？" else "清空全部", color = Color(0xFFD9534F), fontSize = 13.sp)
                }
            }
        }
    )
}

/** 对话流入口的兜底补卡判定：消息含修改卷子的意图词 → 本轮结束即使 AI 未调工具也补最新文件卡；
 *  纯问答（如"这道题为什么选 B"）不含这些词 → 不补，避免问个问题也弹卷子卡。 */
private fun looksLikeEditIntent(q: String): Boolean {
    val s = q.lowercase()
    return listOf(
        "改", "去", "删", "加", "换", "调", "答案", "解析", "标题", "字体", "颜色",
        "卷子", "试卷", "学生版", "难度", "数量", "减少", "去掉", "删除", "替换", "增加"
    ).any { s.contains(it) }
}
