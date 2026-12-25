package turbonzl.kit

import androidx.compose.foundation.background
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp

/** The page itself. Liquid Glass: the engine's four soft lights, so that glass has something to bend; the other styles are one colour. */
@Composable
fun Modifier.wash(): Modifier {
    val p = LocalPalette.current
    if (!LocalLook.current.glass) return background(p.bg)
    val d = p.dark
    return background(p.bg).drawBehind {
        fun light(x: Float, y: Float, wide: Float, high: Float, c: Color, a: Float) {
            val r = wide.dp.toPx()
            withTransform({ translate(size.width * x, size.height * y); scale(1f, high / wide, Offset.Zero) }) { drawCircle(Brush.radialGradient(listOf(c.copy(alpha = a), c.copy(alpha = 0f)), Offset.Zero, r), r, Offset.Zero) }
        }
        light(0.06f, -0.08f, 595f, 397f, p.accent, if (d) 0.40f else 0.46f)
        light(0.98f, 0.06f, 499f, 365f, p.top, if (d) 0.30f else 0.38f)
        light(0.62f, 1.12f, 555f, 397f, p.bad, if (d) 0.18f else 0.22f)
        light(0.30f, 0.60f, 384f, 288f, p.good, if (d) 0.10f else 0.16f)
    }
}
