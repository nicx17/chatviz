package com.example.parser

import com.example.model.ChatMessage
import com.example.model.ChatThread
import com.example.model.MediaRef
import com.example.util.MediaStorage
import java.util.Calendar
import java.util.Locale

object WhatsAppParser {
    private val LINE_RE = Regex("^\\[?(\\d{1,4})[./-](\\d{1,2})[./-](\\d{1,4}),?\\s+(\\d{1,2})[:.](\\d{2})(?:[:.](\\d{2}))?\\s*([AaPp]\\.?\\s?[Mm]\\.?)?\\]?\\s*(?:[-–]\\s+)?(.*)$")
    private val IOS_ATTACHED_RE = Regex("^<attached:\\s*([^>]+)>\\s*")
    private val ANDROID_ATTACHED_RE = Regex("^(\\S.*?\\.\\w{2,5}) \\(file attached\\)\\s*")
    private val OMITTED_RE = Regex("^(?:<Media omitted>|(image|video|audio|sticker|GIF|document) omitted)$", RegexOption.IGNORE_CASE)
    private val DELETED_RE = Regex("^(?:This message was deleted|You deleted this message)\\.?$", RegexOption.IGNORE_CASE)
    private val EDITED_SUFFIX_RE = Regex("\\s*<This message was edited>$")
    private val NOTICE_RE = Regex("end-to-end encrypted|security code|disappearing messages|blocked this contact|changed (?:their|your) phone number", RegexOption.IGNORE_CASE)
    private const val MARK = ": \u200e"

    private fun normalizeLine(line: String): String =
        line.replace(Regex("[\u200e\u200f\u202a-\u202e\ufeff]"), "")
            .replace('\u202f', ' ')
            .replace('\u00a0', ' ')

    fun looksLikeWhatsApp(text: String): Boolean {
        return text.lineSequence().take(20).any { LINE_RE.matches(normalizeLine(it)) }
    }

    fun titleFromFilename(name: String): String {
        val base = name.substringAfterLast('/').substringAfterLast('\\')
            .replace(Regex("\\.(txt|zip)$", RegexOption.IGNORE_CASE), "")
        return Regex("^WhatsApp Chat(?: with| -)\\s+(.+)$", RegexOption.IGNORE_CASE)
            .matchEntire(base)?.groupValues?.get(1)?.trim().orEmpty()
    }

    private fun detectDateOrder(triples: List<Triple<Int, Int, Int>>): String {
        if (triples.any { it.first > 31 }) return "YMD"
        if (triples.any { it.first > 12 }) return "DMY"
        if (triples.any { it.second > 12 }) return "MDY"
        val country = Locale.getDefault().country
        return if (country in setOf("US", "PH", "CA")) "MDY" else "DMY"
    }

