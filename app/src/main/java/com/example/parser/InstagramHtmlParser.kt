package com.example.parser

import com.example.util.MediaStorage
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLDecoder
import java.util.Calendar
import java.util.Locale

/**
 * Pure linear-scan parser for Instagram HTML exports (message_*.html,
 * reported_conversations*.html, Meta Accounts Center 2024-2026 & legacy).
 */
object InstagramHtmlParser {
    private val VOID_TAGS = setOf(
        "area", "base", "br", "col", "embed", "hr", "img", "input",
        "link", "meta", "param", "source", "track", "wbr"
    )
    private val NAMED_ENTITIES = mapOf(
        "amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'",
        "nbsp" to " ", "ndash" to "–", "mdash" to "—", "hellip" to "…",
        "lsquo" to "‘", "rsquo" to "’", "ldquo" to "“", "rdquo" to "”"
    )
    private val MONTHS = mapOf(
        "jan" to 0, "january" to 0, "feb" to 1, "february" to 1, "mar" to 2, "march" to 2,
        "apr" to 3, "april" to 3, "may" to 4, "jun" to 5, "june" to 5, "jul" to 6, "july" to 6,
        "aug" to 7, "august" to 7, "sep" to 8, "sept" to 8, "september" to 8,
        "oct" to 9, "october" to 9, "nov" to 10, "november" to 10, "dec" to 11, "december" to 11
    )
    private val IGNORE_LABELS = setOf(
        "participants", "messages", "your instagram activity", "instagram",
        "chats", "ai conversations", "reported conversations", "conversations that you've reported"
    )
    private val REPORTED_RE = Regex("You reported a conversation with\\s+(.+?)\\s+from Instagram\\.?", RegexOption.IGNORE_CASE)
    private val UI_ASSET_RE = Regex("(^|/)files/.*\\.(png|jpe?g|svg|gif)$", RegexOption.IGNORE_CASE)
    private val RELATIVE_MEDIA_RE = Regex("^(photos|videos|audio|gifs|stickers|images)/", RegexOption.IGNORE_CASE)

    fun isInstagramHtmlExport(html: String): Boolean {
        return Regex("class=[\"'][^\"']*\\b(_a6-g|_2lej|_a6-h|_a6-p)\\b").containsMatchIn(html)
    }

    private fun decodeEntities(input: String): String {
        if (!input.contains('&')) return input
        return Regex("&(#x[0-9a-f]+|#[0-9]+|[a-z]+);", RegexOption.IGNORE_CASE).replace(input) { m ->
            val entity = m.groupValues[1].lowercase(Locale.ROOT)
            when {
                entity.startsWith("#x") -> {
                    val code = entity.drop(2).toIntOrNull(16)
                    if (code != null && code in 0..0x10ffff) String(Character.toChars(code)) else m.value
                }
                entity.startsWith("#") -> {
                    val code = entity.drop(1).toIntOrNull(10)
                    if (code != null && code in 0..0x10ffff) String(Character.toChars(code)) else m.value
                }
                else -> NAMED_ENTITIES[entity] ?: m.value
            }
        }
    }

    private data class Tag(
        val closing: Boolean,
        val comment: Boolean,
        val name: String,
        val attrs: String,
        val selfClosing: Boolean,
        val start: Int,
        val contentStart: Int,
        val end: Int,
    )

    private data class Element(
        val name: String,
        val attrs: String,
        val inner: String,
        val start: Int,
        val end: Int,
    )

    private fun findTagEnd(html: String, start: Int): Int {
        var quote = '\u0000'
        for (i in start until html.length) {
            val ch = html[i]
            if (quote != '\u0000') {
                if (ch == quote) quote = '\u0000'
            } else if (ch == '"' || ch == '\'') {
                quote = ch
            } else if (ch == '>') {
                return i
            }
        }
        return -1
    }

