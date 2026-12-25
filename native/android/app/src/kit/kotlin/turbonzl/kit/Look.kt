// The engine's six UI styles as plain values (shapes, fills, type), read off their stylesheets in turboengine themes/themes/*/style.css.
package turbonzl.kit

import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

enum class Tab { PILL, TEXT, UNDERLINE }

/** `font`: an asset, a family Android has, or "" for its own Roboto. `widgets`: the nearest style the widgets know (WidgetThemes). */
class Look(
    val id: String, val label: String, val font: String, val card: Dp, val control: Dp, val bar: Dp, val tick: Dp, val gap: Dp,
    val titleSize: TextUnit, val titleWeight: FontWeight, val tab: Tab, val widgets: String = id, val glass: Boolean = false, val grouped: Boolean = false,
    val cardFill: Palette.() -> Color, val cardLine: Palette.() -> Color? = { null },
    val tonal: Palette.() -> Color, val tonalLine: Palette.() -> Color? = { null },
    val strong: Palette.() -> Color = { accent }, val strongInk: Palette.() -> Color = { accentInk }, val strongLine: Palette.() -> Color? = { null },
    val menu: Dp, val field: Dp = minOf(card, 16.dp), val menuFill: Palette.() -> Color, val menuLine: Palette.() -> Color? = { null },
    val barFill: Palette.() -> Color, val tabInk: Palette.() -> Color = { fg },
    val tickFill: Palette.() -> Color = { accent }, val tickInk: Palette.() -> Color = { accentInk },
)

private fun Color.at(a: Float, over: Color) = copy(alpha = a).compositeOver(over)
private val PILL = 100.dp

val LOOKS = listOf(
    Look("liquid", "Liquid Glass", "Geist.ttf", 24.dp, PILL, 28.dp, 7.dp, 8.dp, 28.sp, FontWeight.Bold, Tab.PILL, glass = true,
        cardFill = { surface.copy(alpha = if (dark) 0.46f else 0.62f) }, tonal = { fg.copy(alpha = 0.10f) }, menu = 24.dp, field = 16.dp, menuFill = { surface }, barFill = { surface }),
    Look("expressive", "Expressive", "", 28.dp, PILL, 28.dp, 6.dp, 3.dp, 34.sp, FontWeight.ExtraBold, Tab.PILL, grouped = true,
        cardFill = { ex.s1 }, tonal = { ex.sc }, menu = 24.dp, field = 24.dp, menuFill = { ex.s3 }, barFill = { ex.s2 }, tabInk = { ex.onSc }),
    Look("groove", "Groove", "sans-serif-light", 0.dp, 0.dp, 0.dp, 0.dp, 6.dp, 42.sp, FontWeight.Light, Tab.TEXT, widgets = "zune",
        cardFill = { raised.copy(alpha = 0.55f) }, tonal = { Color.Transparent }, tonalLine = { fg.copy(alpha = 0.7f) }, strongLine = { accent }, menu = 0.dp, menuFill = { surface }, menuLine = { fg.copy(alpha = 0.3f) }, barFill = { surface }, tabInk = { accent }),
    Look("jam", "Jam", "AlbertSans.ttf", 8.dp, PILL, 12.dp, 4.dp, 6.dp, 30.sp, FontWeight.ExtraBold, Tab.TEXT, widgets = "spotify",
        cardFill = { raised }, tonal = { Color.Transparent }, tonalLine = { fg.copy(alpha = 0.45f) }, strongInk = { if (dark) Color.Black else accentInk }, menu = 4.dp, menuFill = { raised }, menuLine = { fg.copy(alpha = 0.08f) }, barFill = { surface }, tabInk = { fg }, tickInk = { if (dark) Color.Black else accentInk }),
    Look("play", "Play", "", 12.dp, 18.dp, 16.dp, 3.dp, 6.dp, 28.sp, FontWeight.Bold, Tab.TEXT,
        cardFill = { surface }, cardLine = { line }, tonal = { fg.copy(alpha = 0.10f) }, strong = { fg }, strongInk = { bg }, menu = 12.dp, menuFill = { raised }, barFill = { raised }, tabInk = { accent }, tickFill = { fg }, tickInk = { bg }),
    Look("wired", "Wired", "", 2.dp, 2.dp, 2.dp, 2.dp, 6.dp, 26.sp, FontWeight.Light, Tab.UNDERLINE,
        cardFill = { surface }, cardLine = { fg.copy(alpha = 0.12f) }, tonal = { fg.at(0.14f, surface) }, tonalLine = { fg.copy(alpha = 0.14f) }, strong = { fg.at(0.14f, surface) }, strongInk = { fg }, strongLine = { accent },
        menu = 2.dp, menuFill = { surface }, menuLine = { fg.copy(alpha = 0.16f) }, barFill = { surface }, tabInk = { accent }, tickFill = { Color.Transparent }, tickInk = { accent }),
)
fun lookOf(id: String) = LOOKS.firstOrNull { it.id == id } ?: LOOKS.first()

val LocalLook = staticCompositionLocalOf { LOOKS.first() }