    fun parseWhatsApp(text: String, title: String = ""): ChatThread? {
        data class Entry(val match: MatchResult, var rest: String, val marked: Boolean)

        val entries = ArrayList<Entry>()
        for (rawLine in text.split(Regex("\\r?\\n"))) {
            val line = normalizeLine(rawLine)
            val m = LINE_RE.matchEntire(line)
            if (m != null) {
                entries.add(Entry(m, m.groupValues[8], rawLine.contains(MARK)))
            } else if (entries.isNotEmpty()) {
                entries.last().rest += "\n$line"
            }
        }
        if (entries.isEmpty()) return null

        val order = detectDateOrder(
            entries.map {
                Triple(
                    it.match.groupValues[1].toInt(),
                    it.match.groupValues[2].toInt(),
                    it.match.groupValues[3].toInt(),
                )
            }
        )

        fun toTimestamp(m: MatchResult): Long {
            val a = m.groupValues[1].toInt()
            val b = m.groupValues[2].toInt()
            val c = m.groupValues[3].toInt()
            var (year, month, day) = when (order) {
                "YMD" -> Triple(a, b, c)
                "DMY" -> Triple(c, b, a)
                else -> Triple(c, a, b)
            }
            if (year < 100) year += 2000
            var hour = m.groupValues[4].toInt()
            val minute = m.groupValues[5].toInt()
            val second = m.groupValues[6].toIntOrNull() ?: 0
            val ampm = m.groupValues[7].lowercase(Locale.ROOT).replace(Regex("[.\\s]"), "")
            if (ampm == "pm" && hour < 12) hour += 12
            if (ampm == "am" && hour == 12) hour = 0
            val cal = Calendar.getInstance()
            cal.clear()
            cal.set(year, month - 1, day, hour, minute, second)
            return cal.timeInMillis
        }

        data class ParsedLine(val ts: Long, val sender: String, val text: String, val marked: Boolean)

        val parsed = entries.map { entry ->
            val ts = toTimestamp(entry.match)
            val body = entry.rest.trimEnd()
            val sep = body.indexOf(": ")
            val sender = if (sep > 0) body.substring(0, sep) else ""
            if (sender.isNotEmpty() && !Regex("[\"“”]").containsMatchIn(sender)) {
                ParsedLine(ts, sender, body.substring(sep + 2), entry.marked)
            } else {
                ParsedLine(ts, "", body, false)
            }
        }
        val realSenders = parsed.filter { it.sender.isNotEmpty() && !it.marked }.map { it.sender }.toSet()

        val rawMsgs = ArrayList<ChatMessage>(parsed.size)
        val deletedByYou = LinkedHashSet<String>()

        for (line in parsed) {
            val isMarkedEvent = line.marked &&
                !IOS_ATTACHED_RE.containsMatchIn(line.text) &&
                !OMITTED_RE.matches(line.text) &&
                !DELETED_RE.matches(line.text) &&
                (!realSenders.contains(line.sender) || NOTICE_RE.containsMatchIn(line.text))

            if (line.sender.isEmpty() || isMarkedEvent) {
                rawMsgs.add(ChatMessage(timestamp = line.ts, content = line.text, type = "System"))
                continue
            }

            var body = line.text.replace(EDITED_SUFFIX_RE, "")
            if (DELETED_RE.matches(body)) {
                if (body.startsWith("You ", true)) deletedByYou.add(line.sender)
                rawMsgs.add(ChatMessage(sender = line.sender, timestamp = line.ts, isUnsent = true))
                continue
            }

            val omitted = OMITTED_RE.matchEntire(body)
            if (omitted != null) {
                val kind = omitted.groupValues[1].lowercase(Locale.ROOT).ifEmpty { "image" }
                rawMsgs.add(
                    when (kind) {
                        "video" -> ChatMessage(sender = line.sender, timestamp = line.ts, videos = listOf(MediaRef("")))
                        "audio" -> ChatMessage(sender = line.sender, timestamp = line.ts, audioFiles = listOf(MediaRef("")))
                        "sticker" -> ChatMessage(sender = line.sender, timestamp = line.ts, sticker = MediaRef(""))
                        "document" -> ChatMessage(sender = line.sender, timestamp = line.ts, content = "[Document omitted]")
                        else -> ChatMessage(sender = line.sender, timestamp = line.ts, photos = listOf(MediaRef("")))
                    }
                )
                continue
            }

            val attached = IOS_ATTACHED_RE.find(body) ?: ANDROID_ATTACHED_RE.find(body)
            if (attached != null) {
                val file = attached.groupValues[1].trim()
                body = body.drop(attached.value.length).trim()
                val kind = MediaStorage.mediaKind(file)
                val msg = when {
                    kind == "photo" && Regex("STICKER|^STK-", RegexOption.IGNORE_CASE).containsMatchIn(file) ->
                        ChatMessage(sender = line.sender, timestamp = line.ts, content = body, sticker = MediaRef(file))
                    kind == "photo" ->
                        ChatMessage(sender = line.sender, timestamp = line.ts, content = body, photos = listOf(MediaRef(file)))
                    kind == "video" ->
                        ChatMessage(sender = line.sender, timestamp = line.ts, content = body, videos = listOf(MediaRef(file)))
                    kind == "audio" ->
                        ChatMessage(sender = line.sender, timestamp = line.ts, content = body, audioFiles = listOf(MediaRef(file)))
                    else ->
                        ChatMessage(sender = line.sender, timestamp = line.ts, content = "📎 $file${if (body.isNotEmpty()) "\n$body" else ""}")
                }
                rawMsgs.add(msg)
                continue
            }

            rawMsgs.add(ChatMessage(sender = line.sender, timestamp = line.ts, content = body))
        }

        val messages = CommonParser.finalizeMessages(rawMsgs)
        val participants = messages.filter { it.type != "System" && it.sender.isNotEmpty() }.map { it.sender }.distinct()
        val youConfident = deletedByYou.size == 1
        val you = if (youConfident) {
            deletedByYou.first()
        } else {
            CommonParser.mostFrequentSender(messages.filter { it.type != "System" }, participants.firstOrNull().orEmpty())
        }
        val chatTitle = title.ifEmpty {
            if (participants.size == 2 && youConfident) participants.firstOrNull { it != you }.orEmpty()
            else participants.joinToString(", ")
        }.ifEmpty { "WhatsApp Chat" }
        val firstTs = messages.firstOrNull()?.timestamp ?: 0L

        return ChatThread(
            id = CommonParser.chatId("whatsapp", participants, firstTs, chatTitle),
            title = chatTitle,
            platform = "whatsapp",
            participants = participants,
            you = you,
            youConfident = youConfident,
            messages = messages,
        )
    }
}
