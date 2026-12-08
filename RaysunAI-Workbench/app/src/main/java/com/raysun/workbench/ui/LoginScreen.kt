package com.raysun.workbench

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.raysun.workbench.ui.theme.Accent
import com.raysun.workbench.ui.theme.Accent2
import kotlinx.coroutines.launch

/** 登录页：账号密码登录，成功写入本地登录态后进入工作台 */
@Composable
fun LoginScreen(onSuccess: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFFFAFAF8)),
        contentAlignment = Alignment.Center
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .systemBarsPadding()
                .padding(horizontal = 36.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Text("Raysun AI", fontSize = 30.sp, color = androidx.compose.ui.graphics.Color(0xFF1B1F2E),
                fontWeight = androidx.compose.ui.text.font.FontWeight.Bold, letterSpacing = 6.sp)
            Spacer(Modifier.height(6.dp))
            Text("AI 工作台", fontSize = 15.sp, color = Color(0xFF6B7394), letterSpacing = 2.sp)
            Spacer(Modifier.height(40.dp))

            // 账号输入
            OutlinedTextField(
                value = username,
                onValueChange = { username = it },
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp)),
                placeholder = { Text("用户名", color = Color(0xFF9AA1C0)) },
                singleLine = true,
                shape = RoundedCornerShape(18.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = Accent,
                    unfocusedBorderColor = Color(0xCCFFFFFF),
                    focusedContainerColor = Color(0xAAFFFFFF),
                    unfocusedContainerColor = Color(0xAAFFFFFF)
                )
            )
            Spacer(Modifier.height(12.dp))

            // 密码输入
            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp)),
                placeholder = { Text("密码", color = Color(0xFF9AA1C0)) },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                shape = RoundedCornerShape(18.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = Accent,
                    unfocusedBorderColor = Color(0xCCFFFFFF),
                    focusedContainerColor = Color(0xAAFFFFFF),
                    unfocusedContainerColor = Color(0xAAFFFFFF)
                )
            )
            Spacer(Modifier.height(18.dp))

            // 登录按钮
            Button(
                onClick = {
                    if (username.isBlank() || password.isBlank()) { error = "请输入用户名和密码"; return@Button }
                    loading = true; error = ""
                    scope.launch {
                        val r = Api.login(username.trim(), password)
                        loading = false
                        if (r.success && r.token.isNotEmpty() && r.user != null) {
                            AuthStore.saveToken(ctx, r.token)
                            AuthStore.saveUser(ctx, r.user!!)
                            onSuccess()
                        } else {
                            error = r.message.ifEmpty { "登录失败" }
                        }
                    }
                },
                enabled = !loading,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp),
                shape = RoundedCornerShape(18.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Accent)
            ) {
                Text(if (loading) "登录中…" else "登 录", fontSize = 16.sp)
            }

            if (error.isNotEmpty()) {
                Spacer(Modifier.height(12.dp))
                Text(error, color = Color(0xFFDC2626), fontSize = 13.sp)
            }
            Spacer(Modifier.height(24.dp))
            Text("教师/管理员账号登录", color = Color(0xFF9AA1C0), fontSize = 12.sp)
        }
    }
}
