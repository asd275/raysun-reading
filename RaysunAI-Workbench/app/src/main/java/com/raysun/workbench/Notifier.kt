package com.raysun.workbench

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat

/**
 * 本地通知：老师端收到学生回复时弹出。
 * 说明：这是「本机通知」，不是厂商推送——App 进程被杀后收不到，
 * 那需要接小米/华为/OPPO/vivo/荣耀各自的推送通道，暂不做。
 */
object Notifier {
    private const val CHANNEL_ID = "raysun_replies"
    private const val CHANNEL_NAME = "学生回复"

    private fun manager(ctx: Context): NotificationManager =
        ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    fun ensureChannel(ctx: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val mgr = manager(ctx)
        if (mgr.getNotificationChannel(CHANNEL_ID) != null) return
        val ch = NotificationChannel(CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_DEFAULT)
        ch.description = "学生回复工作台消息时提醒"
        mgr.createNotificationChannel(ch)
    }

    /** 夜间免打扰：22:00–07:00 不弹通知（消息照收，只是不打扰） */
    fun inQuietHours(hour: Int = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY)): Boolean =
        hour >= 22 || hour < 7

    fun notifyReplies(ctx: Context, count: Int, preview: String) {
        if (inQuietHours()) return
        ensureChannel(ctx)
        val intent = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M)
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        else PendingIntent.FLAG_UPDATE_CURRENT

        val pi = PendingIntent.getActivity(ctx, 1001, intent, flags)
        val title = if (count == 1) "有学生回复了你" else "${count} 位学生回复了你"
        val n = NotificationCompat.Builder(ctx, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_email)
            .setContentTitle(title)
            .setContentText(preview)
            .setStyle(NotificationCompat.BigTextStyle().bigText(preview))
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()
        try {
            manager(ctx).notify(2001, n)
        } catch (e: Exception) {
            // 没授权通知权限时静默失败，不影响主流程
        }
    }
}
