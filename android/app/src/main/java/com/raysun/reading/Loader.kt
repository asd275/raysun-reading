package com.raysun.reading

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

object Loader {

    private suspend fun <T> io(block: () -> T): T = withContext(Dispatchers.IO) { block() }

    suspend fun catalog(): List<Card> = io {
        val j = Api.catalog()
        val html = j.optString("coverCards", "")
        val root = Html.parse(html)
        val out = ArrayList<Card>()
        root.findAll("button").forEach { b ->
            if (!b.hasCls("cover-card")) return@forEach
            val key = b.attrs["data-view"] ?: return@forEach
            out.add(
                Card(
                    key = key,
                    num = b.findCls("cover-num")?.text()?.trim() ?: key.uppercase(),
                    title = b.findCls("cover-title")?.text()?.trim() ?: "",
                    cn = b.findCls("cover-cn")?.text()?.trim() ?: ""
                )
            )
        }
        out
    }

    suspend fun article(key: String): Article = io {
        val j = Api.article(key)
        ArticleParser.parse(key, j.optString("sectionHtml", ""))
    }

    data class Pack(val packId: String, val stage: Int, val questions: List<Q>)
    data class Q(val id: String, val stem: String, val options: List<String>, val category: String)

    suspend fun pack(auto: Boolean = false): Pack = io {
        val j = Api.practice(if (auto) "autoPaper" else "getPack")
        val d = j.getJSONObject("data")
        val arr = d.optJSONArray("questions") ?: JSONArray()
        val list = ArrayList<Q>()
        for (i in 0 until arr.length()) {
            val q = arr.getJSONObject(i)
            val opts = ArrayList<String>()
            val oa = q.optJSONArray("options")
            if (oa != null) for (k in 0 until oa.length()) opts.add(oa.getString(k))
            list.add(
                Q(
                    q.optString("id", q.optString("qid", "")),
                    q.optString("stem", ""),
                    opts,
                    q.optString("category", "")
                )
            )
        }
        Pack(d.optString("packId", ""), d.optInt("stage", 3), list)
    }

    data class SubmitResult(val right: Int, val wrong: Int, val remain: Int)

    suspend fun submit(packId: String, answers: Map<String, String>): SubmitResult = io {
        val arr = JSONArray()
        answers.forEach { (qid, chosen) ->
            arr.put(JSONObject().put("qid", qid).put("chosen", chosen))
        }
        val j = Api.practice("submitPack", JSONObject().put("packId", packId).put("answers", arr))
        val d = j.getJSONObject("data")
        SubmitResult(
            d.optInt("correct", d.optInt("right", 0)),
            d.optInt("wrong", 0),
            d.optInt("remaining", 0)
        )
    }

    data class Mistake(val qid: String, val stem: String, val options: List<String>, val answer: String, val explanation: String, val sub: String, val due: Boolean)

    suspend fun mistakes(): List<Mistake> = io {
        val j = Api.practice("getMistakes")
        val arr = j.optJSONArray("data") ?: JSONArray()
        val out = ArrayList<Mistake>()
        for (i in 0 until arr.length()) {
            val m = arr.getJSONObject(i)
            val opts = ArrayList<String>()
            val oa = m.optJSONArray("options")
            if (oa != null) for (k in 0 until oa.length()) opts.add(oa.getString(k))
            out.add(
                Mistake(
                    m.optString("qid", ""),
                    m.optString("stem", ""),
                    opts,
                    m.optString("answer", ""),
                    m.optString("explanation", ""),
                    m.optString("sub", ""),
                    m.optBoolean("due", false)
                )
            )
        }
        out
    }

    data class Weak(val sub: String, val mastery: Int, val level: String, val accuracy: Int, val mistakes: Int, val due: Int)
    data class Diag(val weak: List<Weak>, val totalMistakes: Int, val dueTotal: Int)

    suspend fun diagnose(): Diag = io {
        val j = Api.practice("diagnose")
        val d = j.getJSONObject("data")
        val arr = d.optJSONArray("weak") ?: JSONArray()
        val out = ArrayList<Weak>()
        for (i in 0 until arr.length()) {
            val w = arr.getJSONObject(i)
            out.add(
                Weak(
                    w.optString("sub", ""),
                    w.optInt("mastery", 0),
                    w.optString("level", ""),
                    w.optInt("accuracy", 0),
                    w.optInt("mistakes", 0),
                    w.optInt("due", 0)
                )
            )
        }
        Diag(out, d.optInt("totalMistakes", 0), d.optInt("dueTotal", 0))
    }

    data class Stats(
        val stage: Int, val streak: Int, val todayQuestions: Int, val todayPacks: Int,
        val todayAccuracy: Int?, val totalQuestions: Int, val overallAccuracy: Int?,
        val mistakeCount: Int, val dueCount: Int, val remain: List<Pair<String, Int>>,
        val recentDays: List<Pair<String, Int>>
    )

