
package com.raysun.reading

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.webkit.*
import android.widget.FrameLayout
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File

private const val HOME_URL = "https://raysun-reading-d5gxx923460e3b723-1339311273.tcloudbaseapp.com/index.html"
private const val FALLBACK_URL = "https://raysun.asia/"

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebShell(username: String, token: String) {
    val ctx = LocalContext.current
    var progress by remember { mutableStateOf(0) }
    var webRef by remember { mutableStateOf<WebView?>(null) }
    var injected by remember { mutableStateOf(false) }
    var triedFallback = false

    BackHandler(enabled = true) {
        val w = webRef
        if (w != null && w.canGoBack()) w.goBack()
    }

    Column(Modifier.fillMaxSize().background(Paper)) {
        if (progress in 1..99) {
            Box(Modifier.fillMaxWidth().height(2.dp).background(Ochre.copy(alpha = 0.25f))) {
                Box(Modifier.fillMaxWidth(progress / 100f).height(2.dp).background(Ochre))
            }
        }
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { c ->
                WebView(c).apply {
                    layoutParams = FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT
                    )
                    settings.apply {
                        javaScriptEnabled = true
                        domStorageEnabled = true
                        databaseEnabled = true
                        mediaPlaybackRequiresUserGesture = false
                        cacheMode = WebSettings.LOAD_DEFAULT
                        mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                        allowFileAccess = false
                        allowContentAccess = false
                        textZoom = 100
                    }
                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(
                            view: WebView,
                            request: WebResourceRequest
                        ): Boolean {
                            val url = request.url.toString()
                            return if (url.startsWith("https://raysun.asia") ||
                                url.startsWith("https://raysun-reading-") ||
                                url.startsWith("https://raysun-audio-")) {
                                false
                            } else {
                                try { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (_: Exception) {}
                                true
                            }
                        }

                        override fun onReceivedError(
                            view: WebView,
                            request: WebResourceRequest,
                            error: WebResourceError
                        ) {
                            if (request.isForMainFrame && !triedFallback) {
                                triedFallback = true
                                view.loadUrl(FALLBACK_URL)
                            }
                        }

                        override fun onPageFinished(view: WebView, url: String) {
                            if (!injected) {
                                injected = true
                                val userJson = JSONObject().apply {
                                    put("username", username)
                                    put("role", "student")
                                }.toString().replace("'", "\\'")
                                val js = "javascript:(function(){try{" +
                                        "localStorage.setItem('raysun_token','" + token + "');" +
                                        "localStorage.setItem('raysun_user', JSON.stringify(" + userJson + "));" +
                                        "}catch(e){}})()"
                                view.evaluateJavascript(js, null)
                                view.postDelayed({ view.reload() }, 300)
                            }
                        }
                    }
                    webChromeClient = object : WebChromeClient() {
                        override fun onProgressChanged(view: WebView, newProgress: Int) {
                            progress = newProgress
                        }

                        override fun onShowFileChooser(
                            wv: WebView,
                            filePathCallback: ValueCallback<Array<Uri>>,
                            fileChooserParams: FileChooserParams
                        ): Boolean {
                            pendingFileCallback?.onReceiveValue(null)
                            pendingFileCallback = filePathCallback
                            return try {
                                (ctx as Activity).startActivityForResult(
                                    fileChooserParams.createIntent(), REQ_FILE
                                )
                                true
                            } catch (e: Exception) {
                                pendingFileCallback = null
                                false
                            }
                        }
                    }
                    setDownloadListener { url, _, _, _, _ ->
                        try {
                            val dm = ctx.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                            val req = DownloadManager.Request(Uri.parse(url))
                                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                                .setDestinationInExternalFilesDir(ctx, Environment.DIRECTORY_DOWNLOADS, "raysun.apk")
                            dm.enqueue(req)
                        } catch (_: Exception) {}
                    }
                    loadUrl(HOME_URL)
                    webRef = this
                }
            }
        )
    }
}

var pendingFileCallback: ValueCallback<Array<Uri>>? = null
private const val REQ_FILE = 1101
