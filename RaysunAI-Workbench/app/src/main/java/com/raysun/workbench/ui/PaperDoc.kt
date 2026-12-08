package com.raysun.workbench.ui

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * 试卷文档渲染与落盘（试卷卡与预览页共用，独立文件避免相互引用）。
 * buildDocHtml 渲染的就是下载后 Word 打开的样子 —— 预览所见即所得。
 */

/** HTML 转义（Word 文档内容用） */
private fun esc(s: String): String = s
    .replace("&", "&amp;")
    .replace("<", "&lt;")
    .replace(">", "&gt;")
    .replace("\"", "&quot;")

/** 生成 Word 文档内容（HTML 格式，可被 Word/WPS 打开；正式试卷排版）。试卷卡与预览页共用。 */
internal fun buildDocHtml(paper: JSONObject): String {
    val title = paper.optString("title", "AI 试卷")
    val summary = paper.optString("summary", "")
    val sections = paper.optJSONArray("sections")
    val sb = StringBuilder()
    sb.append("<html xmlns:w=\"urn:schemas-microsoft-com:office:word\"><head><meta charset=\"utf-8\">")
        .append("<style>")
        .append("@page{margin:2.2cm 1.8cm}")
        .append("body{font-family:\"宋体\",SimSun,serif;font-size:12pt;line-height:1.7;color:#000;}")
        .append(".header{text-align:center;border-bottom:2.5pt solid #000;padding-bottom:8pt;margin-bottom:12pt}")
        .append("h1{font-family:\"黑体\",SimHei,sans-serif;font-size:18pt;margin:0;letter-spacing:1pt}")
        .append(".sub{font-size:10.5pt;color:#444;margin:5pt 0 0}")
        .append(".info{font-size:12pt;margin-top:10pt;letter-spacing:4pt}")
        .append("h3{font-family:\"黑体\",SimHei,sans-serif;font-size:13pt;margin:14pt 0 6pt}")
        .append("ol.sec{margin:0;padding-left:24pt}")
        .append("ol.sec li{margin-bottom:9pt}")
        .append(".stem{font-weight:bold}")
        .append(".opts{margin:3pt 0 0 20pt;line-height:1.6}")
        .append(".ans{margin-top:20pt;border-top:1.5pt solid #888;padding-top:10pt}")
        .append(".ans h2{font-family:\"黑体\",SimHei,sans-serif;font-size:14pt;text-align:center;margin:0 0 8pt}")
        .append(".ans .item{margin:3pt 0;font-size:10.5pt;color:#333}")
        .append(".ans .item b{color:#000}")
        .append("</style></head><body>")
    // 卷头：标题 + 副标题 + 班级姓名栏
    sb.append("<div class=\"header\"><h1>").append(esc(title)).append("</h1>")
    if (summary.isNotEmpty()) sb.append("<p class=\"sub\">").append(esc(summary)).append("</p>")
    sb.append("<p class=\"info\">班级：__________　姓名：__________　得分：__________</p></div>")
    // 正文：分题型出题
    if (sections != null) for (s in 0 until sections.length()) {
        val sec = sections.optJSONObject(s) ?: continue
        val items = sec.optJSONArray("items") ?: continue
        sb.append("<h3>").append(esc(sec.optString("type", "")))
            .append("（共").append(items.length()).append("题）</h3><ol class=\"sec\">")
        for (i in 0 until items.length()) {
            val it = items.optJSONObject(i) ?: continue
            sb.append("<li><span class=\"stem\">").append(esc(it.optString("stem", ""))).append("</span>")
            val opts = it.optJSONArray("options")
            if (opts != null) {
                sb.append("<div class=\"opts\">")
                for (j in 0 until opts.length()) {
                    sb.append(esc(('A' + j).toString() + ". ")).append(esc(opts.optString(j))).append("<br>")
                }
                sb.append("</div>")
            }
            sb.append("</li>")
        }
        sb.append("</ol>")
    }
    // 参考答案（老师版带答案/解析；学生版无答案时整段不渲染）
    var hasAnswer = false
    if (sections != null) for (s in 0 until sections.length()) {
        val sec = sections.optJSONObject(s) ?: continue
        val items = sec.optJSONArray("items") ?: continue
        for (i in 0 until items.length()) {
            val it = items.optJSONObject(i) ?: continue
            if (it.optString("answer", "").isNotEmpty()) { hasAnswer = true; break }
        }
        if (hasAnswer) break
    }
    if (hasAnswer) {
        sb.append("<div class=\"ans\"><h2>参考答案与解析</h2>")
        if (sections != null) for (s in 0 until sections.length()) {
            val sec = sections.optJSONObject(s) ?: continue
            val items = sec.optJSONArray("items") ?: continue
            sb.append("<p style=\"margin:6pt 0 2pt\"><b>").append(esc(sec.optString("type", ""))).append("</b></p>")
            for (i in 0 until items.length()) {
                val it = items.optJSONObject(i) ?: continue
                val ans = it.optString("answer", "")
                val ana = it.optString("analysis", "")
                if (ans.isEmpty() && ana.isEmpty()) continue
                sb.append("<div class=\"item\">")
                sb.append("<b>").append(i + 1).append(".</b> ")
                if (ans.isNotEmpty()) sb.append("答案：").append(esc(ans)).append("　")
                if (ana.isNotEmpty()) sb.append("解析：").append(esc(ana))
                sb.append("</div>")
            }
        }
        sb.append("</div>")
    }
    sb.append("</body></html>")
    return sb.toString()
}

/** 试卷 .doc 文件名（按标题生成，去除非法字符） */
internal fun paperFileName(paper: JSONObject): String =
    "试卷_${paper.optString("title", "AI 试卷").replace(Regex("[\\\\/:*?\"<>|]"), "").take(20)}.doc"

/** 保存试卷到系统"下载"目录（Android 10+ 免权限直写；8/9 需已授权存储权限），返回 Uri；失败返回 null。 */
internal fun savePaperDoc(ctx: Context, paper: JSONObject): Uri? {
    val fileName = paperFileName(paper)
    val content = ("\uFEFF" + buildDocHtml(paper)).toByteArray(Charsets.UTF_8)   // BOM，Word 中文不乱码
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        try {
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
                put(MediaStore.MediaColumns.MIME_TYPE, "application/msword")
                put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
            }
            val uri = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return null
            ctx.contentResolver.openOutputStream(uri)?.use { it.write(content) } ?: return null
            uri
        } catch (e: Exception) { null }
    } else {
        try {
            val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            dir.mkdirs()
            val f = File(dir, fileName)
            FileOutputStream(f).use { it.write(content) }
            Uri.fromFile(f)
        } catch (e: Exception) { null }
    }
}
