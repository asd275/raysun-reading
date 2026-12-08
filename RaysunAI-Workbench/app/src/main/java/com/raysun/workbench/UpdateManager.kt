package com.raysun.workbench

import android.app.Activity
import android.app.AlertDialog
import android.app.DownloadManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import android.widget.Toast
import androidx.core.content.FileProvider
import androidx.core.content.pm.PackageInfoCompat
import java.io.File
import java.lang.ref.WeakReference

/**
 * App 内更新（v0.3.8 重写）：
 * 1. 用系统 DownloadManager 下载（通知栏显示进度，文件存到公共"下载"目录）
 * 2. 下载完成广播 → 弹"立即安装"
 * 3. 安装三级保障：PackageInstaller → ACTION_INSTALL_PACKAGE → 引导去文件管理器手动安装
 * 解决 VIVO 等国产 ROM 上系统安装确认框不弹出的问题。
 */
object UpdateManager {
    private const val APK_PUBLIC_NAME = "RaysunAI工作台.apk"   // 公共下载目录里的文件名（用户可见）

    private var currentActivity: WeakReference<Activity>? = null
    private var currentDownloadId: Long = -1L
    private var receiverRegistered = false

    /** 下载完成广播：弹安装确认（在 MainActivity 注册） */
    private val downloadReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action != DownloadManager.ACTION_DOWNLOAD_COMPLETE) return
            val id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L)
            if (id != currentDownloadId) return
            val act = currentActivity?.get() ?: return
            val dm = act.getSystemService(DownloadManager::class.java)
            try {
                val cursor = dm.query(DownloadManager.Query().setFilterById(id))
                val success = cursor.use { it.moveToFirst() &&
                    it.getInt(it.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_SUCCESSFUL }
                if (!success) {
                    Toast.makeText(act, "下载失败，请检查网络后重试", Toast.LENGTH_SHORT).show()
                    return
                }
            } catch (_: Exception) {}
            confirmInstall(act)
        }
    }

    /** 注册下载完成广播（App 单 Activity，注册一次即可） */
    fun register(context: Context) {
        if (receiverRegistered) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(downloadReceiver, IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE), Context.RECEIVER_NOT_EXPORTED)
        } else {
            context.registerReceiver(downloadReceiver, IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE))
        }
        receiverRegistered = true
    }

    /** 启动/登录后调用：静默检查，有新版才弹窗 */
    fun check(activity: Activity, token: String) {
        Thread {
            val info = Api.latestSync(token) ?: return@Thread
            val cur = try {
                PackageInfoCompat.getLongVersionCode(
                    activity.packageManager.getPackageInfo(activity.packageName, 0)
                ).toInt()
            } catch (e: Exception) { Int.MAX_VALUE }
            if (info.versionCode <= cur) return@Thread
            activity.runOnUiThread {
                AlertDialog.Builder(activity)
                    .setTitle("发现新版本 ${info.versionName}")
                    .setMessage("当前版本 ${curVersionName(activity)}\n\n${info.note}")
                    .setPositiveButton("下载更新") { _, _ -> startDownload(activity, info) }
                    .setNegativeButton("以后再说", null)
                    .setCancelable(false)
                    .show()
            }
        }.start()
    }

    private fun curVersionName(context: Context): String = try {
        context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: ""
    } catch (e: Exception) { "" }

    /** 系统 DownloadManager 下载：通知栏有进度，文件进公共"下载"目录 */
    private fun startDownload(activity: Activity, info: LatestInfo) {
        try {
            val dm = activity.getSystemService(DownloadManager::class.java)
            val request = DownloadManager.Request(Uri.parse(info.url))
                .setTitle("Raysun AI 工作台 新版本 ${info.versionName}")
                .setDescription("正在下载更新，完成后即可安装")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setAllowedOverMetered(true)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, APK_PUBLIC_NAME)
            currentActivity = WeakReference(activity)
            currentDownloadId = dm.enqueue(request)
            Toast.makeText(activity, "开始下载，进度请看通知栏", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            // 系统下载不可用（极少数 ROM）：退化为应用内下载到公共目录
            Toast.makeText(activity, "系统下载不可用，改用应用内下载", Toast.LENGTH_SHORT).show()
            Thread {
                val ok = try {
                    val target = publicApkFile(activity)
                    val conn = java.net.URL(info.url).openConnection() as java.net.HttpURLConnection
                    conn.connectTimeout = 15000
                    conn.readTimeout = 300000
                    conn.instanceFollowRedirects = true
                    conn.inputStream.use { input ->
                        target.outputStream().use { out -> input.copyTo(out) }
                    }
                    target.length() > 1024 * 1024
                } catch (e2: Exception) { false }
                activity.runOnUiThread {
                    if (ok) confirmInstall(activity)
                    else Toast.makeText(activity, "下载失败，请检查网络后重试", Toast.LENGTH_SHORT).show()
                }
            }.start()
        }
    }

    private fun publicApkFile(context: Context): File =
        File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), APK_PUBLIC_NAME)

    private fun confirmInstall(activity: Activity) {
        if (!canRequestInstall(activity)) {
            AlertDialog.Builder(activity)
                .setTitle("需要安装权限")
                .setMessage("下载完成。安装前需要允许本应用安装未知来源应用。\n请点击\"去设置\"打开权限，返回后点击\"立即安装\"。")
                .setPositiveButton("去设置") { _, _ ->
                    val intent = Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:${activity.packageName}")
                    )
                    activity.startActivity(intent)
                }
                .setNegativeButton("取消", null)
                .setCancelable(false)
                .show()
            return
        }
        AlertDialog.Builder(activity)
            .setTitle("下载完成")
            .setMessage("新版本已下载好，是否立即安装？")
            .setPositiveButton("立即安装") { _, _ -> installApk(activity) }
            .setNegativeButton("稍后", null)
            .setCancelable(false)
            .show()
    }

    private fun canRequestInstall(context: Context): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
            context.packageManager.canRequestPackageInstalls()
        else true

    private fun installApk(activity: Activity) {
        val file = publicDownloadFile(activity)
        if (!file.exists()) {
            Toast.makeText(activity, "更新包不存在，请重新下载", Toast.LENGTH_SHORT).show()
            return
        }
        // 主方案：系统级 PackageInstaller（直接喂给系统安装服务）
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                installViaPackageInstaller(activity, file)
                Toast.makeText(activity, "正在准备安装…", Toast.LENGTH_SHORT).show()
                return
            } catch (e: Exception) {
                Toast.makeText(activity, "系统安装启动失败，改用文件安装器", Toast.LENGTH_LONG).show()
            }
        }
        // 回退：ACTION_INSTALL_PACKAGE + 系统下载器 URI（兼容 VIVO/OPPO 安装器）
        installViaIntent(activity, file)
    }

    private fun publicDownloadFile(context: Context): File {
        val base = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS).absolutePath)
        return File(base, APK_PUBLIC_NAME)
    }

    /** PackageInstaller 方式：系统安装服务直接安装，系统弹确认框 */
    private fun installViaPackageInstaller(activity: Activity, file: File) {
        val installer = activity.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        val sessionId = installer.createSession(params)
        val session = installer.openSession(sessionId)
        try {
            val out = session.openWrite("update", 0, file.length())
            file.inputStream().use { input ->
                val buf = ByteArray(64 * 1024)
                var n: Int
                while (input.read(buf).also { n = it } != -1) out.write(buf, 0, n)
            }
            session.fsync(out)
            out.close()
            session.close()
            val pending = PendingIntent.getActivity(
                activity, 0, Intent(activity, MainActivity::class.java),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            session.commit(pending.intentSender)
        } catch (e: Exception) {
            try { session.abandon() } catch (_: Exception) {}
            throw e
        }
    }

    /** 回退：交给系统安装器。优先用 DownloadManager 的 URI（系统组件间互认最好） */
    private fun installViaIntent(activity: Activity, file: File) {
        var uri: Uri? = null
        if (currentDownloadId > 0) {
            try {
                uri = activity.getSystemService(DownloadManager::class.java)
                    .getUriForDownloadedFile(currentDownloadId)
            } catch (_: Exception) {}
        }
        if (uri == null) {
            uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
        }
        val intent = Intent(Intent.ACTION_INSTALL_PACKAGE).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            activity.startActivity(intent)
        } catch (e: Exception) {
            // 最后兜底：告诉用户文件在下载目录，可去文件管理器手动点开安装
            AlertDialog.Builder(activity)
                .setTitle("系统安装器被拦截")
                .setMessage("本机系统拦截了自动安装。\n更新包已保存在\"下载\"文件夹（RaysunAI工作台.apk），\n请打开手机的文件管理 → 下载 → 点击这个文件手动安装。")
                .setPositiveButton("知道了", null)
                .setCancelable(false)
                .show()
        }
    }
}
