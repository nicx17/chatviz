package com.example.util

import com.example.model.BubblePosition
import com.example.model.ChatMediaEntry
import com.example.model.ChatMediaKind
import com.example.model.ChatMessage
import com.example.model.ChatStats
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.roundToLong

object LayoutUtils {
    private const val GROUP_MS = 60_000L
    private const val GAP_MS = 15 * 60_000L

    fun isEvent(msg: ChatMessage): Boolean = msg.type == "System" || msg.type == "Reaction"

    fun getBubblePosition(messages: List<ChatMessage>, index: Int): BubblePosition {
        val msg = messages[index]
        val prev = messages.getOrNull(index - 1)
        val next = messages.getOrNull(index + 1)

        val sameAsPrev = prev != null &&
            !isEvent(prev) &&
            prev.sender == msg.sender &&
            (msg.timestamp - prev.timestamp) < GROUP_MS

        val sameAsNext = next != null &&
            !isEvent(next) &&
            next.sender == msg.sender &&
            (next.timestamp - msg.timestamp) < GROUP_MS

        return when {
            sameAsPrev && sameAsNext -> BubblePosition.MIDDLE
            sameAsPrev -> BubblePosition.LAST
            sameAsNext -> BubblePosition.FIRST
            else -> BubblePosition.SOLO
        }
    }

    private fun dayNumber(ts: Long): Long {
        val cal = Calendar.getInstance()
        cal.timeInMillis = ts
        val utc = Calendar.getInstance(TimeZone.getTimeZone("UTC"))
        utc.clear()
        utc.set(cal.get(Calendar.YEAR), cal.get(Calendar.MONTH), cal.get(Calendar.DAY_OF_MONTH))
        return (utc.timeInMillis.toDouble() / 86_400_000.0).roundToLong()
    }

    fun getDateSeparator(messages: List<ChatMessage>, index: Int): String? {
        val msg = messages[index]
        val prev = messages.getOrNull(index - 1)
        if (msg.timestamp <= 0L) return null
        if (prev == null || prev.timestamp <= 0L || dayNumber(msg.timestamp) != dayNumber(prev.timestamp)) {
            return formatDateHeader(msg.timestamp)
        }
        return null
    }

    fun getTimeGap(messages: List<ChatMessage>, index: Int): String? {
        val msg = messages[index]
        val prev = messages.getOrNull(index - 1) ?: return null
        if (msg.timestamp <= 0L || prev.timestamp <= 0L) return null
        if (msg.timestamp - prev.timestamp > GAP_MS) {
            return formatTimestamp(msg.timestamp)
        }
        return null
    }

    fun formatDateHeader(timestamp: Long, now: Long = System.currentTimeMillis()): String {
        if (timestamp <= 0L) return ""
        val diffDays = dayNumber(now) - dayNumber(timestamp)
        val date = Date(timestamp)
        if (diffDays == 0L) return "Today"
        if (diffDays == 1L) return "Yesterday"
        if (diffDays in 2L..6L) {
            return SimpleDateFormat("EEEE", Locale.getDefault()).format(date)
        }
        val calDate = Calendar.getInstance().apply { timeInMillis = timestamp }
        val calNow = Calendar.getInstance().apply { timeInMillis = now }
        return if (calDate.get(Calendar.YEAR) == calNow.get(Calendar.YEAR)) {
            SimpleDateFormat("MMMM d", Locale.getDefault()).format(date)
        } else {
            SimpleDateFormat("MMMM d, yyyy", Locale.getDefault()).format(date)
        }
    }

    fun formatTimestamp(timestamp: Long): String {
        if (timestamp <= 0L) return ""
        return SimpleDateFormat("h:mm a", Locale.getDefault()).format(Date(timestamp))
    }

    fun formatShortDate(timestamp: Long): String {
        if (timestamp <= 0L) return "--"
        return SimpleDateFormat("MMM d, yyyy", Locale.getDefault()).format(Date(timestamp))
    }

    fun formatFeedDate(timestamp: Long): String {
        if (timestamp <= 0L) return ""
        return SimpleDateFormat("MMM yyyy", Locale.getDefault()).format(Date(timestamp))
    }

