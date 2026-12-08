package com.raysun.reading

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File

data class UpdateInfo(
    val versionCode: Int,
    val versionName: String,
    val apkUrl: String,
    val notes: String,
    val forceBelow: Int,
    val sha256: String
)

object Update {
    fun check(): UpdateInfo? {
        return try {
            val j = Api.versionInfo()
            val remote = j.optInt("versionCode", 0)
            if (remote <= BuildConfig.VERSION_CODE) return null
            UpdateInfo(
                remote,
                j.optString("versionName", ""),
                j.optString("apkUrl", ""),
                j.optString("notes", ""),
                j.optInt("forceBelow", 0),
                j.optString("sha256", "")
            )
        } catch (e: Exception) {
            null
        }
    }

    fun download(ctx: Context, info: UpdateInfo) {
        val url = info.apkUrl
        if (url.isBlank()) return
        val req = DownloadManager.Request(Uri.parse(url))
            .setTitle("Raysun 阅读 " + info.versionName)
            .setMimeType("application/vnd.android.package-archive")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setDestinationInExternalFilesDir(ctx, Environment.DIRECTORY_DOWNLOADS, "raysun-" + info.versionName + ".apk")
        val dm = ctx.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
        dm.enqueue(req)
    }

    fun install(ctx: Context) {
        val dir = File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)?.absolutePath ?: return)
        val apk = dir.listFiles()?.filter { it.name.endsWith(".apk") }?.maxByOrNull { it.lastModified() } ?: return
        val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".fileprovider", apk)
        val i = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        ctx.startActivity(i)
    }

    fun canInstall(ctx: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.packageManager.canRequestPackageInstalls() else true
    }
}
