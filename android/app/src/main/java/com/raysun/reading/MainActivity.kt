
package com.raysun.reading

import android.Manifest
import android.content.Intent
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import android.webkit.*
import java.io.File
import java.io.PrintWriter

class MainActivity : ComponentActivity() {
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 1101) {
            val cb = pendingFileCallback
            pendingFileCallback = null
            val uris: Array<android.net.Uri>? = if (resultCode == RESULT_OK && data != null) {
                data.clipData?.let { c -> Array(c.itemCount) { c.getItemAt(it).uri } }
                    ?: data.data?.let { arrayOf(it) }
            } else null
            cb?.onReceiveValue(uris)
        }
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        installCrashHandler()
        Api.load(this)
        setContent { RaysunTheme { ShellApp() } }
    }

    private fun installCrashHandler() {
        val prev = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            try {
                PrintWriter(File(filesDir, "crash.log")).use { pw ->
                    pw.println("time=" + System.currentTimeMillis())
                    e.printStackTrace(pw)
                }
            } catch (_: Exception) {}
            prev?.uncaughtException(t, e)
        }
    }
}

@Composable
fun ShellApp() {
    val ctx = LocalContext.current
    var logged by remember { mutableStateOf(Api.token.isNotBlank()) }
    var name by remember { mutableStateOf(Api.username) }

    if (!logged) {
        LoginScreenOld { n, tk ->
            Api.save(ctx, tk, n)
            name = n
            logged = true
        }
    } else {
        WebShell(username = name, token = Api.token)
    }
}
