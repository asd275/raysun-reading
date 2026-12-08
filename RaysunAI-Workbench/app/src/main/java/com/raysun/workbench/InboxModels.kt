package com.raysun.workbench

/** 学生回复消息（长轮询 inbox 返回的单条） */
data class InboxItem(
    val messageId: String,
    val threadId: String,
    val fromName: String,
    val content: String,
    val at: Long
)

/** 长轮询结果：serverTime 直接作为下一次请求的 since，避免手机时钟偏差 */
data class InboxResult(
    val items: List<InboxItem>,
    val serverTime: Long,
    val unreadCount: Int
)

/** 会话列表条目（教师端） */
data class ThreadItem(
    val threadId: String,
    val peerName: String,
    val lastText: String,
    val lastAt: Long,
    val unread: Int
)
