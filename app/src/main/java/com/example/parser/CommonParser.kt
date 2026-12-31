package com.example.parser

import com.example.model.ChatMessage
import com.example.model.ChatThread
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction

object CommonParser {
    /**
     * Fixes Instagram's Latin-1-over-UTF-8 mojibake encoding bug.
     */
    fun fixEncoding(text: String?): String {
        if (text.isNullOrEmpty()) return ""
        var needsFix = false
        for (ch in text) {
            val code = ch.code
            if (code > 255) return text
            if (code > 127) needsFix = true
        }
        if (!needsFix) return text
        return try {
            val bytes = ByteArray(text.length) { i -> text[i].code.toByte() }
            val decoder = Charsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
            decoder.decode(ByteBuffer.wrap(bytes)).toString()
        } catch (_: CharacterCodingException) {
            text
        }
    }

    private fun messageKey(msg: ChatMessage): String {
        val uris = buildString {
            msg.photos.forEach { append(it.uri).append(',') }
            msg.videos.forEach { append(it.uri).append(',') }
            msg.audioFiles.forEach { append(it.uri).append(',') }
            msg.sticker?.let { append(it.uri) }
        }
        return "${msg.timestamp}|${msg.sender}|${msg.type}|${msg.content}|$uris|${msg.share?.link.orEmpty()}"
    }

    fun dedupeMessages(messages: List<ChatMessage>): List<ChatMessage> {
        val kept = HashMap<String, Int>()
        val perSource = HashMap<String, Int>()
        val deduped = ArrayList<ChatMessage>(messages.size)
        for (msg in messages) {
            val key = messageKey(msg)
            val sourceKey = "${msg.source}|$key"
            val seen = (perSource[sourceKey] ?: 0) + 1
            perSource[sourceKey] = seen
            if (seen > (kept[key] ?: 0)) {
                kept[key] = seen
                deduped.add(msg)
            }
        }
        return deduped
    }

    fun finalizeMessages(messages: List<ChatMessage>): List<ChatMessage> {
        val sorted = dedupeMessages(messages).sortedBy { it.timestamp }
        return sorted.mapIndexed { idx, msg -> msg.copy(id = idx, source = 0) }
    }

    fun mostFrequentSender(messages: List<ChatMessage>, fallback: String = ""): String {
        val counts = HashMap<String, Int>()
        for (msg in messages) {
            if (msg.sender.isNotEmpty()) {
                counts[msg.sender] = (counts[msg.sender] ?: 0) + 1
            }
        }
        return counts.maxByOrNull { it.value }?.key ?: fallback
    }

    /**
     * FNV-1a 32-bit hash for deterministic chat IDs across imports.
     */
    fun hashString(str: String): String {
        var h = 0x811c9dc5.toInt()
        for (ch in str) {
            h = h xor ch.code
            h *= 0x01000193
        }
        return java.lang.Long.toHexString(h.toLong() and 0xffffffffL).padStart(8, '0')
    }

    fun chatId(platform: String, participants: List<String>, firstTs: Long, title: String): String {
        val people = participants.sorted().joinToString("\u0000")
        return "$platform-${hashString("$platform|$people|$firstTs|$title")}"
    }

    fun lastMessagePreview(messages: List<ChatMessage>): String {
        for (i in messages.indices.reversed()) {
            val m = messages[i]
            if (m.content.isNotEmpty()) return m.content
            if (m.isUnsent) return "Message unsent"
            if (m.type == "Unavailable") return "Attachment unavailable"
            if (m.type == "Reaction") return "Reacted ${m.reaction.orEmpty()}".trim()
            if (m.photos.isNotEmpty()) return if (m.photos.size > 1) "Sent ${m.photos.size} photos" else "Sent a photo"
            if (m.videos.isNotEmpty()) return if (m.videos.size > 1) "Sent ${m.videos.size} videos" else "Sent a video"
            if (m.audioFiles.isNotEmpty()) return "Sent a voice message"
            if (m.sticker != null) return "Sent a sticker"
            if (m.share != null) return "Shared a link"
            if (m.isCall) return "Call"
        }
        return ""
    }

    fun ChatThread.preview(): String = lastMessagePreview(messages)
}
