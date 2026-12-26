// The bar that says where a video is: every look draws its own, as the engine's web code does (--rng-* in each look's style.css; Expressive: effects/m3eSeek.ts).
// It always lies on a video, so the part to come is white and see-through whatever the colours are.
package app.turboviewer.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.unit.dp
import androidx.compose.ui.util.lerp
import com.kyant.backdrop.backdrops.layerBackdrop
import com.kyant.backdrop.backdrops.rememberBackdrop
import com.kyant.backdrop.backdrops.rememberLayerBackdrop
import com.kyant.backdrop.drawBackdrop
import com.kyant.backdrop.effects.blur
import com.kyant.backdrop.effects.lens
import com.kyant.backdrop.highlight.Highlight
import com.kyant.backdrop.shadow.InnerShadow
import com.kyant.backdrop.shadow.Shadow
import com.kyant.shapes.Capsule
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.min
import kotlin.math.sin
import kotlinx.coroutines.delay
import turbonzl.kit.LocalLook
import turbonzl.kit.LocalPalette

/** Press anywhere on it and drag; the video follows when it is let go. `moving` while the finger is down, `done` with where it was let go. */
@Composable
fun SeekBar(value: Float, playing: Boolean, moving: (Float) -> Unit, done: (Float) -> Unit) {
    val at = value.coerceIn(0f, 1f)
    var held by remember { mutableStateOf(false) }
    val move by rememberUpdatedState(moving); val end by rememberUpdatedState(done)
    Box(Modifier.fillMaxWidth().height(40.dp).semantics { contentDescription = "Seek"; progressBarRangeInfo = ProgressBarRangeInfo(at, 0f..1f); setProgress { end(it.coerceIn(0f, 1f)); true } }.pointerInput(Unit) {
        awaitEachGesture {
            val d = awaitFirstDown(); d.consume(); held = true
            var x = (d.position.x / size.width).coerceIn(0f, 1f); move(x)
            while (true) { val c = awaitPointerEvent().changes.firstOrNull { it.id == d.id } ?: break; c.consume(); if (!c.pressed) break; x = (c.position.x / size.width).coerceIn(0f, 1f); move(x) }
            held = false; end(x)
        }
    }, contentAlignment = Alignment.Center) { Bar(at, playing, held) }
}
@Composable
private fun Bar(at: Float, playing: Boolean, held: Boolean) { val look = LocalLook.current; when { look.expressive -> Cookie(at, playing, held); look.glass -> Pill(at, held); else -> Plain(look.id, at, held) } }

/**
 * The same bar for a Short, where it must not take room (owner, 26 Dec): a thin line that grows into the look's own bar while it is dragged or held.
 * A tap on it is the Short's (pause) and a swipe up or down goes to the next one, so nothing there is taken by accident.
 */
@Composable
fun SeekLine(value: Float, playing: Boolean, grab: (Boolean) -> Unit, done: (Float) -> Unit) {
    val p = LocalPalette.current; var held by remember { mutableStateOf(false) }; var to by remember { mutableStateOf<Float?>(null) }
    val at = (to ?: value).coerceIn(0f, 1f); val grow = remember { Animatable(0f) }
    val take by rememberUpdatedState(grab); val end by rememberUpdatedState(done)
    LaunchedEffect(held) { grow.animateTo(if (held) 1f else 0f, spring(dampingRatio = if (held) 0.7f else 1f, stiffness = 900f)) }
    // the page needs a moment to go there; until then the line stays where it was let go
    LaunchedEffect(held, to) { if (!held && to != null) { delay(600); to = null } }
    DisposableEffect(Unit) { onDispose { take(false) } }
    Box(Modifier.fillMaxWidth().height(24.dp).semantics { contentDescription = "Seek"; progressBarRangeInfo = ProgressBarRangeInfo(at, 0f..1f); setProgress { end(it.coerceIn(0f, 1f)); true } }.pointerInput(Unit) {
        awaitEachGesture {
            val d = awaitFirstDown(); val slop = viewConfiguration.touchSlop; var x = d.position.x
            while (true) {
                val e = nextOrStill(180L) ?: break
                val c = e.changes.firstOrNull { it.id == d.id } ?: return@awaitEachGesture; val m = c.position - d.position
                if (c.isConsumed) return@awaitEachGesture
                if (abs(m.x) > slop && abs(m.x) >= abs(m.y)) { c.consume(); x = c.position.x; if (c.pressed) break; end((x / size.width).coerceIn(0f, 1f)); return@awaitEachGesture }
                if (!c.pressed || abs(m.y) > slop) return@awaitEachGesture
            }
            held = true; take(true); to = (x / size.width).coerceIn(0f, 1f); var up = false
            try {
                while (!up) { val c = awaitPointerEvent().changes.firstOrNull { it.id == d.id } ?: break; val gone = c.isConsumed /* a touch taken away comes as an up already used */; c.consume(); to = (c.position.x / size.width).coerceIn(0f, 1f); if (!c.pressed) { if (gone) break; up = true } }
                if (up) to?.let { end(it) } else to = null
            } finally { held = false; take(false) }
        }
    }, contentAlignment = Alignment.BottomCenter) {
        Canvas(Modifier.fillMaxSize()) {
            val k = grow.value.coerceIn(0f, 1f); val high = lerp(2.5f, 6f, k) * density; val y = size.height - lerp(4f, 16f, k) * density - high / 2; val r = CornerRadius(high / 2)
            drawRoundRect(TRACK, Offset(0f, y), Size(size.width, high), r, alpha = 1 - k); drawRoundRect(p.accent, Offset(0f, y), Size((size.width * at).coerceAtLeast(high), high), r, alpha = 1 - k)
        }
        if (held || grow.value > 0.01f) Box(Modifier.fillMaxWidth().requiredHeight(40.dp).graphicsLayer { val k = grow.value; alpha = k.coerceIn(0f, 1f); scaleY = lerp(0.2f, 1f, k); translationY = lerp(8f, -4f, k) * density }, contentAlignment = Alignment.Center) { Bar(at, playing, held) }
    }
}

