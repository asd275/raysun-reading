package com.raysun.workbench

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * API 封装：全部对接现有 TCB 云函数（与网页版同一套接口，后端零改动）。
 * - login 云函数：登录
 * - workbench 云函数：AI 对话（出卷/发消息/查学生/余额/用量）
 * - notice 云函数：撤回消息
 */
object Api {
    // 生产环境域名（与网页版一致）
    private const val BASE = "https://raysun-reading-d5gxx923460e3b723-1339311273.ap-shanghai.app.tcloudbase.com"
    private const val LOGIN = "$BASE/login"
    private const val WORKBENCH = "$BASE/workbench"
    private const val NOTICE = "$BASE/notice"

    private val JSON = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(150, TimeUnit.SECONDS)   // AI 生成可能较慢
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    private fun post(url: String, body: JSONObject, token: String? = null): JSONObject {
        val builder = Request.Builder()
            .url(url)
            .post(body.toString().toRequestBody(JSON))
        if (!token.isNullOrEmpty()) builder.header("Authorization", "Bearer $token")
        val resp = client.newCall(builder.build()).execute()
        val text = resp.body?.string() ?: ""
        return try {
            JSONObject(text)
        } catch (e: Exception) {
            JSONObject().put("success", false).put("message", "响应解析失败: ${text.take(120)}")
        }
    }

    /** 登录：POST /login {username, password} */
    suspend fun login(username: String, password: String): LoginResult = withContext(Dispatchers.IO) {
        try {
            val o = post(LOGIN, JSONObject().put("username", username).put("password", password))
            if (o.optBoolean("success")) {
                val uo = o.optJSONObject("user")
                val user = if (uo != null) UserInfo(
                    uo.optString("id"), uo.optString("username"),
                    uo.optString("name"), uo.optString("role")
                ) else null
                LoginResult(true, o.optString("token", ""), user, o.optString("message", ""))
            } else {
                LoginResult(false, "", null, o.optString("message", "登录失败"))
            }
        } catch (e: Exception) {
            LoginResult(false, "", null, "网络错误: ${e.message}")
        }
    }

    /** AI 对话：POST /workbench {action:'chat', query, history, paperId, paper}，返回工具链+回复 */
    suspend fun chat(token: String, query: String, history: List<HistoryItem>, paperId: String = "", paperJson: String = ""): ChatTurn =
        withContext(Dispatchers.IO) {
            try {
                val h = org.json.JSONArray()
                history.forEach { h.put(it.toJson()) }
                val body = JSONObject().put("action", "chat").put("query", query).put("history", h)
                if (paperId.isNotEmpty()) body.put("paperId", paperId)   // 会话当前卷子标识
                if (paperJson.isNotEmpty()) body.put("paper", JSONObject(paperJson))   // 当前卷子全文，供 DeepSeek 编辑
                val o = post(
                    WORKBENCH,
                    body,
                    token
                )
                if (o.optBoolean("success")) {
                    ChatTurn.fromJson(o)
                } else {
                    ChatTurn("出错了：" + o.optString("message", "未知错误"), emptyList(), null)
                }
            } catch (e: Exception) {
                ChatTurn("网络错误: ${e.message}", emptyList(), null)
            }
        }

    /** L3 长期记忆：POST /workbench {action:'memory'} → 事实条目列表 */
    suspend fun memory(token: String): List<String> = withContext(Dispatchers.IO) {
        try {
            val o = post(WORKBENCH, JSONObject().put("action", "memory"), token)
            if (!o.optBoolean("success")) return@withContext emptyList()
            val data = o.optJSONObject("data") ?: return@withContext emptyList()
            val arr = data.optJSONArray("entries") ?: return@withContext emptyList()
            val out = ArrayList<String>()
            for (i in 0 until arr.length()) {
                val e = arr.optJSONObject(i) ?: continue
                val t = e.optString("text", "")
                if (t.isNotEmpty()) out.add(t)
            }
            out
        } catch (e: Exception) {
            emptyList()
        }
    }

    /** L3 清空长期记忆：POST /workbench {action:'memoryClear'} */
    suspend fun memoryClear(token: String): Boolean = withContext(Dispatchers.IO) {
        try {
            post(WORKBENCH, JSONObject().put("action", "memoryClear"), token).optBoolean("success")
        } catch (e: Exception) {
            false
        }
    }

    /** 长轮询收件箱：挂最多 wait 秒，等到学生新回复立刻返回。serverTime 用作下次 since。 */
    suspend fun inbox(token: String, since: Long, wait: Int = 15): InboxResult? = withContext(Dispatchers.IO) {
        try {
            val body = JSONObject().put("action", "inbox").put("since", since).put("wait", wait)
            val o = post(NOTICE, body, token)
            if (!o.optBoolean("success")) return@withContext null
            val arr = o.optJSONArray("items") ?: org.json.JSONArray()
            val items = ArrayList<InboxItem>()
            for (i in 0 until arr.length()) {
                val e = arr.optJSONObject(i) ?: continue
                items.add(
                    InboxItem(
                        e.optString("messageId"),
                        e.optString("threadId"),
                        e.optString("fromName", "学生"),
                        e.optString("content", ""),
                        e.optLong("at", 0L)
                    )
                )
            }
            InboxResult(items, o.optLong("serverTime", System.currentTimeMillis()), o.optInt("unreadCount", 0))
        } catch (e: Exception) {
            null
        }
    }