    suspend fun stats(): Stats = io {
        val j = Api.practice("getStats")
        val d = j.getJSONObject("data")
        val today = d.optJSONObject("today")
        fun pct(v: Double) = if (v < 0) null else Math.round(v * 100).toInt()
        val remainList = ArrayList<Pair<String, Int>>()
        val ro = d.optJSONObject("remainByStage")
        if (ro != null) {
            ro.keys().forEach { k -> remainList.add(k to ro.optInt(k, 0)) }
        }
        val days = ArrayList<Pair<String, Int>>()
        val da = d.optJSONArray("recentDays")
        if (da != null) for (k in 0 until da.length()) {
            val o = da.getJSONObject(k)
            days.add(o.optString("date", "") to Math.round(o.optDouble("accuracy", 0.0) * 100).toInt())
        }
        Stats(
            stage = d.optInt("stage", 1),
            streak = d.optInt("streak", 0),
            todayQuestions = today?.optInt("questions", 0) ?: 0,
            todayPacks = today?.optInt("packs", 0) ?: 0,
            todayAccuracy = pct(today?.optDouble("accuracy", -1.0) ?: -1.0),
            totalQuestions = d.optInt("totalQuestions", 0),
            overallAccuracy = if (d.isNull("overallAccuracy")) null else pct(d.optDouble("overallAccuracy", -1.0)),
            mistakeCount = d.optInt("mistakeCount", 0),
            dueCount = d.optInt("dueReviewCount", 0),
            remain = remainList,
            recentDays = days
        )
    }

    data class KpPoint(
        val id: String, val title: String, val level1: String, val level2: String,
        val lead: String,
        val structure: List<String>,
        val points: List<Pair<String, String>>,
        val examples: List<Triple<String, String, String>>,
        val traps: List<String>,
        val check: List<String>,
        val related: List<String>
    )

    suspend fun knowledge(): List<KpPoint> = io {
        val j = Api.knowledge()
        val arr = j.optJSONArray("points") ?: JSONArray()
        val out = ArrayList<KpPoint>()
        for (i in 0 until arr.length()) {
            val p = arr.getJSONObject(i)
            val pl = ArrayList<Pair<String, String>>()
            val pa = p.optJSONArray("points")
            if (pa != null) for (k in 0 until pa.length()) {
                val it = pa.getJSONObject(k)
                pl.add(it.optString("h", "") to it.optString("b", ""))
            }
            fun strList(name: String): List<String> {
                val a = p.optJSONArray(name) ?: return emptyList()
                val r = ArrayList<String>()
                for (k in 0 until a.length()) r.add(a.optString(k, ""))
                return r
            }
            val ex = ArrayList<Triple<String, String, String>>()
            val ea = p.optJSONArray("examples")
            if (ea != null) for (k in 0 until ea.length()) {
                val o = ea.getJSONObject(k)
                ex.add(Triple(o.optString("en", ""), o.optString("zh", ""), o.optString("note", "")))
            }
            out.add(
                KpPoint(
                    p.optString("id", ""), p.optString("title", ""),
                    p.optString("level1", ""), p.optString("level2", ""),
                    p.optString("lead", ""),
                    strList("structure"), pl, ex,
                    strList("traps"), strList("check"), strList("related")
                )
            )
        }
        out
    }

    suspend fun explain(q: QuestionCtx): String = io {
        val optArr = JSONArray()
        q.options.forEach { optArr.put(it) }
        val question = JSONObject()
            .put("stem", q.stem)
            .put("options", optArr)
            .put("answer", q.answer ?: "")
        val payload = JSONObject()
            .put("task", "explain")
            .put("qid", q.id)
            .put("username", Api.username)
            .put("question", question)
        val j = Api.generate(payload)
        val d = j.getJSONObject("data")
        buildString {
            val summary = d.optString("summary", "")
            if (summary.isNotBlank()) append("结论：").append(summary).append("\n\n")
            val structure = d.optString("structure", "")
            if (structure.isNotBlank()) append("结构：").append(structure).append("\n\n")
            val items = d.optJSONArray("items")
            if (items != null) for (i in 0 until items.length()) {
                val it = items.getJSONObject(i)
                append(if (it.optBoolean("ok")) "✓ " else "✗ ")
                append(it.optString("k", "")).append("  ")
                append(it.optString("why", "")).append("\n")
            }
            val tip = d.optString("tip", "")
            if (tip.isNotBlank()) append("\n记一句：").append(tip)
        }
    }

    suspend fun ask(text: String): String = io {
        val payload = JSONObject()
            .put("query", text)
            .put("mode", "answer")
            .put("model", "chat")
            .put("username", Api.username)
        val j = Api.generate(payload)
        val d = j.optJSONObject("data")
        d?.optString("answer", "") ?: j.optString("message", "没有返回内容")
    }

    data class Msg(val title: String, val content: String, val from: String, val time: String, val unread: Boolean)

    suspend fun messages(): List<Msg> = io {
        val j = Api.notice("inbox")
        val d = j.optJSONObject("data") ?: j
        val arr = d.optJSONArray("messages") ?: d.optJSONArray("list") ?: JSONArray()
        val out = ArrayList<Msg>()
        for (i in 0 until arr.length()) {
            val m = arr.getJSONObject(i)
            out.add(
                Msg(
                    m.optString("title", m.optString("subject", "通知")),
                    m.optString("content", m.optString("text", "")),
                    m.optString("fromName", m.optString("senderName", m.optString("from", ""))),
                    m.optString("createdAt", m.optString("time", "")),
                    m.optBoolean("unread", false)
                )
            )
        }
        out
    }

    suspend fun messagesRaw(): String = io {
        try {
            val j = Api.notice("inbox")
            j.optJSONObject("data")?.toString(2) ?: j.toString(2)
        } catch (e: Exception) {
            "消息接口暂时不可用：" + (e.message ?: "")
        }
    }
}