    fun formatCategory(category: String): String = when (category.lowercase(Locale.ROOT)) {
        "posts" -> "Post"
        "reels" -> "Reel"
        "stories" -> "Story archive"
        "archived" -> "Archived"
        "profile" -> "Profile"
        else -> "Media"
    }

    fun fileLabel(path: String): String {
        val leaf = path.substringAfterLast('/')
        return leaf.replace(Regex("\\.[^.]+$"), "")
            .replace(Regex("[_-]+"), " ")
            .trim()
            .ifEmpty { "Media" }
    }

    fun findIndexAtOrAfter(messages: List<ChatMessage>, timestamp: Long): Int {
        if (messages.isEmpty()) return 0
        var lo = 0
        var hi = messages.size - 1
        while (lo < hi) {
            val mid = (lo + hi) ushr 1
            if (messages[mid].timestamp < timestamp) {
                lo = mid + 1
            } else {
                hi = mid
            }
        }
        return lo
    }

    fun computeStats(messages: List<ChatMessage>, you: String): ChatStats {
        var sentByYou = 0
        var sentByOther = 0
        var photos = 0
        var videos = 0
        var audioFiles = 0
        for (m in messages) {
            if (isEvent(m)) continue
            if (m.isSentBy(you)) sentByYou++ else sentByOther++
            photos += m.photos.size
            videos += m.videos.size
            audioFiles += m.audioFiles.size
        }
        return ChatStats(
            totalMessages = sentByYou + sentByOther,
            sentByYou = sentByYou,
            sentByOther = sentByOther,
            photos = photos,
            videos = videos,
            audioFiles = audioFiles,
            firstMessage = messages.firstOrNull()?.timestamp?.takeIf { it > 0L },
            lastMessage = messages.lastOrNull()?.timestamp?.takeIf { it > 0L },
        )
    }

    /**
     * Extracts all media attachments belonging strictly to one chat, deduped
     * by normalized URI, newest-first for the Google Photos-style 3-per-row grid.
     */
    fun extractChatMedia(
        messages: List<ChatMessage>,
        mediaLookup: (String) -> String?,
    ): List<ChatMediaEntry> {
        val seen = HashSet<String>()
        val result = ArrayList<ChatMediaEntry>()
        for (i in messages.indices.reversed()) {
            val msg = messages[i]
            for (p in msg.photos) {
                val uri = MediaStorage.normalizeMediaPath(p.uri)
                if (uri.isNotEmpty() && seen.add(uri)) {
                    result.add(
                        ChatMediaEntry(
                            uri = uri,
                            kind = ChatMediaKind.PHOTO,
                            sender = msg.sender,
                            timestamp = msg.timestamp,
                            localPath = mediaLookup(uri),
                        )
                    )
                }
            }
            for (v in msg.videos) {
                val uri = MediaStorage.normalizeMediaPath(v.uri)
                if (uri.isNotEmpty() && seen.add(uri)) {
                    result.add(
                        ChatMediaEntry(
                            uri = uri,
                            kind = ChatMediaKind.VIDEO,
                            sender = msg.sender,
                            timestamp = msg.timestamp,
                            localPath = mediaLookup(uri),
                        )
                    )
                }
            }
            for (a in msg.audioFiles) {
                val uri = MediaStorage.normalizeMediaPath(a.uri)
                if (uri.isNotEmpty() && seen.add(uri)) {
                    result.add(
                        ChatMediaEntry(
                            uri = uri,
                            kind = ChatMediaKind.AUDIO,
                            sender = msg.sender,
                            timestamp = msg.timestamp,
                            localPath = mediaLookup(uri),
                        )
                    )
                }
            }
        }
        return result
    }

    fun formatDuration(seconds: Int): String {
        val mins = seconds / 60
        val secs = seconds % 60
        return "${mins}m ${secs}s"
    }

    fun seededShuffleIndices(size: Int, seed: Int): List<Int> {
        val arr = (0 until size).toMutableList()
        var state = seed.toUInt()
        for (i in arr.size - 1 downTo 1) {
            state = state * 1664525u + 1013904223u
            val j = ((state.toDouble() / 4294967296.0) * (i + 1)).toInt().coerceIn(0, i)
            val tmp = arr[i]
            arr[i] = arr[j]
            arr[j] = tmp
        }
        return arr
    }
}