    /** 会话列表（含未读数）：POST /notice {action:'threads'} */
    suspend fun threads(token: String): List<ThreadItem> = withContext(Dispatchers.IO) {
        try {
            val o = post(NOTICE, JSONObject().put("action", "threads"), token)
            if (!o.optBoolean("success")) return@withContext emptyList()
            val arr = o.optJSONArray("threads") ?: return@withContext emptyList()
            val out = ArrayList<ThreadItem>()
            for (i in 0 until arr.length()) {
                val t = arr.optJSONObject(i) ?: continue
                val last = t.optJSONObject("lastMsg")
                out.add(
                    ThreadItem(
                        threadId = t.optString("threadId"),
                        peerName = t.optString("peerName", "学生"),
                        lastText = last?.optString("content", "") ?: "",
                        lastAt = t.optLong("lastAt", 0L),
                        unread = t.optInt("unread", 0)
                    )
                )
            }
            out
        } catch (e: Exception) {
            emptyList()
        }
    }

    /** 回复学生：POST /workbench {action:'send', toName, content} */
    suspend fun reply(token: String, toName: String, content: String): Boolean = withContext(Dispatchers.IO) {
        try {
            val body = JSONObject().put("action", "send").put("toName", toName).put("content", content)
            post(WORKBENCH, body, token).optBoolean("success")
        } catch (e: Exception) {
            false
        }
    }

    /** 撤回消息：POST /notice {action:'withdraw', messageId} */
    suspend fun withdraw(token: String, messageId: String): Pair<Boolean, String> =
        withContext(Dispatchers.IO) {
            try {
                val o = post(NOTICE, JSONObject().put("action", "withdraw").put("messageId", messageId), token)
                o.optBoolean("success") to o.optString("message", "")
            } catch (e: Exception) {
                false to "网络错误: ${e.message}"
            }
        }

    /** 余额：POST /workbench {action:'balance'} */
    suspend fun balance(token: String): String? = withContext(Dispatchers.IO) {
        try {
            val o = post(WORKBENCH, JSONObject().put("action", "balance"), token)
            if (!o.optBoolean("success")) return@withContext null
            val b = o.optJSONObject("balance") ?: return@withContext null
            val infos = b.optJSONArray("balance_infos") ?: return@withContext null
            var total = 0.0
            for (i in 0 until infos.length()) {
                total += infos.optJSONObject(i)?.optDouble("total_balance", 0.0) ?: 0.0
            }
            "%.2f".format(total)
        } catch (e: Exception) { null }
    }

    /** 用量统计：POST /workbench {action:'usage'}，返回 30 天调用记录 */
    data class UsageStats(
        val balanceText: String,
        val prompt: Long, val completion: Long, val total: Long, val calls: Int,
        val byFeature: List<Pair<String, Long>>, val byModel: List<Pair<String, Long>>
    )

    suspend fun usage(token: String): UsageStats? = withContext(Dispatchers.IO) {
        try {
            val o = post(WORKBENCH, JSONObject().put("action", "usage"), token)
            if (!o.optBoolean("success")) return@withContext null
            val recs = o.optJSONArray("records") ?: org.json.JSONArray()
            var prompt = 0L; var completion = 0L; var total = 0L
            var calls = 0
            val feat = LinkedHashMap<String, Long>()
            val model = LinkedHashMap<String, Long>()
            for (i in 0 until recs.length()) {
                val r = recs.optJSONObject(i) ?: continue
                val tt = r.optLong("totalTokens", 0L)
                // 只统计真实消耗记录（查余额等 0-token 探测记录不计入）
                if (tt <= 0) continue
                prompt += r.optLong("promptTokens", 0L)
                completion += r.optLong("completionTokens", 0L)
                total += tt
                calls++
                val f = r.optString("feature", "unknown")
                feat[f] = (feat[f] ?: 0L) + tt
                val m = r.optString("model", "unknown")
                model[m] = (model[m] ?: 0L) + tt
            }
            val bal = balance(token)
            UsageStats(
                bal ?: "-", prompt, completion, total, calls,
                feat.entries.sortedByDescending { it.value }.map { it.key to it.value },
                model.entries.sortedByDescending { it.value }.map { it.key to it.value }
            )
        } catch (e: Exception) { null }
    }

    /** 检查最新版本（同步版，供更新管理器在后台线程直接调用）：POST /workbench {action:latest} */
    fun latestSync(token: String): LatestInfo? = try {
        val o = post(WORKBENCH, JSONObject().put("action", "latest"), token)
        if (!o.optBoolean("success")) null
        else LatestInfo(
            o.optInt("versionCode", 0),
            o.optString("versionName", ""),
            o.optString("url", ""),
            o.optString("note", "")
        )
    } catch (e: Exception) { null }

    /** 检查最新版本：POST /workbench {action:latest}，无更新时返回 null */
    suspend fun latest(token: String): LatestInfo? = withContext(Dispatchers.IO) {
        try {
            val o = post(WORKBENCH, JSONObject().put("action", "latest"), token)
            if (!o.optBoolean("success")) null
            else LatestInfo(
                o.optInt("versionCode", 0),
                o.optString("versionName", ""),
                o.optString("url", ""),
                o.optString("note", "")
            )
        } catch (e: Exception) {
            null
        }
    }
}