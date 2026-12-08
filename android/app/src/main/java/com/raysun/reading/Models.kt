
package com.raysun.reading

data class Card(val key: String, val num: String, val title: String, val cn: String)

data class QuestionCtx(
    val id: String,
    val stem: String,
    val options: List<String>,
    val answer: String?,
    val why: String?
)
