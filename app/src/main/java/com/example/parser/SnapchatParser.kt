package com.example.parser

import com.example.model.ChatMessage
import com.example.model.ChatThread
import com.example.model.MediaRef
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

object SnapchatParser {
    private fun isSnapMsg(obj: JSONObject?): Boolean {
        return obj != null && obj.has("From") && (obj.has("Created") || obj.has("Created(microseconds)"))
    }

    fun isSnapchatExport(root: Any?): Boolean = extractConversations(root).isNotEmpty()

    private fun extractConversations(root: Any?): List<Pair<String, JSONArray>> {
        if (root is JSONArray) {
            return if (root.length() > 0 && isSnapMsg(root.optJSONObject(0))) {
                listOf("Unknown" to root)
            } else {
                emptyList()
            }
        }
        if (root !is JSONObject) return emptyList()
        val out = ArrayList<Pair<String, JSONArray>>()
        val keys = root.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            val arr = root.optJSONArray(k)
            if (arr != null && arr.length() > 0 && isSnapMsg(arr.optJSONObject(0))) {
                out.add(k to arr)
            }
        }
        return out
    }

    private fun parseTimestamp(msg: JSONObject): Long {
        val precise = msg.optLong("Created(microseconds)", 0L)
        if (precise > 0L) {
            return if (precise > 100_000_000_000_000L) precise / 1000L else precise
        }
        val created = msg.optString("Created")
        if (created.isNotEmpty()) {
            return try {
                val clean = created.replace(" UTC", "Z").replace(" ", "T")
                val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply {
                    timeZone = TimeZone.getTimeZone("UTC")
                }
                fmt.parse(clean)?.time ?: 0L
            } catch (_: Throwable) {
                0L
            }
        }
        return 0L
    }

    fun parseSnapchat(exports: List<Any>): List<ChatThread> {
        val byPartner = LinkedHashMap<String, MutableList<Pair<Int, JSONObject>>>()
        exports.forEachIndexed { source, data ->
            for ((partner, arr) in extractConversations(data)) {
                val list = byPartner.getOrPut(partner) { ArrayList() }
                for (i in 0 until arr.length()) {
                    arr.optJSONObject(i)?.let { list.add(source to it) }
                }
            }
        }

        return byPartner.entries.mapNotNull { (partner, pairs) ->
            val raw = pairs.filter { it.second.optString("From").isNotEmpty() }
            if (raw.isEmpty()) return@mapNotNull null

            val foundYou = raw.firstOrNull { it.second.optBoolean("IsSender", false) }?.second?.optString("From").orEmpty()
            val youConfident = foundYou.isNotEmpty()
            val you = foundYou.ifEmpty {
                raw.firstOrNull { it.second.optString("From") != partner }?.second?.optString("From").orEmpty()
                    .ifEmpty { "You" }
            }
            val groupTitle = raw.firstOrNull {
                it.second.has("Conversation Title") && !it.second.isNull("Conversation Title") &&
                    it.second.optString("Conversation Title").isNotEmpty()
            }?.second?.optString("Conversation Title").orEmpty()
            val senders = raw.map { it.second.optString("From") }.distinct()
            val participants = (listOf(you) + senders.filter { it != you } +
                if (groupTitle.isEmpty() && !senders.contains(partner) && partner != you) listOf(partner) else emptyList()).distinct()

            val msgs = raw.mapNotNull { (src, m) ->
                val mediaType = m.optString("Media Type")
                val isErased = m.optString("Status") == "STATUSERASEDMESSAGE" || mediaType == "NULL"
                var content = if (m.isNull("Content")) "" else m.optString("Content")
                if (mediaType == "MEDIA" || mediaType == "IMAGE" || mediaType == "VIDEO") {
                    val lower = content.lowercase(Locale.ROOT)
                    if (lower == "sent an image" || lower == "sent a video") content = ""
                }
                val type = if (mediaType.startsWith("STATUS") && content.isEmpty()) "System" else "Generic"
                if (type == "System" && content.isEmpty()) return@mapNotNull null
                ChatMessage(
                    sender = m.optString("From"),
                    timestamp = parseTimestamp(m),
                    content = content,
                    type = type,
                    photos = if (mediaType == "IMAGE" || mediaType == "MEDIA") listOf(MediaRef("")) else emptyList(),
                    videos = if (mediaType == "VIDEO") listOf(MediaRef("")) else emptyList(),
                    audioFiles = if (mediaType == "AUDIO") listOf(MediaRef("")) else emptyList(),
                    sticker = if (mediaType == "STICKER") MediaRef("") else null,
                    isUnsent = isErased,
                    source = src,
                )
            }
            val finalized = CommonParser.finalizeMessages(msgs)
            if (finalized.isEmpty()) return@mapNotNull null
            val title = groupTitle.ifEmpty { partner }
            ChatThread(
                id = CommonParser.chatId("snapchat", participants, finalized.first().timestamp, title),
                title = title,
                platform = "snapchat",
                participants = participants,
                you = you,
                youConfident = youConfident,
                messages = finalized,
            )
        }.sortedByDescending { it.messages.size }
    }
}
