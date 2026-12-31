package com.example.parser

import com.example.model.ChatMessage
import com.example.model.ChatReaction
import com.example.model.ChatThread
import com.example.model.MediaRef
import com.example.model.ReplyInfo
import com.example.model.ShareInfo
import com.example.util.MediaStorage
import org.json.JSONArray
import org.json.JSONObject

object InstagramParser {
    private val REACTION_RE = Regex("^Reacted (.+?) to your message\\s*$")
    private val LIKED_RE = Regex("^Liked a message\\s*$")

    fun isInstagramExport(obj: JSONObject): Boolean = obj.optJSONArray("messages") != null

    private fun parseMediaList(arr: JSONArray?): List<MediaRef> {
        if (arr == null) return emptyList()
        val list = ArrayList<MediaRef>()
        for (i in 0 until arr.length()) {
            val item = arr.optJSONObject(i) ?: continue
            val uri = MediaStorage.normalizeMediaPath(item.optString("uri"))
            if (uri.isNotEmpty()) list.add(MediaRef(uri))
        }
        return list
    }

    private fun classifyContent(content: String, sender: String, hasShare: Boolean): Triple<String?, String, String?> {
        REACTION_RE.matchEntire(content)?.let { match ->
            return Triple("Reaction", "", match.groupValues[1])
        }
        if (LIKED_RE.containsMatchIn(content)) {
            return Triple("Reaction", "", "❤️")
        }
        if (hasShare && sender.isNotEmpty() && content.startsWith(sender) && Regex("^.+ sent an attachment\\.?$").matches(content)) {
            return Triple("Share", "", null)
        }
        return Triple(null, content, null)
    }

    private fun parseMessage(msg: JSONObject, source: Int): ChatMessage {
        val sender = CommonParser.fixEncoding(msg.optString("sender_name"))
        val shareObj = msg.optJSONObject("share")
        val (overrideType, cleanContent, reactionEmoji) = classifyContent(
            CommonParser.fixEncoding(msg.optString("content")),
            sender,
            shareObj != null,
        )
        val reactionsArr = msg.optJSONArray("reactions")
        val reactions = if (reactionsArr != null) {
            (0 until reactionsArr.length()).mapNotNull { i ->
                val r = reactionsArr.optJSONObject(i) ?: return@mapNotNull null
                val emoji = CommonParser.fixEncoding(r.optString("reaction"))
                if (emoji.isEmpty()) null else ChatReaction(emoji, CommonParser.fixEncoding(r.optString("actor")))
            }
        } else {
            emptyList()
        }
        val photos = parseMediaList(msg.optJSONArray("photos")) + parseMediaList(msg.optJSONArray("gifs"))
        val videos = parseMediaList(msg.optJSONArray("videos"))
        val audio = parseMediaList(msg.optJSONArray("audio_files"))
        val stickerObj = msg.optJSONObject("sticker")
        val sticker = stickerObj?.optString("uri")?.let { MediaStorage.normalizeMediaPath(it) }
            ?.takeIf { it.isNotEmpty() }?.let { MediaRef(it) }
        val share = shareObj?.let {
            ShareInfo(
                link = it.optString("link"),
                text = CommonParser.fixEncoding(it.optString("share_text")),
            )
        }
        val repliedObj = msg.optJSONObject("replied_to")
        val repliedTo = repliedObj?.let {
            ReplyInfo(
                sender = CommonParser.fixEncoding(it.optString("sender_name")),
                content = CommonParser.fixEncoding(it.optString("content")),
            )
        }
        val rawType = msg.optString("type", "Generic").ifEmpty { "Generic" }
        val callDur = if (msg.has("call_duration") && !msg.isNull("call_duration")) msg.optInt("call_duration") else null

        return ChatMessage(
            sender = sender,
            timestamp = msg.optLong("timestamp_ms", 0L),
            content = cleanContent,
            type = overrideType ?: rawType,
            reaction = reactionEmoji,
            reactions = reactions,
            photos = photos,
            videos = videos,
            audioFiles = audio,
            share = share,
            sticker = sticker,
            repliedTo = repliedTo,
            isUnsent = msg.optBoolean("is_unsent", false),
            isCall = rawType == "Call",
            callDuration = callDur,
            source = source,
        )
    }

    fun parseInstagram(exports: List<JSONObject>): List<ChatThread> {
        data class Bucket(
            val participants: List<String>,
            val title: String,
            val unsorted: MutableList<ChatMessage> = ArrayList(),
        )

        val threads = LinkedHashMap<String, Bucket>()
        exports.forEachIndexed { source, raw ->
            val pArr = raw.optJSONArray("participants")
            val participants = if (pArr != null) {
                (0 until pArr.length()).mapNotNull { i ->
                    pArr.optJSONObject(i)?.optString("name")?.let { CommonParser.fixEncoding(it) }
                        ?.takeIf { it.isNotEmpty() }
                }
            } else {
                emptyList()
            }
            val title = CommonParser.fixEncoding(raw.optString("title")).ifEmpty {
                participants.joinToString(", ")
            }
            val sortedPeople = participants.sorted().joinToString("\u0000")
            val key = if (participants.size > 2) "$sortedPeople\u0001$title" else sortedPeople
            val bucket = threads.getOrPut(key) { Bucket(participants, title) }
            val msgs = raw.optJSONArray("messages")
            if (msgs != null) {
                for (i in 0 until msgs.length()) {
                    msgs.optJSONObject(i)?.let { bucket.unsorted.add(parseMessage(it, source)) }
                }
            }
        }

        val chats = threads.values.mapNotNull { bucket ->
            val messages = CommonParser.finalizeMessages(bucket.unsorted)
            if (messages.isEmpty()) return@mapNotNull null
            val allPeople = if (bucket.participants.isNotEmpty()) {
                bucket.participants
            } else {
                messages.map { it.sender }.filter { it.isNotEmpty() }.distinct()
            }
            val youConfident = allPeople.size == 2 && allPeople.contains(bucket.title)
            val you = if (youConfident) {
                allPeople.firstOrNull { it != bucket.title } ?: allPeople.firstOrNull().orEmpty()
            } else {
                CommonParser.mostFrequentSender(messages, allPeople.firstOrNull().orEmpty())
            }
            val firstTs = messages.firstOrNull()?.timestamp ?: 0L
            ChatThread(
                id = CommonParser.chatId("instagram", allPeople, firstTs, bucket.title),
                title = bucket.title.ifEmpty { "Instagram Chat" },
                platform = "instagram",
                participants = allPeople,
                you = you,
                youConfident = youConfident,
                messages = messages,
            )
        }.toMutableList()

        // Cross-thread majority detection for "you"
        if (chats.size > 1) {
            val counts = HashMap<String, Int>()
            for (chat in chats) {
                for (person in chat.participants.toSet()) {
                    if (person.isNotEmpty()) counts[person] = (counts[person] ?: 0) + 1
                }
            }
            val ranked = counts.entries.sortedByDescending { it.value }
            if (ranked.isNotEmpty()) {
                val (top, topCount) = ranked[0]
                val runnerUp = ranked.getOrNull(1)?.value ?: 0
                val isUnanimous = topCount == chats.size && topCount > runnerUp
                val isMajority = chats.size >= 3 && topCount.toDouble() / chats.size >= 0.75 && topCount > runnerUp
                if (isUnanimous || isMajority) {
                    for (i in chats.indices) {
                        if (chats[i].participants.contains(top)) {
                            chats[i] = chats[i].copy(you = top, youConfident = true)
                        }
                    }
                }
            }
        }
        return chats
    }
}
