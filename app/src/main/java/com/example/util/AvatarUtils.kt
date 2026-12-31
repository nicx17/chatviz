package com.example.util

import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import com.example.model.FeedMediaItem
import kotlin.math.abs

object AvatarUtils {
    private val gradients: List<Pair<Color, Color>> = listOf(
        Color(0xFFF43F5E) to Color(0xFFF97316), // rose -> orange
        Color(0xFF8B5CF6) to Color(0xFFD946EF), // violet -> fuchsia
        Color(0xFF0EA5E9) to Color(0xFF6366F1), // sky -> indigo
        Color(0xFF10B981) to Color(0xFF14B8A6), // emerald -> teal
        Color(0xFFF59E0B) to Color(0xFFEC4899), // amber -> pink
        Color(0xFF06B6D4) to Color(0xFF2563EB), // cyan -> blue
        Color(0xFFEC4899) to Color(0xFFE11D48), // pink -> rose
        Color(0xFF6366F1) to Color(0xFF9333EA), // indigo -> purple
    )

    private fun hashName(name: String): Int {
        var hash = 0
        for (ch in name) {
            hash = ((hash shl 5) - hash) + ch.code
        }
        return abs(hash)
    }

    fun colorsFor(name: String): Pair<Color, Color> {
        return gradients[hashName(name) % gradients.size]
    }

    fun brushFor(name: String): Brush {
        val (start, end) = colorsFor(name)
        return Brush.linearGradient(colors = listOf(start, end))
    }

    fun initial(name: String): String {
        val trimmed = name.trim()
        if (trimmed.isEmpty()) return "?"
        val firstCodePoint = trimmed.codePointAt(0)
        return String(Character.toChars(firstCodePoint)).uppercase()
    }

    fun findOwnerProfileSource(feedMedia: List<FeedMediaItem>): String? {
        return feedMedia.firstOrNull {
            it.category == "profile" && it.kind == "image" && !it.displaySource.isNullOrBlank()
        }?.displaySource
    }
}