private val TRACK = Color.White.copy(alpha = 0.3f)

/** Groove: a line with an upright block. Jam: a round line with a white dot. Play: a square line with a dot in the colour. Wired: a hair line with a ring round its dot. */
@Composable
private fun Plain(look: String, at: Float, held: Boolean) {
    val p = LocalPalette.current; val press = remember { Animatable(0f) }
    LaunchedEffect(held) { press.animateTo(if (held) 1f else 0f, spring(dampingRatio = 0.7f, stiffness = 900f)) }
    Canvas(Modifier.fillMaxSize()) {
        val k = press.value.coerceIn(0f, 1.2f); val mid = size.height / 2; val high = when (look) { "wired" -> 2.dp; "jam" -> 4.dp; else -> 3.dp }.toPx()
        val half = when (look) { "groove" -> 4.dp; "wired" -> 7.2.dp; "jam" -> 6.dp; else -> 6.5.dp }.toPx()
        val x = (size.width * at).coerceIn(half, size.width - half); val r = CornerRadius(if (look == "jam") high / 2 else 0f)
        drawRoundRect(TRACK, Offset(0f, mid - high / 2), Size(size.width, high), r)
        drawRoundRect(if (look == "jam" && !held) Color.White else p.accent, Offset(0f, mid - high / 2), Size(x, high), r)
        when (look) {
            "groove" -> { val h = (24 + 6 * k).dp.toPx(); drawRect(Color.White, Offset(x - half, mid - h / 2), Size(half * 2, h)) }
            "jam" -> { drawCircle(Color.Black.copy(alpha = 0.3f), half * (1 + 0.25f * k) + 1.dp.toPx(), Offset(x, mid + 1.5.dp.toPx())); drawCircle(Color.White, half * (1 + 0.25f * k), Offset(x, mid)) }
            "wired" -> { drawCircle(p.accent.copy(alpha = 0.25f), half + (6 + 5 * k).dp.toPx(), Offset(x, mid)); drawCircle(p.accent, half, Offset(x, mid)) }
            else -> { if (k > 0) drawCircle(p.accent.copy(alpha = 0.25f * min(1f, k)), half * (1 + 1.4f * k), Offset(x, mid)); drawCircle(p.accent, half * (1 + 0.2f * k), Offset(x, mid)) }
        }
    }
}

/** Liquid Glass: a white pill that turns to glass under the finger, and bends the bar it lies on. */
@Composable
private fun Pill(at: Float, held: Boolean) = BoxWithConstraints(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterStart) {
    val p = LocalPalette.current; val press = remember { Animatable(0f) }; val bar = rememberLayerBackdrop(); val wide = constraints.maxWidth
    LaunchedEffect(held) { press.animateTo(if (held) 1f else 0f, spring(dampingRatio = 0.6f, stiffness = 500f)) }
    Canvas(Modifier.fillMaxWidth().height(40.dp).layerBackdrop(bar)) {
        val high = 8.dp.toPx(); val y = (size.height - high) / 2; val r = CornerRadius(high / 2)
        drawRoundRect(TRACK, Offset(0f, y), Size(size.width, high), r)
        drawRoundRect(p.accent, Offset(0f, y), Size((size.width * at).coerceAtLeast(high), high), r)
    }
    Box(Modifier.graphicsLayer { translationX = (wide - size.width) * at }.drawBackdrop(
        rememberBackdrop(bar) { draw -> val k = press.value; scale(lerp(2f / 3f, 1f, k), lerp(0f, 1f, k)) { draw() } }, { Capsule() },
        effects = { val k = press.value.coerceIn(0f, 1f); blur(8.dp.toPx() * (1 - k)); lens(8.dp.toPx() * k, 12.dp.toPx() * k, chromaticAberration = true) },
        highlight = { Highlight.Ambient.copy(alpha = press.value.coerceIn(0f, 1f)) }, shadow = { Shadow(radius = 5.dp, color = Color.Black.copy(alpha = 0.25f)) },
        innerShadow = { val k = press.value.coerceIn(0f, 1f); InnerShadow(radius = 4.dp * k, alpha = k) },
        layerBlock = { val k = 1 + 0.4f * press.value; scaleX = k; scaleY = k },
        onDrawSurface = { drawRect(Color.White.copy(alpha = 1 - press.value.coerceIn(0f, 1f))) },
    ).size(36.dp, 20.dp))
}

