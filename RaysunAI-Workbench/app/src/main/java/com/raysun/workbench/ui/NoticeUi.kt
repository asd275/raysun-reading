package com.raysun.workbench.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.raysun.workbench.InboxItem
import com.raysun.workbench.ThreadItem
import com.raysun.workbench.ui.theme.Accent
import com.raysun.workbench.ui.theme.Ink
import com.raysun.workbench.ui.theme.Sub

/** 聊天流里的「学生回复」卡片：内容永远是原文，不经模型改写 */
@Composable
internal fun NoticeCard(item: InboxItem, onOpen: () -> Unit) {
    Column(
        modifier = Modifier
            .widthIn(max = 340.dp)
            .padding(horizontal = 14.dp, vertical = 4.dp)
            .border(1.dp, Accent.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
            .background(Accent.copy(alpha = 0.06f), RoundedCornerShape(14.dp))
            .padding(horizontal = 14.dp, vertical = 11.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("学生回复", color = Accent, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.width(6.dp))
            Text(item.fromName, color = Ink, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold)
        }
        Spacer(Modifier.height(5.dp))
        Text(item.content, color = Ink, fontSize = 14.sp, lineHeight = 20.sp)
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.End, modifier = Modifier.widthIn(max = 300.dp)) {
            TextButton(onClick = onOpen, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 2.dp)) {
                Text("回复他", color = Accent, fontSize = 12.5.sp)
            }
        }
    }
}