    private fun readTag(html: String, index: Int): Tag? {
        if (index >= html.length || html[index] != '<') return null
        if (html.startsWith("<!--", index)) {
            val end = html.indexOf("-->", index + 4)
            return Tag(false, true, "", "", true, index, index, if (end == -1) html.length else end + 3)
        }
        val tagEnd = findTagEnd(html, index + 1)
        if (tagEnd == -1) return null
        val raw = html.substring(index + 1, tagEnd)
        val closing = raw.startsWith('/')
        val body = (if (closing) raw.drop(1) else raw).trim()
        val nameMatch = Regex("^([a-z][a-z0-9]*)", RegexOption.IGNORE_CASE).find(body) ?: return null
        val name = nameMatch.groupValues[1].lowercase(Locale.ROOT)
        val attrs = if (closing) "" else body.drop(nameMatch.value.length)
        val selfClosing = !closing && (VOID_TAGS.contains(name) || body.trimEnd().endsWith('/'))
        return Tag(closing, false, name, attrs, selfClosing, index, tagEnd + 1, tagEnd + 1)
    }

    private fun findClosing(html: String, open: Tag): Pair<Int, Int> {
        if (open.selfClosing) return open.end to open.end
        var depth = 1
        var pos = open.contentStart
        while (pos < html.length) {
            val lt = html.indexOf('<', pos)
            if (lt == -1) break
            val tag = readTag(html, lt) ?: run { pos = lt + 1; continue }
            if (tag.comment) { pos = tag.end; continue }
            if (tag.name == open.name) {
                if (!tag.closing && !tag.selfClosing) depth++
                else if (tag.closing) depth--
                if (depth == 0) return tag.start to tag.end
            }
            pos = tag.end
        }
        return html.length to html.length
    }

    private fun getAttr(attrs: String, name: String): String {
        val re = Regex("(?:^|\\s)$name\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s\"'=<>`]+))", RegexOption.IGNORE_CASE)
        val m = re.find(attrs) ?: return ""
        val raw = m.groupValues[1].ifEmpty { m.groupValues[2].ifEmpty { m.groupValues[3] } }
        return decodeEntities(raw)
    }

    private fun classTokens(attrs: String): Set<String> =
        getAttr(attrs, "class").split(Regex("\\s+")).filter { it.isNotEmpty() }.toSet()

    private fun findTopLevel(html: String, tags: Set<String>, pred: (Tag, Set<String>) -> Boolean): List<Element> {
        val found = ArrayList<Element>()
        var pos = 0
        while (pos < html.length) {
            val lt = html.indexOf('<', pos)
            if (lt == -1) break
            val tag = readTag(html, lt) ?: run { pos = lt + 1; continue }
            if (tag.comment || tag.closing) { pos = tag.end; continue }
            if (tags.contains(tag.name) && pred(tag, classTokens(tag.attrs))) {
                val (cEnd, bEnd) = findClosing(html, tag)
                found.add(Element(tag.name, tag.attrs, html.substring(tag.contentStart, cEnd), tag.start, bEnd))
                pos = bEnd
            } else {
                pos = tag.end
            }
        }
        return found
    }

    private fun findFirst(html: String, tags: Set<String>, pred: (Tag, Set<String>) -> Boolean): Element? {
        var pos = 0
        while (pos < html.length) {
            val lt = html.indexOf('<', pos)
            if (lt == -1) break
            val tag = readTag(html, lt) ?: run { pos = lt + 1; continue }
            if (tag.comment || tag.closing) { pos = tag.end; continue }
            if (tags.contains(tag.name) && pred(tag, classTokens(tag.attrs))) {
                val (cEnd, bEnd) = findClosing(html, tag)
                return Element(tag.name, tag.attrs, html.substring(tag.contentStart, cEnd), tag.start, bEnd)
            }
            pos = tag.end
        }
        return null
    }