/** What moves in the Expressive bar; the numbers are m3eSeek.ts's, drawn 1.5 times as large as TurboViewer always drew it. */
private class Dough { var bar = 4f; var grow = 0f; var bloom = 0f; var amp = 0f; var roll = 0f; var phase = 0f; var lastX = Float.NaN; val drawn = mutableIntStateOf(0) }
private const val K = 1.5f
/**
 * Expressive: the part that was played is a wave that runs while the video does and lies flat when it is paused. The handle is a disc that blooms into a nine-lobed
 * cookie while it is held and rolls as far as it is moved; the gap in the bar follows the handle's own outline.
 */
@Composable
private fun Cookie(at: Float, playing: Boolean, held: Boolean) {
    val p = LocalPalette.current; val s = remember { Dough() }; val rest = remember { Path() }; val wave = remember { Path() }; val shape = remember { Path() }
    LaunchedEffect(playing, held) {
        var last = 0L
        while (true) {
            val calm = withFrameNanos { now ->
                val dt = if (last == 0L) 0.016f else min(0.05f, (now - last) / 1e9f); last = now
                fun ease(from: Float, to: Float, slow: Float) = from + (to - from) * (1 - exp(-dt / slow))
                val hold = if (held) 1f else 0f; val high = if (playing) 1.5f * K else 0f
                s.bar = ease(s.bar, 4 * K, 0.05f); s.grow = ease(s.grow, hold, 0.06f); s.bloom = ease(s.bloom, hold, 0.07f); s.amp = ease(s.amp, high, 0.2f)
                if (playing) s.phase += dt * 40 * K
                s.drawn.intValue++
                !playing && !held && s.grow < 0.01f && s.bloom < 0.01f && s.amp < 0.01f && abs(s.bar - 4 * K) < 0.02f
            }
            if (calm) break
        }
    }
    // the gap is cut out of the bar, so it is drawn on a layer of its own
    Canvas(Modifier.fillMaxSize().graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }) {
        s.drawn.intValue
        val mid = size.height / 2; val px = density; val radius = K * (5 + 2 * s.grow + 1.2f * s.bloom) * px; val depth = 0.11f * s.bloom; val reach = radius * (1 + depth)
        val x = (size.width * at).coerceIn(reach, size.width - reach)
        if (s.bloom > 0.2f && !s.lastX.isNaN()) s.roll += (x - s.lastX) / radius
        s.lastX = x
        val thick = s.bar * px; val half = thick / 2; val long = 40 * K * px
        fun y(at: Float) = mid + s.amp * px * sin(2 * PI.toFloat() * (at - s.phase * px) / long)
        rest.reset(); rest.moveTo(x, mid); rest.lineTo((size.width - half).coerceAtLeast(x), mid)
        wave.reset(); wave.moveTo(half, y(half)); var along = half + 3 * px; while (along < x) { wave.lineTo(along, y(along)); along += 3 * px }; wave.lineTo(maxOf(x, half), y(x))
        val line = Stroke(thick, cap = StrokeCap.Round, join = StrokeJoin.Round)
        drawPath(rest, TRACK, style = line); drawPath(wave, p.accent, style = line)
        outline(shape, x, mid, radius, depth, s.roll)
        drawPath(shape, Color.Black, blendMode = BlendMode.Clear); drawPath(shape, Color.Black, style = Stroke(3.2f * K * 2 * px, join = StrokeJoin.Round), blendMode = BlendMode.Clear)
        drawPath(shape, p.accent)
    }
}
private fun DrawScope.outline(to: Path, x: Float, y: Float, r: Float, depth: Float, roll: Float) {
    to.reset()
    for (i in 0..120) { val a = i / 120f * 2 * PI.toFloat(); val far = r * (1 + depth * cos(9 * (a - roll))); val px = x + far * cos(a); val py = y + far * sin(a); if (i == 0) to.moveTo(px, py) else to.lineTo(px, py) }
    to.close()
}
