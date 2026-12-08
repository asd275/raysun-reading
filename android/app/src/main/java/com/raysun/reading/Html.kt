package com.raysun.reading

/* 极简 HTML 解析：够用即可（文章只用到 p/span/div/article/header/h1/i） */
class Node(val tag: String, val attrs: Map<String, String>) {
    val children = ArrayList<Node>()
    val texts = ArrayList<String>()
    fun text(): String {
        val sb = StringBuilder()
        texts.forEach { sb.append(it) }
        children.forEach { sb.append(it.text()) }
        return sb.toString()
    }
    fun cls(): String = attrs["class"] ?: ""
    fun hasCls(name: String) = cls().split(" ").contains(name)
    fun find(tag: String): Node? {
        if (this.tag == tag) return this
        for (c in children) { val r = c.find(tag); if (r != null) return r }
        return null
    }
    fun findAll(tag: String, out: MutableList<Node> = ArrayList()): List<Node> {
        if (this.tag == tag) out.add(this)
        children.forEach { it.findAll(tag, out) }
        return out
    }
    fun findCls(name: String): Node? {
        if (hasCls(name)) return this
        for (c in children) { val r = c.findCls(name); if (r != null) return r }
        return null
    }
    fun findAllCls(name: String, out: MutableList<Node> = ArrayList()): List<Node> {
        if (hasCls(name)) out.add(this)
        children.forEach { it.findAllCls(name, out) }
        return out
    }
}

object Html {
    private val VOID = setOf("br", "img", "hr", "meta", "link", "input", "source")

    fun parse(src: String): Node {
        val root = Node("#root", emptyMap())
        val stack = ArrayList<Node>()
        stack.add(root)
        var i = 0
        val n = src.length
        while (i < n) {
            if (src[i] == '<') {
                val end = src.indexOf('>', i)
                if (end < 0) break
                var tag = src.substring(i + 1, end).trim()
                if (tag.startsWith("!")) { i = end + 1; continue }
                val closing = tag.startsWith("/")
                if (closing) tag = tag.substring(1).trim()
                val selfClose = tag.endsWith("/")
                if (selfClose) tag = tag.dropLast(1).trim()
                val name = tag.split(" ").firstOrNull()?.lowercase() ?: ""
                if (closing) {
                    for (k in stack.indices.reversed()) {
                        if (stack[k].tag == name) { while (stack.size > k) stack.removeAt(stack.size - 1); break }
                    }
                } else {
                    val attrs = parseAttrs(tag)
                    val node = Node(name, attrs)
                    stack.last().children.add(node)
                    if (!VOID.contains(name) && !selfClose) stack.add(node)
                }
                i = end + 1
            } else {
                val next = src.indexOf('<', i).let { if (it < 0) n else it }
                val raw = src.substring(i, next)
                if (raw.isNotBlank()) stack.last().texts.add(unescape(raw))
                i = next
            }
        }
        return root
    }

    private fun parseAttrs(tag: String): Map<String, String> {
        val map = HashMap<String, String>()
        val re = Regex("([a-zA-Z_:][-a-zA-Z0-9_:.]*)\\s*=\\s*(\"([^\"]*)\"|'([^']*)')")
        re.findAll(tag).forEach { m ->
            val key = m.groupValues[1].lowercase()
            val value = if (m.groupValues[3].isNotEmpty()) m.groupValues[3] else m.groupValues[4]
            map[key] = unescape(value)
        }
        return map
    }

    fun unescape(s: String): String = s
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
}

data class WordSpan(val text: String, val word: String?, val phonetic: String?, val meaning: String?)
data class Segment(val audioId: String?, val spans: List<WordSpan>) {
    val text: String get() = spans.joinToString("") { it.text }
}
data class Para(val num: String?, val segments: List<Segment>, val cn: String)
data class Article(
    val key: String,
    val kicker: String,
    val title: String,
    val cnTitle: String,
    val paras: List<Para>
)

object ArticleParser {
    fun parse(key: String, sectionHtml: String): Article {
        val root = Html.parse(sectionHtml)
        val kicker = root.findCls("kicker")?.text()?.trim() ?: ""
        val title = root.find("h1")?.text()?.trim() ?: ""
        val cnTitle = root.findCls("cn-sub")?.text()?.trim() ?: ""
        val dual = root.findCls("dual")
        val en = dual?.findAll("article")?.firstOrNull { it.hasCls("en") }
        val cn = dual?.findAll("article")?.firstOrNull { it.hasCls("cn") }

        val cnParas = cn?.findAll("p")?.map { it.text().trim() } ?: emptyList()
        val paras = ArrayList<Para>()

        en?.findAll("p")?.forEachIndexed { idx, p ->
            val num = p.findAllCls("num").firstOrNull()?.text()?.trim()
            val segs = ArrayList<Segment>()
            p.findAllCls("seg").forEach { segNode ->
                val aid = segNode.attrs["data-audio"]
                val words = ArrayList<WordSpan>()
                collectWords(segNode, words)
                if (words.isNotEmpty()) segs.add(Segment(aid, words))
            }
            if (segs.isNotEmpty()) {
                paras.add(Para(num, segs, cnParas.getOrElse(idx) { "" }))
            }
        }
        return Article(key, kicker, title, cnTitle, paras)
    }

    private fun collectWords(node: Node, out: MutableList<WordSpan>) {
        node.texts.forEach { t -> if (t.isNotBlank()) out.add(WordSpan(t, null, null, null)) }
        node.children.forEach { c ->
            val w = c.attrs["data-w"]
            if (!w.isNullOrBlank()) {
                val label = c.text().trim().ifEmpty { w }
                out.add(WordSpan(label, w, c.attrs["data-ph"], c.attrs["data-m"]))
            } else {
                collectWords(c, out)
            }
        }
    }
}
