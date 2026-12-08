
package com.raysun.reading

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

/* 你喜欢的这版登录：大标题 + 描边输入框 */
@Composable
fun LoginScreenOld(onLogged: (String, String) -> Unit) {
    var user by remember { mutableStateOf("") }
    var pass by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    fun doLogin(guest: Boolean) {
        if (busy) return
        busy = true; err = null
        scope.launch {
            try {
                val j = if (guest) Api.login("guest", "x", true) else Api.login(user.trim(), pass, false)
                val r = Api.parseLogin(j)
                if (r.token.isBlank()) throw RuntimeException(j.optString("message", "登录失败：没有拿到 token"))
                onLogged(r.name.ifBlank { if (guest) "游客" else user.trim() }, r.token)
            } catch (e: Exception) {
                err = (e.message ?: "").ifBlank { e.javaClass.simpleName }
            } finally { busy = false }
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(Paper)
            .systemBarsPadding()
            .padding(horizontal = 32.dp)
    ) {
        Spacer(Modifier.height(56.dp))
        Text("Raysun Reading", fontSize = 15.sp, color = Ochre, letterSpacing = 2.sp)
        Spacer(Modifier.height(8.dp))
        Text(
            "今天學點什麼？",
            fontSize = 32.sp,
            fontWeight = FontWeight.SemiBold,
            fontFamily = FontFamily.Serif,
            color = Ink
        )
        Spacer(Modifier.height(6.dp))
        Text("讀一段，勝過掃十頁。", fontSize = 14.sp, color = InkSoft)
        Spacer(Modifier.height(36.dp))

        OutlinedTextField(
            value = user, onValueChange = { user = it },
            label = { Text("账号") },
            singleLine = true,
            shape = RoundedCornerShape(10.dp),
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = pass, onValueChange = { pass = it },
            label = { Text("密码") },
            singleLine = true,
            shape = RoundedCornerShape(10.dp),
            modifier = Modifier.fillMaxWidth()
        )
        if (err != null) {
            Spacer(Modifier.height(10.dp))
            Text(err!!, color = Color(0xFFA0472B), fontSize = 13.sp)
        }
        Spacer(Modifier.height(22.dp))
        PrimaryButton(
            if (busy) "登录中…" else "登录",
            enabled = !busy && user.isNotBlank() && pass.isNotBlank()
        ) { doLogin(false) }
        Spacer(Modifier.height(10.dp))
        GhostButton("游客体验", enabled = !busy) { doLogin(true) }
        Spacer(Modifier.height(18.dp))
        Text("同一账号与网页端通用；登录后直接进入完整网页版。", fontSize = 12.sp, color = Faint)
    }
}
