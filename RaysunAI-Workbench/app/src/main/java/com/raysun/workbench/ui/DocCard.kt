package com.raysun.workbench.ui

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.webkit.WebView
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.raysun.workbench.ui.theme.Accent
import com.raysun.workbench.ui.theme.Ink
import com.raysun.workbench.ui.theme.Sub
import org.json.JSONArray
import org.json.JSONObject

private fun htmlEsc(s: String): String = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

/** blocks(JSON) → 预览用 HTML：只做排版近似，让用户先看清结构再决定下载 */
internal fun blocksToHtml(title: String, blocks: JSONArray?): String {
    val sb = StringBuilder()
    sb.append("<!doctype html><html><head><meta charset='utf-8'>")
    sb.append("<meta name='viewport' content='width=device-width,initial-scale=1'>")
    sb.append("<style>")
    sb.append("body{font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;margin:18px;color:#232A3D;font-size:15px;line-height:1.75}")
    sb.append("h1{font-size:21px;text-align:center;margin:6px 0 20px}")
    sb.append("h2{font-size:17px;margin:20px 0 8px}h3{font-size:15.5px;margin:16px 0 6px}")
    sb.append("p{margin:0 0 10px}.c{text-align:center}")
    sb.append("ul,ol{margin:0 0 10px;padding-left:22px}li{margin:3px 0}")
    sb.append("table{width:100%;border-collapse:collapse;margin:8px 0 14px;font-size:14px}")
    sb.append("td,th{border:1px solid #d8d8d2;padding:7px 9px;text-align:left}")
    sb.append("th{background:#f4f4ef;font-weight:600}")
    sb.append("blockquote{margin:8px 0;padding:6px 12px;border-left:3px solid #cfcfc8;color:#666;font-style:italic}")
    sb.append("hr{border:0;border-top:1px dashed #ccc;margin:18px 0}")
    sb.append(".hint{position:fixed;right:10px;bottom:10px;font-size:11px;color:#bbb}")
    sb.append("</style></head><body>")
    if (title.isNotEmpty()) sb.append("<h1>").append(htmlEsc(title)).append("</h1>")

    if (blocks != null) {
        for (i in 0 until blocks.length()) {
            val b = blocks.optJSONObject(i) ?: continue
            val text = b.optString("text", "")
            when (b.optString("type", "para").lowercase()) {
                "heading" -> {
                    val lv = b.optInt("level", 1)
                    val tag = if (lv <= 1) "h1" else if (lv == 2) "h2" else "h3"
                    sb.append("<$tag>").append(htmlEsc(text)).append("</$tag>")
                }
                "list" -> {
                    val items = b.optJSONArray("items")
                    sb.append("<ul>")
                    if (items != null) for (j in 0 until items.length()) sb.append("<li>").append(htmlEsc(items.optString(j))).append("</li>")
                    sb.append("</ul>")
                }
                "numbered" -> {
                    val items = b.optJSONArray("items")
                    sb.append("<ol>")
                    if (items != null) for (j in 0 until items.length()) sb.append("<li>").append(htmlEsc(items.optString(j))).append("</li>")
                    sb.append("</ol>")
                }
                "table" -> {
                    val rows = b.optJSONArray("rows") ?: continue
                    val header = b.optBoolean("header", false)
                    sb.append("<table>")
                    for (r in 0 until rows.length()) {
                        val row = rows.optJSONArray(r) ?: continue
                        sb.append("<tr>")
                        for (c in 0 until row.length()) {
                            val cell = htmlEsc(row.optString(c))
                            if (header && r == 0) sb.append("<th>$cell</th>") else sb.append("<td>$cell</td>")
                        }
                        sb.append("</tr>")
                    }
                    sb.append("</table>")
                }
                "quote" -> sb.append("<blockquote>").append(htmlEsc(text)).append("</blockquote>")
                "pagebreak" -> sb.append("<hr>")
                else -> {
                    val cls = if (b.optString("align") == "center") " class='c'" else ""
                    text.split("\n").forEach { line -> sb.append("<p$cls>").append(htmlEsc(line)).append("</p>") }
                }
            }
        }
    }
    sb.append("</body></html>")
    return sb.toString()
}

