package com.raysun.workbench

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * 本地存储：登录态 + 对话历史
 * 网页版用 localStorage，安卓版用 SharedPreferences，语义完全一致。
 */
object AuthStore {
    private const val PREFS = "raysun_wb"
    private const val KEY_TOKEN = "token"
    private const val KEY_USER = "user"
    private const val KEY_HISTORY = "history"   // JSON 数组，存最近 60 轮
    private const val KEY_PAPER_ID = "paperId"   // 会话当前试卷 id（供 DeepSeek 编辑文档）
    private const val KEY_PAPER = "paperJson"    // 会话当前试卷全文（编辑时随请求回传，TCB 集合读回不可靠）

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    // ---- 登录态 ----
    fun saveToken(ctx: Context, token: String) {
        prefs(ctx).edit().putString(KEY_TOKEN, token).apply()
    }
    fun token(ctx: Context): String = prefs(ctx).getString(KEY_TOKEN, "") ?: ""

    fun saveUser(ctx: Context, user: UserInfo) {
        prefs(ctx).edit().putString(KEY_USER, JSONObject().apply {
            put("id", user.id); put("username", user.username)
            put("name", user.name); put("role", user.role)
        }.toString()).apply()
    }
    fun user(ctx: Context): UserInfo? {
        val raw = prefs(ctx).getString(KEY_USER, null) ?: return null
        return try {
            val o = JSONObject(raw)
            UserInfo(o.optString("id"), o.optString("username"), o.optString("name"), o.optString("role"))
        } catch (e: Exception) { null }
    }
    fun isAdmin(ctx: Context) = user(ctx)?.role == "admin"

    // ---- 会话当前试卷（DeepSeek 编辑文档用） ----
    fun savePaperId(ctx: Context, paperId: String) {
        prefs(ctx).edit().putString(KEY_PAPER_ID, paperId).apply()
    }
    fun paperId(ctx: Context): String = prefs(ctx).getString(KEY_PAPER_ID, "") ?: ""

    /** 保存当前试卷全文 JSON（生成/编辑后） */
    fun savePaper(ctx: Context, paperJson: String) {
        prefs(ctx).edit().putString(KEY_PAPER, paperJson).apply()
    }
    fun paperJson(ctx: Context): String = prefs(ctx).getString(KEY_PAPER, "") ?: ""

    /** 退出登录：只清登录态，保留聊天记录（业界惯例，聊天记录独立于登录态） */
    fun clear(ctx: Context) {
        prefs(ctx).edit()
            .remove(KEY_TOKEN)
            .remove(KEY_USER)
            .apply()
    }

    // ---- 对话历史（持久化整段渲染数据，含工具链） ----
    // 与 ChatScreen 的 Row 同一结构（role/text/tools/usage）

    // ---- 滚动位置（重建后回到原处，避免"像重新加载"）----
    fun saveScroll(ctx: Context, index: Int) {
        prefs(ctx).edit().putInt("scrollIndex", index).apply()
    }
    fun scrollIndex(ctx: Context): Int = prefs(ctx).getInt("scrollIndex", 0)

    fun loadHistory(ctx: Context): List<Row> {
        val list = mutableListOf<Row>()
        val raw = prefs(ctx).getString(KEY_HISTORY, null) ?: return list
        try {
            val arr = JSONArray(raw)
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i)
                val tools = mutableListOf<ToolCall>()
                val ta = o?.optJSONArray("tools")
                if (ta != null) for (j in 0 until ta.length()) tools.add(ToolCall.fromJson(ta.optJSONObject(j)))
                list.add(Row(
                    o?.optString("role", "") ?: "",
                    o?.optString("text", "") ?: "",
                    tools,
                    o?.optString("usage", null)
                ))
            }
        } catch (e: Exception) { /* 历史损坏则静默丢弃 */ }
        return list
    }

    fun saveHistory(ctx: Context, list: List<Row>) {
        val arr = JSONArray()
        val slice = if (list.size > 60) list.subList(list.size - 60, list.size) else list
        for (item in slice) {
            val o = JSONObject()
            o.put("role", item.role)
            o.put("text", item.text)
            if (item.tools.isNotEmpty()) {
                val ta = JSONArray()
                for (t in item.tools) {
                    // 关键：Word 的 base64 有 100KB+，绝不写进历史——否则历史膨胀、回来解析变慢、卡片像在"重新加载"
                val resForStore = JSONObject(t.result.toString())
                if (resForStore.has("fileBase64")) {
                    resForStore.remove("fileBase64")
                    resForStore.put("fileExpired", true)
                }
                ta.put(JSONObject().put("tool", t.tool).put("args", t.args).put("result", resForStore))
                }
                o.put("tools", ta)
            }
            if (item.usage != null) o.put("usage", item.usage)
            arr.put(o)
        }
        prefs(ctx).edit().putString(KEY_HISTORY, arr.toString()).apply()
    }
}
