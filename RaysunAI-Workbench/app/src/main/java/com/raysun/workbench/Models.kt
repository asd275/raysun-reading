package com.raysun.workbench

import org.json.JSONArray
import org.json.JSONObject

/** 与后端 workbench 云函数返回结构对齐的数据模型 */

data class LoginResult(
    val success: Boolean,
    val token: String,
    val user: UserInfo?,
    val message: String
)

data class UserInfo(
    val id: String,
    val username: String,
    val name: String,
    val role: String
)

/** AI 一条回复：纯文本 + 工具调用链 + 用量 */
data class ChatTurn(
    val reply: String,
    val tools: List<ToolCall>,
    val usage: String?   // 展示用："本次消耗 xxx tokens"
) {
    companion object {
        fun fromJson(o: JSONObject): ChatTurn {
            val t = mutableListOf<ToolCall>()
            val arr = o.optJSONArray("tools")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val to = arr.optJSONObject(i)
                    val args = to?.optJSONObject("args") ?: JSONObject()
                    val result = to?.optJSONObject("result") ?: JSONObject()
                    // fresh=true：本轮新执行，UI 播"执行中"加载动画
                    t.add(ToolCall(to?.optString("tool", "") ?: "", args, result, fresh = true))
                }
            }
            val usage = o.optJSONObject("usage")
            var usageText: String? = null
            if (usage != null) {
                val total = usage.optInt("totalTokens", 0)
                val model = usage.optString("model", "")
                usageText = "本次消耗 $total tokens · $model"
            }
            return ChatTurn(o.optString("reply", ""), t, usageText)
        }
    }
}

/** 一次工具调用：名称 + 参数 + 执行结果（带中文展示名映射） */
data class ToolCall(
    val tool: String,
    val args: JSONObject,
    val result: JSONObject,
    val fresh: Boolean = false   // 本轮新执行=true；历史恢复=false（不再重播加载动画）
) {
    val cnLabel: String
        get() = when (tool) {
            "generate_paper" -> "正在检索题库并组卷…"
            "edit_paper" -> "正在修改试卷…"
            "send_message" -> "正在发送消息…"
            "get_student" -> "正在查询学生档案…"
            "get_balance" -> "正在查询余额…"
            "get_usage" -> "正在统计用量…"
            else -> "正在执行…"
        }
    val doneLabel: String
        get() = when (tool) {
            "generate_paper" -> "试卷已生成"
            "edit_paper" -> "试卷已更新"
            "send_message" -> "消息发送结果"
            "get_student" -> "学生档案"
            "get_balance" -> "余额信息"
            "get_usage" -> "用量统计"
            else -> "工具结果"
        }

    companion object {
        fun fromJson(o: JSONObject?): ToolCall {
            val args = o?.optJSONObject("args") ?: JSONObject()
            val result = o?.optJSONObject("result") ?: JSONObject()
            return ToolCall(o?.optString("tool", "") ?: "", args, result)
        }
    }
}

/** 会话历史里的一轮（user 提问 / assistant 回复） */
data class HistoryItem(
    val role: String,
    val text: String
) {
    fun toJson(): JSONObject = JSONObject().put("role", role).put("content", text)
    companion object {
        fun fromJson(o: JSONObject): HistoryItem =
            HistoryItem(o.optString("role", ""), o.optString("content", ""))
    }
}

/** App 内更新：云端返回的最新版本信息 */
data class LatestInfo(
    val versionCode: Int,
    val versionName: String,
    val url: String,
    val note: String
)