/** 把 base64 的 docx 存到系统「下载」目录，返回 Uri（失败返回 null） */
internal fun saveDocxBase64(ctx: Context, filename: String, base64: String): Uri? {
    return try {
        val bytes = Base64.decode(base64, Base64.DEFAULT)
        val name = if (filename.endsWith(".docx")) filename else "$filename.docx"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, name)
                put(MediaStore.Downloads.MIME_TYPE,
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
            }
            val uri = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return null
            ctx.contentResolver.openOutputStream(uri)?.use { it.write(bytes) } ?: return null
            uri
        } else {
            @Suppress("DEPRECATION")
            val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            if (!dir.exists()) dir.mkdirs()
            val f = java.io.File(dir, name)
            f.writeBytes(bytes)
            Uri.fromFile(f)
        }
    } catch (e: Exception) {
        null
    }
}

/** 文档卡片：先预览，再下载 */
@Composable
internal fun DocCard(result: JSONObject) {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val title = result.optString("title", "文档")
    val filename = result.optString("filename", "document.docx")
    val b64 = result.optString("fileBase64", "")
    val blocks = result.optJSONArray("blocks")
    var showPreview by remember { mutableStateOf(false) }
    var savedMsg by remember { mutableStateOf<String?>(null) }

    Column(
        modifier = Modifier
            .widthIn(max = 340.dp)
            .padding(vertical = 6.dp)
            .background(Color.White, RoundedCornerShape(16.dp))
            .padding(14.dp)
    ) {
        Text("文档已生成", color = Accent, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(6.dp))
        Text(title, color = Ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        Text(filename + " · " + (result.optInt("bytes", 0) / 1024) + " KB", color = Sub, fontSize = 11.5.sp)
        Spacer(Modifier.height(8.dp))
        if (b64.isEmpty()) {
            Text("这份文件已过期（历史记录不缓存文件），需要重新导出才能下载", color = Sub, fontSize = 11.5.sp)
            Spacer(Modifier.height(6.dp))
        }
        if (savedMsg != null) {
            Text(savedMsg!!, color = Accent, fontSize = 12.sp)
            Spacer(Modifier.height(6.dp))
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedButton(
                onClick = { showPreview = true },
                shape = RoundedCornerShape(12.dp),
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp)
            ) { Text("预览", color = Accent, fontSize = 12.5.sp) }
            Spacer(Modifier.width(10.dp))
            Button(
                enabled = b64.isNotEmpty(),
                onClick = {
                    val uri = saveDocxBase64(ctx, filename, b64)
                    savedMsg = if (uri != null) "已保存到「下载」：$filename" else "保存失败"
                },
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Accent),
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp)
            ) { Text("下载 Word", color = Color.White, fontSize = 12.5.sp) }
        }
    }

    if (showPreview) {
        Dialog(
            onDismissRequest = { showPreview = false },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Column(Modifier.fillMaxSize().background(Color.White)) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(title, color = Ink, fontSize = 15.sp, fontWeight = FontWeight.Bold,
                        modifier = Modifier.weight(1f), maxLines = 1)
                    TextButton(onClick = { showPreview = false }) { Text("关闭", color = Sub) }
                }
                AndroidView(
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    factory = { c ->
                        WebView(c).apply {
                            settings.javaScriptEnabled = false
                            settings.allowFileAccess = false
                        }
                    },
                    update = { wv ->
                        wv.loadDataWithBaseURL(null, blocksToHtml(title, blocks), "text/html", "utf-8", null)
                    }
                )
                Row(
                    Modifier.fillMaxWidth().padding(14.dp),
                    horizontalArrangement = Arrangement.Center
                ) {
                    Button(
                        onClick = {
                            val uri = saveDocxBase64(ctx, filename, b64)
                            savedMsg = if (uri != null) "已保存到「下载」：$filename" else "保存失败"
                            showPreview = false
                        },
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Accent)
                    ) { Text("下载 Word", color = Color.White, fontSize = 14.sp) }
                }
            }
        }
    }
}