    private fun htmlToText(fragment: String): String {
        if (fragment.isEmpty()) return ""
        val cleaned = fragment
            .replace(Regex("<!--[\\s\\S]*?-->"), "")
            .replace(Regex("<script\\b[\\s\\S]*?</script>", RegexOption.IGNORE_CASE), "")
            .replace(Regex("<style\\b[\\s\\S]*?</style>", RegexOption.IGNORE_CASE), "")
            .replace(Regex("<br\\s*/?>", RegexOption.IGNORE_CASE), "\n")
            .replace(Regex("</(div|p|li|h[1-6]|tr)>", RegexOption.IGNORE_CASE), "\n")
            .replace(Regex("<[^>]+>"), "")
        return decodeEntities(cleaned)
            .replace("\r", "")
            .replace('\u00a0', ' ')
            .replace('\u202f', ' ')
            .replace(Regex("[ \\t]+\\n"), "\n")
            .replace(Regex("\\n[ \\t]+"), "\n")
            .replace(Regex("\\n{3,}"), "\n\n")
            .trim()
    }

    private fun resolveUri(rawSrc: String, baseFolder: String): String {
        val trimmed = rawSrc.trim()
        if (trimmed.isEmpty() || trimmed.startsWith("data:", true) || trimmed.startsWith("http://", true) || trimmed.startsWith("https://", true)) {
            return ""
        }
        val stripped = trimmed.replace(Regex("^file://", RegexOption.IGNORE_CASE), "")
        val decoded = try { URLDecoder.decode(stripped, "UTF-8") } catch (_: Throwable) { stripped }
        val clean = MediaStorage.normalizeMediaPath(decoded.substringBefore('#').substringBefore('?'))
        if (clean.isEmpty()) return ""
        val needsBase = stripped.startsWith("./") || stripped.startsWith("../") || RELATIVE_MEDIA_RE.containsMatchIn(clean)
        val combined = if (needsBase && baseFolder.isNotEmpty()) "$baseFolder/$clean" else clean
        val parts = ArrayList<String>()
        for (p in combined.split('/')) {
            when {
                p.isEmpty() || p == "." -> Unit
                p == ".." -> if (parts.isNotEmpty()) parts.removeAt(parts.lastIndex)
                else -> parts.add(p)
            }
        }
        val resolved = parts.joinToString("/")
        if (UI_ASSET_RE.containsMatchIn(resolved)) return ""
        val canonical = Regex("(?:^|/)((?:your_instagram_activity/)?messages/.*)$", RegexOption.IGNORE_CASE).find(resolved)
        return canonical?.groupValues?.get(1) ?: resolved
    }

