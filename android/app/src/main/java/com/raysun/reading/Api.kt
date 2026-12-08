package com.raysun.reading

import android.content.Context
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import java.util.concurrent.TimeUnit

object Api {
    const val API   = "https://raysun-reading-d5gxx923460e3b723-1339311273.ap-shanghai.app.tcloudbase.com"
    const val CONTENT = "https://raysun-audio-1339311273.cos.ap-beijing.myqcloud.com/content"
    const val MEDIA = "https://raysun-audio-1339311273.cos.ap-beijing.myqcloud.com"

    private val http = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(90, TimeUnit.SECONDS)
        .build()
    private val json = "application/json; charset=utf-8".toMediaType()

    var token: String = ""
    var username: String = ""

    /* 网络必须离开主线程，否则 Android 会抛 NetworkOnMainThreadException（异常信息为空） */
    private fun get(url: String): String = runBlocking(Dispatchers.IO) {
        val req = Request.Builder().url(url).get().build()
        http.newCall(req).execute().use { r ->
            val body = r.body?.string() ?: ""
            if (!r.isSuccessful) throw RuntimeException("HTTP " + r.code)
            body
        }
    }

    private fun post(path: String, body: JSONObject): JSONObject = runBlocking(Dispatchers.IO) {
        val req = Request.Builder()
            .url(API + path)
            .post(body.toString().toRequestBody(json))
            .header("Authorization", "Bearer " + token)
            .build()
        http.newCall(req).execute().use { r ->
            val text = r.body?.string() ?: "{}"
            if (!r.isSuccessful) {
                val msg = try {
                    JSONObject(text).optString("message", "")
                } catch (e: Exception) { "" }
                throw RuntimeException(if (msg.isNotBlank()) msg else "HTTP " + r.code)
            }
            JSONObject(text)
        }
    }

    fun login(user: String, pass: String, isGuest: Boolean): JSONObject {
        val b = JSONObject()
        b.put("username", user)
        b.put("password", pass)
        if (isGuest) b.put("action", "guest")
        return post("/login", b)
    }

    data class LoginResult(val token: String, val name: String, val role: String)

    fun parseLogin(j: JSONObject): LoginResult {
        fun pick(o: JSONObject?): String {
            if (o == null) return ""
            return o.optString("token", "")
        }
        val tk = listOf(
            pick(j),
            pick(j.optJSONObject("data")),
            pick(j.optJSONObject("result"))
        ).firstOrNull { it.isNotBlank() } ?: ""
        val userObj = j.optJSONObject("user")
            ?: j.optJSONObject("data")?.optJSONObject("user")
        val name = userObj?.optString("nickname", "")?.ifBlank { userObj.optString("username", "") } ?: ""
        val role = userObj?.optString("role", "") ?: ""
        return LoginResult(tk, name, role)
    }

    fun account(action: String, extra: JSONObject? = null): JSONObject {
        val b = JSONObject()
        b.put("action", action)
        b.put("username", username)
        if (extra != null) extra.keys().forEach { k -> b.put(k, extra.get(k)) }
        return post("/account", b)
    }

    fun practice(action: String, extra: JSONObject? = null): JSONObject {
        val b = JSONObject()
        b.put("action", action)
        b.put("username", username)
        if (extra != null) extra.keys().forEach { k -> b.put(k, extra.get(k)) }
        return post("/practice", b)
    }

    fun generate(payload: JSONObject): JSONObject = post("/generate", payload)

    fun notice(action: String, extra: JSONObject? = null): JSONObject {
        val b = JSONObject()
        b.put("action", action)
        b.put("username", username)
        if (extra != null) extra.keys().forEach { k -> b.put(k, extra.get(k)) }
        return post("/notice", b)
    }

    fun catalog(): JSONObject = JSONObject(get(CONTENT + "/catalog.json?t=" + System.currentTimeMillis()))
    fun article(key: String): JSONObject = JSONObject(get(CONTENT + "/articles/" + key + ".json"))
    fun knowledge(): JSONObject = JSONObject(get(CONTENT + "/kp.json"))
    fun versionInfo(): JSONObject = JSONObject(get(CONTENT + "/app-version.json?t=" + System.currentTimeMillis()))

    fun save(ctx: Context, tk: String, name: String) {
        token = tk; username = name
        ctx.getSharedPreferences("raysun", Context.MODE_PRIVATE).edit()
            .putString("token", tk).putString("username", name).apply()
    }

    fun load(ctx: Context) {
        val sp = ctx.getSharedPreferences("raysun", Context.MODE_PRIVATE)
        token = sp.getString("token", "") ?: ""
        username = sp.getString("username", "") ?: ""
    }

    fun clear(ctx: Context) {
        token = ""; username = ""
        ctx.getSharedPreferences("raysun", Context.MODE_PRIVATE).edit().clear().apply()
    }

    fun segmentUrl(id: String) = MEDIA + "/segments/" + id + ".mp3"
    fun wordUrl(word: String, gender: String = "f") = MEDIA + "/words/" + gender + "/" + word + ".mp3"
}
