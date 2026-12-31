package com.example.model

import androidx.compose.runtime.Immutable

@Immutable
data class ChatReaction(
    val emoji: String,
    val actor: String = "",
)

@Immutable
data class MediaRef(
    val uri: String,
)

@Immutable
data class ShareInfo(
    val link: String = "",
    val text: String = "",
)

@Immutable
data class ReplyInfo(
    val sender: String = "",
    val content: String = "",
)

@Immutable
data class ChatMessage(
    val id: Int = 0,
    val sender: String = "",
    val timestamp: Long = 0L,
    val content: String = "",
    val type: String = "Generic",
    val reaction: String? = null,
    val reactions: List<ChatReaction> = emptyList(),
    val photos: List<MediaRef> = emptyList(),
    val videos: List<MediaRef> = emptyList(),
    val audioFiles: List<MediaRef> = emptyList(),
    val share: ShareInfo? = null,
    val sticker: MediaRef? = null,
    val repliedTo: ReplyInfo? = null,
    val isUnsent: Boolean = false,
    val isCall: Boolean = false,
    val callDuration: Int? = null,
    val source: Int = 0,
) {
    fun isSentBy(you: String): Boolean = type != "System" && sender == you
}

@Immutable
data class ChatMeta(
    val id: String,
    val title: String,
    val platform: String = "instagram",
    val participants: List<String> = emptyList(),
    val you: String = "",
    val youConfident: Boolean = false,
    val firstTs: Long = 0L,
    val lastTs: Long = 0L,
    val messageCount: Int = 0,
    val mediaCount: Int = 0,
    val lastPreview: String = "",
)

@Immutable
data class ChatThread(
    val id: String,
    val title: String,
    val platform: String = "instagram",
    val participants: List<String> = emptyList(),
    val you: String = "",
    val youConfident: Boolean = false,
    val messages: List<ChatMessage> = emptyList(),
    val mediaFiles: Map<String, String> = emptyMap(), // normalized name -> local absolute file path
) {
    fun toMeta(extraMediaCount: Int = 0, preview: String = ""): ChatMeta = ChatMeta(
        id = id,
        title = title,
        platform = platform,
        participants = participants,
        you = you,
        youConfident = youConfident,
        firstTs = messages.firstOrNull()?.timestamp ?: 0L,
        lastTs = messages.lastOrNull()?.timestamp ?: 0L,
        messageCount = messages.size,
        mediaCount = (mediaFiles.size + extraMediaCount),
        lastPreview = preview,
    )
}

@Immutable
data class FeedMediaItem(
    val id: String,
    val name: String,
    val kind: String, // "image" | "video"
    val category: String = "media", // "posts" | "reels" | "stories" | "archived" | "profile" | "media"
    val timestamp: Long = 0L,
    val localPath: String? = null,
    val remoteUrl: String? = null,
    val lowUrl: String? = null,
) {
    val displaySource: String?
        get() = localPath ?: remoteUrl ?: lowUrl
}

@Immutable
data class FeedInteraction(
    val liked: Boolean = false,
    val saved: Boolean = false,
    val reaction: String = "",
)

enum class ChatMediaKind { PHOTO, VIDEO, AUDIO }

@Immutable
data class ChatMediaEntry(
    val uri: String,
    val kind: ChatMediaKind,
    val sender: String,
    val timestamp: Long,
    val localPath: String?,
)

@Immutable
data class ChatStats(
    val totalMessages: Int,
    val sentByYou: Int,
    val sentByOther: Int,
    val photos: Int,
    val videos: Int,
    val audioFiles: Int,
    val firstMessage: Long?,
    val lastMessage: Long?,
)

enum class AppThemePreset(val id: String, val label: String) {
    DARK("dark", "Dark"),
    AMOLED("amoled", "Super dark"),
    MIDNIGHT("midnight", "Midnight"),
    MOCHA("mocha", "Mocha"),
    LIGHT("light", "Light"),
}

enum class AppAccentPreset(val id: String, val label: String) {
    BLUE("blue", "Blue"),
    VIOLET("violet", "Violet"),
    PINK("pink", "Pink"),
    RED("red", "Red"),
    ORANGE("orange", "Orange"),
    GREEN("green", "Green"),
    TEAL("teal", "Teal"),
}

@Immutable
data class AppearanceState(
    val theme: AppThemePreset = AppThemePreset.DARK,
    val accent: AppAccentPreset = AppAccentPreset.BLUE,
)

@Immutable
data class AiMessage(
    val id: String,
    val role: String, // "user" | "assistant" | "error"
    val content: String,
    val timestamp: Long = System.currentTimeMillis(),
)

enum class InstaTab { HOME, REELS, MESSAGES }

enum class BubblePosition { SOLO, FIRST, MIDDLE, LAST }