    fun parseHtmlTimestamp(raw: String): Long {
        if (raw.isBlank()) return 0L
        val text = raw
            .replace('\u00a0', ' ')
            .replace('\u202f', ' ')
            .replace(Regex("\\b(a\\.m\\.|p\\.m\\.)", RegexOption.IGNORE_CASE)) { it.value.replace(".", "") }
            .replace(Regex("\\s+at\\s+", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("\\s+"), " ")
            .trim()

        val cal = Calendar.getInstance()
        val mdy = Regex("^([a-z]+)\\s+(\\d{1,2}),?\\s+(\\d{4}),?\\s+(\\d{1,2}):(\\d{2})(?::(\\d{2}))?\\s*(am|pm)?$", RegexOption.IGNORE_CASE).matchEntire(text)
        if (mdy != null) {
            val month = MONTHS[mdy.groupValues[1].lowercase(Locale.ROOT)]
            if (month != null) {
                var hour = mdy.groupValues[4].toInt()
                val mer = mdy.groupValues[7].lowercase(Locale.ROOT)
                if (mer == "pm" && hour < 12) hour += 12
                if (mer == "am" && hour == 12) hour = 0
                cal.clear()
                cal.set(
                    mdy.groupValues[3].toInt(),
                    month,
                    mdy.groupValues[2].toInt(),
                    hour,
                    mdy.groupValues[5].toInt(),
                    mdy.groupValues[6].toIntOrNull() ?: 0,
                )
                return cal.timeInMillis
            }
        }

        val dmy = Regex("^(\\d{1,2})\\s+([a-z]+),?\\s+(\\d{4}),?\\s+(\\d{1,2}):(\\d{2})(?::(\\d{2}))?\\s*(am|pm)?$", RegexOption.IGNORE_CASE).matchEntire(text)
        if (dmy != null) {
            val month = MONTHS[dmy.groupValues[2].lowercase(Locale.ROOT)]
            if (month != null) {
                var hour = dmy.groupValues[4].toInt()
                val mer = dmy.groupValues[7].lowercase(Locale.ROOT)
                if (mer == "pm" && hour < 12) hour += 12
                if (mer == "am" && hour == 12) hour = 0
                cal.clear()
                cal.set(
                    dmy.groupValues[3].toInt(),
                    month,
                    dmy.groupValues[1].toInt(),
                    hour,
                    dmy.groupValues[5].toInt(),
                    dmy.groupValues[6].toIntOrNull() ?: 0,
                )
                return cal.timeInMillis
            }
        }
        return 0L
    }

    private fun parseTitle(html: String, baseFolder: String): String {
        val header = findFirst(html, setOf("header")) { _, _ -> true }
        header?.let { h ->
            findFirst(h.inner, setOf("h1")) { _, _ -> true }?.let { h1 ->
                val t = CommonParser.fixEncoding(htmlToText(h1.inner))
                if (t.isNotEmpty() && !IGNORE_LABELS.contains(t.lowercase(Locale.ROOT))) return t
            }
        }
        findFirst(html, setOf("h1")) { _, _ -> true }?.let { h1 ->
            val t = CommonParser.fixEncoding(htmlToText(h1.inner))
            if (t.isNotEmpty() && !IGNORE_LABELS.contains(t.lowercase(Locale.ROOT))) return t
        }
        findFirst(html, setOf("title")) { _, _ -> true }?.let { titleEl ->
            val t = CommonParser.fixEncoding(htmlToText(titleEl.inner))
                .replace(Regex("\\s*\\|\\s*Instagram$", RegexOption.IGNORE_CASE), "").trim()
            if (t.isNotEmpty() && !IGNORE_LABELS.contains(t.lowercase(Locale.ROOT))) return t
        }
        if (baseFolder.isNotEmpty()) {
            val leaf = baseFolder.substringAfterLast('/')
            val cleaned = leaf.replace(Regex("_\\d{6,}$"), "").replace('_', ' ').trim()
            if (cleaned.isNotEmpty()) return cleaned
        }
        return ""
    }

    private fun findNestedA6g(html: String): List<Element> =
        findTopLevel(html, setOf("div", "section")) { _, cls -> cls.contains("_a6-g") }

    private fun collectLeafCards(cards: List<Element>): List<Element> {
        val leaves = ArrayList<Element>()
        for (c in cards) {
            val nested = findNestedA6g(c.inner)
            if (nested.isNotEmpty()) leaves.addAll(collectLeafCards(nested)) else leaves.add(c)
        }
        return leaves
    }

    fun parseInstagramHtmlExport(html: String, filePath: String = ""): List<JSONObject> {
        val normFile = MediaStorage.normalizeMediaPath(filePath)
        val baseFolder = normFile.substringBeforeLast('/', "")
        val defaultTitle = parseTitle(html, baseFolder)
        val mainEl = findFirst(html, setOf("main")) { _, _ -> true }
        val scope = mainEl?.inner ?: html

        val groups = ArrayList<Pair<String, List<Element>>>()
        val topCards = findNestedA6g(scope)
        if (topCards.isEmpty()) {
            val legacy = findTopLevel(scope, setOf("div", "section")) { _, cls ->
                cls.contains("_2lej") || (cls.contains("pam") && cls.contains("uiBoxWhite"))
            }
            if (legacy.isNotEmpty()) groups.add(defaultTitle to legacy)
        } else {
            val standalone = ArrayList<Element>()
            fun visit(cards: List<Element>) {
                for (card in cards) {
                    val nested = findNestedA6g(card.inner)
                    if (nested.isEmpty()) {
                        standalone.add(card)
                        continue
                    }
                    val intro = htmlToText(card.inner.substring(0, nested[0].start))
                    val reported = REPORTED_RE.find(intro)
                    if (reported != null) {
                        val leaves = collectLeafCards(nested)
                        if (leaves.isNotEmpty()) groups.add(CommonParser.fixEncoding(reported.groupValues[1].trim()) to leaves)
                        continue
                    }
                    visit(nested)
                }
            }
            visit(topCards)
            if (standalone.isNotEmpty()) groups.add(defaultTitle to standalone)
        }

        return groups.mapNotNull { (title, cards) -> parseCardGroup(title, cards, baseFolder) }
    }

    private fun parseCardGroup(title: String, cards: List<Element>, baseFolder: String): JSONObject? {
        val participants = LinkedHashSet<String>()
        val messages = ArrayList<JSONObject>()

        for (card in cards) {
            val headerEl = findFirst(card.inner, setOf("h2", "div", "header")) { _, cls ->
                cls.contains("_a6-h") || cls.contains("_2lek") || cls.contains("_2pio")
            }
            val bodyEl = findFirst(card.inner, setOf("div")) { _, cls ->
                cls.contains("_2let") || cls.contains("_a6-p")
            }
            val timeEl = findFirst(card.inner, setOf("div", "span", "footer")) { _, cls ->
                cls.contains("_a6-o") || cls.contains("_2lem")
            }
            val headerText = headerEl?.let { CommonParser.fixEncoding(htmlToText(it.inner)) }.orEmpty()
            val partMatch = Regex("^Participants:\\s*(.+)$", RegexOption.IGNORE_CASE).matchEntire(headerText)
                ?: bodyEl?.let { Regex("^Participants:\\s*(.+)$", RegexOption.IGNORE_CASE).matchEntire(htmlToText(it.inner)) }
            if (partMatch != null) {
                partMatch.groupValues[1].split(',').map { CommonParser.fixEncoding(it.trim()) }
                    .filter { it.isNotEmpty() }.forEach { participants.add(it) }
                continue
            }
            if (headerText.isEmpty() || IGNORE_LABELS.contains(headerText.lowercase(Locale.ROOT))) continue

            var bodyHtml = bodyEl?.inner.orEmpty()
            val reactions = JSONArray()
            val reactionLists = findTopLevel(bodyHtml, setOf("ul")) { _, cls ->
                cls.contains("_a6-q") || cls.contains("_tqp")
            }
            for (i in reactionLists.indices.reversed()) {
                val ul = reactionLists[i]
                bodyHtml = bodyHtml.substring(0, ul.start) + bodyHtml.substring(ul.end)
                for (li in findTopLevel(ul.inner, setOf("li")) { _, _ -> true }) {
                    val spans = findTopLevel(li.inner, setOf("span")) { _, _ -> true }
                    if (spans.size >= 2) {
                        val emoji = CommonParser.fixEncoding(htmlToText(spans[0].inner))
                        val actor = CommonParser.fixEncoding(htmlToText(spans[1].inner))
                        if (emoji.isNotEmpty()) {
                            reactions.put(JSONObject().put("reaction", emoji).put("actor", actor))
                        }
                    }
                }
            }

            val photos = JSONArray()
            val gifs = JSONArray()
            val videos = JSONArray()
            val audioFiles = JSONArray()
            var sticker: JSONObject? = null
            val mediaSet = HashSet<String>()

            for (img in findTopLevel(bodyHtml, setOf("img")) { _, _ -> true }) {
                val uri = resolveUri(getAttr(img.attrs, "src"), baseFolder)
                if (uri.isNotEmpty() && mediaSet.add(uri)) {
                    when {
                        Regex("/stickers?/", RegexOption.IGNORE_CASE).containsMatchIn(uri) && sticker == null ->
                            sticker = JSONObject().put("uri", uri)
                        uri.endsWith(".gif", true) || Regex("/gifs?/", RegexOption.IGNORE_CASE).containsMatchIn(uri) ->
                            gifs.put(JSONObject().put("uri", uri))
                        else -> photos.put(JSONObject().put("uri", uri))
                    }
                }
            }
            for (vid in findTopLevel(bodyHtml, setOf("video")) { _, _ -> true }) {
                var rawSrc = getAttr(vid.attrs, "src")
                if (rawSrc.isEmpty()) rawSrc = findFirst(vid.inner, setOf("source")) { _, _ -> true }?.let { getAttr(it.attrs, "src") }.orEmpty()
                val uri = resolveUri(rawSrc, baseFolder)
                if (uri.isNotEmpty() && mediaSet.add(uri)) videos.put(JSONObject().put("uri", uri))
            }
            for (aud in findTopLevel(bodyHtml, setOf("audio")) { _, _ -> true }) {
                var rawSrc = getAttr(aud.attrs, "src")
                if (rawSrc.isEmpty()) rawSrc = findFirst(aud.inner, setOf("source")) { _, _ -> true }?.let { getAttr(it.attrs, "src") }.orEmpty()
                val uri = resolveUri(rawSrc, baseFolder)
                if (uri.isNotEmpty() && mediaSet.add(uri)) audioFiles.put(JSONObject().put("uri", uri))
            }

            var share: JSONObject? = null
            for (a in findTopLevel(bodyHtml, setOf("a")) { _, _ -> true }) {
                val href = getAttr(a.attrs, "href").trim()
                if (href.startsWith("http://", true) || href.startsWith("https://", true)) {
                    val label = CommonParser.fixEncoding(htmlToText(a.inner))
                    share = JSONObject().put("link", href).put("share_text", if (label != href) label else "")
                    bodyHtml = bodyHtml.substring(0, a.start) + bodyHtml.substring(a.end)
                    break
                }
            }

            val stripped = bodyHtml
                .replace(Regex("<video\\b[\\s\\S]*?</video>", RegexOption.IGNORE_CASE), "")
                .replace(Regex("<audio\\b[\\s\\S]*?</audio>", RegexOption.IGNORE_CASE), "")
                .replace(Regex("<img\\b[^>]*>", RegexOption.IGNORE_CASE), "")
            var content = CommonParser.fixEncoding(htmlToText(stripped))
            if (share != null && content == share.optString("link")) content = ""
            val isUnsent = Regex("^(this message was unsent|you unsent a message|message unsent)$", RegexOption.IGNORE_CASE).matches(content)
            val timestamp = timeEl?.let { parseHtmlTimestamp(htmlToText(it.inner)) } ?: 0L

            val hasAnything = content.isNotEmpty() || photos.length() > 0 || gifs.length() > 0 ||
                videos.length() > 0 || audioFiles.length() > 0 || sticker != null ||
                share != null || reactions.length() > 0 || isUnsent
            if (!hasAnything) {
                if (timestamp > 0L) {
                    participants.add(headerText)
                    messages.add(
                        JSONObject().put("sender_name", headerText).put("timestamp_ms", timestamp)
                            .put("content", "").put("type", "Unavailable")
                    )
                }
                continue
            }

            participants.add(headerText)
            val obj = JSONObject()
                .put("sender_name", headerText)
                .put("timestamp_ms", timestamp)
                .put("content", content)
                .put("type", "Generic")
                .put("reactions", reactions)
                .put("photos", photos)
                .put("gifs", gifs)
                .put("videos", videos)
                .put("audio_files", audioFiles)
                .put("is_unsent", isUnsent)
            if (share != null) obj.put("share", share)
            if (sticker != null) obj.put("sticker", sticker)
            messages.add(obj)
        }

        if (messages.isEmpty()) return null
        val firstTs = messages.firstOrNull { it.optLong("timestamp_ms") > 0L }?.optLong("timestamp_ms") ?: 0L
        val lastTs = messages.lastOrNull { it.optLong("timestamp_ms") > 0L }?.optLong("timestamp_ms") ?: 0L
        if (firstTs > lastTs) messages.reverse()

        val pArr = JSONArray()
        participants.forEach { pArr.put(JSONObject().put("name", it)) }
        val mArr = JSONArray()
        messages.forEach { mArr.put(it) }
        return JSONObject().put("participants", pArr).put("title", title).put("messages", mArr)
    }
}
