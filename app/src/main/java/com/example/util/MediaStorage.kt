package com.example.util

import android.content.Context
import android.util.Base64
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.security.MessageDigest
import java.util.Locale

object MediaStorage {
    private const val MEDIA_DIR_NAME = "archive_media"
    private val PHOTO_EXT = Regex("\\.(jpe?g|png|gif|webp|heic|bmp)$", RegexOption.IGNORE_CASE)
    private val VIDEO_EXT = Regex("\\.(mp4|mov|3gp|m4v|webm|mkv)$", RegexOption.IGNORE_CASE)
    private val AUDIO_EXT = Regex("\\.(opus|ogg|m4a|mp3|aac|wav|amr|weba)$", RegexOption.IGNORE_CASE)
    private val STICKER_RE = Regex("sticker", RegexOption.IGNORE_CASE)

    private val MIME_MAP = mapOf(
        "jpg" to "image/jpeg",
        "jpeg" to "image/jpeg",
        "png" to "image/png",
        "gif" to "image/gif",
        "webp" to "image/webp",
        "heic" to "image/heic",
        "bmp" to "image/bmp",
        "mp4" to "video/mp4",
        "mov" to "video/quicktime",
        "3gp" to "video/3gpp",
        "m4v" to "video/mp4",
        "webm" to "video/webm",
        "mkv" to "video/x-matroska",
        "opus" to "audio/ogg",
        "ogg" to "audio/ogg",
        "m4a" to "audio/mp4",
        "mp3" to "audio/mpeg",
        "aac" to "audio/aac",
        "wav" to "audio/wav",
        "amr" to "audio/amr",
        "weba" to "audio/webm",
    )

    fun mediaDir(context: Context): File {
        val dir = File(context.cacheDir, MEDIA_DIR_NAME)
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    fun clearCache(context: Context) {
        val dir = File(context.cacheDir, MEDIA_DIR_NAME)
        if (dir.exists()) dir.deleteRecursively()
    }

    fun normalizeMediaPath(path: String?): String {
        if (path.isNullOrBlank()) return ""
        return path.replace('\\', '/')
            .replace(Regex("^(\\.\\/|\\/)+"), "")
            .trim()
    }

    fun mediaKind(filename: String): String = when {
        PHOTO_EXT.containsMatchIn(filename) -> "photo"
        VIDEO_EXT.containsMatchIn(filename) -> "video"
        AUDIO_EXT.containsMatchIn(filename) -> "audio"
        else -> "file"
    }

    fun classifyMediaKind(name: String, mime: String = "", isSticker: Boolean = false): String {
        if (isSticker || STICKER_RE.containsMatchIn(name)) return "sticker"
        val lowerMime = mime.lowercase(Locale.ROOT)
        if (lowerMime.startsWith("video/") || VIDEO_EXT.containsMatchIn(name)) return "video"
        if (lowerMime.startsWith("audio/") || AUDIO_EXT.containsMatchIn(name)) return "audio"
        return "image"
    }

    fun mediaPriorityRank(kind: String): Int = when (kind) {
        "sticker" -> 0
        "audio" -> 1
        "image" -> 2
        else -> 3
    }

    fun inferFeedKind(rawKind: String?, name: String, mime: String): String {
        val lower = rawKind?.lowercase(Locale.ROOT).orEmpty()
        if (lower == "video") return "video"
        if (lower == "image") return "image"
        if (mime.lowercase(Locale.ROOT).startsWith("video/")) return "video"
        if (VIDEO_EXT.containsMatchIn(name)) return "video"
        return "image"
    }

    fun mimeFor(filename: String): String {
        val ext = filename.substringAfterLast('.', "").lowercase(Locale.ROOT)
        return MIME_MAP[ext] ?: "application/octet-stream"
    }

    private fun extFromMimeOrName(mime: String, name: String): String {
        val nameExt = name.substringAfterLast('.', "").lowercase(Locale.ROOT)
        if (nameExt.length in 2..5 && MIME_MAP.containsKey(nameExt)) return nameExt
        return when {
            mime.contains("png") -> "png"
            mime.contains("webp") -> "webp"
            mime.contains("gif") -> "gif"
            mime.contains("mp4") -> "mp4"
            mime.contains("webm") -> "webm"
            mime.contains("quicktime") -> "mov"
            mime.contains("ogg") -> "ogg"
            mime.contains("mpeg") -> "mp3"
            mime.contains("m4a") || mime.contains("audio/mp4") -> "m4a"
            mime.contains("wav") -> "wav"
            mime.contains("jpeg") || mime.contains("jpg") -> "jpg"
            else -> "bin"
        }
    }

    private fun stableFileName(scope: String, name: String, mime: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("$scope|$name".toByteArray(Charsets.UTF_8))
        val hex = digest.take(12).joinToString("") { "%02x".format(it) }
        val ext = extFromMimeOrName(mime, name)
        return "$hex.$ext"
    }

    fun saveDataUrlToFile(
        context: Context,
        scope: String,
        name: String,
        dataUrl: String,
        fallbackMime: String = "",
    ): String? {
        if (!dataUrl.startsWith("data:")) return null
        val comma = dataUrl.indexOf(',')
        if (comma == -1) return null

        val header = dataUrl.substring(5, comma)
        val payload = dataUrl.substring(comma + 1)
        val isBase64 = Regex(";base64\\s*$", RegexOption.IGNORE_CASE).containsMatchIn(header)
        val mime = header.substringBefore(';').substringBefore(',').trim().ifEmpty { fallbackMime }

        return try {
            val outFile = File(mediaDir(context), stableFileName(scope, name, mime))
            val bytes = if (isBase64) {
                val compact = if (payload.any { it.isWhitespace() }) payload.filterNot { it.isWhitespace() } else payload
                Base64.decode(compact, Base64.DEFAULT)
            } else {
                java.net.URLDecoder.decode(payload, "UTF-8").toByteArray(Charsets.UTF_8)
            }
            FileOutputStream(outFile).use { it.write(bytes) }
            outFile.absolutePath
        } catch (_: Throwable) {
            null
        }
    }

    fun saveStreamToFile(
        context: Context,
        scope: String,
        name: String,
        input: InputStream,
        mime: String = mimeFor(name),
    ): String? {
        return try {
            val outFile = File(mediaDir(context), stableFileName(scope, name, mime))
            FileOutputStream(outFile).use { out ->
                val buf = ByteArray(16 * 1024)
                while (true) {
                    val read = input.read(buf)
                    if (read <= 0) break
                    out.write(buf, 0, read)
                }
            }
            outFile.absolutePath
        } catch (_: Throwable) {
            null
        }
    }
}
