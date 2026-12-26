// The comments and the description beside a video that goes on playing: between the video and the dock, never over either. Pulled up it becomes a page of its own.
package app.turboviewer.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.lerp
import androidx.compose.ui.util.lerp
import app.turboviewer.Model
import app.turboviewer.R
import com.kyant.backdrop.backdrops.LayerBackdrop
import kotlin.math.roundToInt
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import turbonzl.kit.*

/** How far the panel is up: read where things are drawn, by itself and by the Short that makes room for it. */
class PanelState {
    /** 0 away, 1 there. */
    val up = Animatable(0f)
    /** 0 beside the video, 1 a page of its own. */
    var fill by mutableFloatStateOf(0f)
    /** Pulled down by the finger, in pixels. */
    var pulled by mutableFloatStateOf(0f)
    /** Its height beside the video. */
    var rest by mutableIntStateOf(1)
    val open get() = (up.value * (1f - pulled / rest.coerceAtLeast(1))).coerceIn(0f, 1f)
}

/** `top`: where the video ends, from the top of the screen; `low`: what the dock takes at the bottom. */
@Composable
fun BoxScope.Panel(m: Model, at: PanelState, top: Dp, low: Dp, behind: LayerBackdrop) {
    val p = LocalPalette.current; val l = LocalLook.current; val density = LocalDensity.current; val scope = rememberCoroutineScope()
    var shown by remember { mutableStateOf("") }; var short by remember { mutableStateOf(false) }; var moving by remember { mutableStateOf<Job?>(null) }
    LaunchedEffect(m.panel) {
        if (m.panel.isNotEmpty()) { if (shown.isEmpty()) { at.fill = 0f; at.pulled = 0f }; shown = m.panel; short = m.place == app.turboviewer.Place.SHORTS; at.up.animateTo(1f, spring(dampingRatio = if (l.glass || l.expressive) 0.82f else 1f, stiffness = 420f)) }
        else if (shown.isNotEmpty()) { at.up.animateTo(0f, tween(200)); shown = ""; at.fill = 0f; at.pulled = 0f }
    }
    if (shown.isEmpty()) return
    val status = WindowInsets.statusBars.asPaddingValues().calculateTopPadding(); val keys = WindowInsets.ime.asPaddingValues().calculateBottomPadding()
    val gap = if (l.glass) 8.dp else 0.dp; val foot = maxOf(low, keys + gap)
    val fast = with(density) { 700.dp.toPx() }
    val hand = remember {
        object : NestedScrollConnection {
            var way = 1f // from beside the video to the whole screen
            fun by(dy: Float) {
                moving?.cancel()
                if (dy < 0) { if (at.pulled > 0f) at.pulled = (at.pulled + dy).coerceAtLeast(0f) else at.fill = (at.fill - dy / way).coerceAtMost(1f) }
                else if (at.fill > 0f) at.fill = (at.fill - dy / way).coerceAtLeast(0f) else at.pulled += dy
            }
            fun let(v: Float) {
                if (at.pulled > 0f) { if (v > fast || at.pulled > at.rest * 0.3f) m.show(m.panel) else moving = scope.launch { animate(at.pulled, 0f, animationSpec = spring(stiffness = 500f)) { x, _ -> at.pulled = x } } }
                else if (at.fill > 0f && at.fill < 1f) { val to = if (v < -fast || (at.fill > 0.4f && v < fast)) 1f else 0f; moving = scope.launch { animate(at.fill, to, animationSpec = spring(dampingRatio = 0.9f, stiffness = 420f)) { x, _ -> at.fill = x.coerceIn(0f, 1f) } } }
            }
            // the list is read where it stands: only its head, or pulling it down from its start, moves the panel
            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset = if (source == NestedScrollSource.UserInput && available.y < 0 && (at.pulled > 0f || (at.fill > 0f && at.fill < 1f))) { by(available.y); Offset(0f, available.y) } else Offset.Zero
            override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset = if (source == NestedScrollSource.UserInput && available.y > 0) { by(available.y); Offset(0f, available.y) } else Offset.Zero
            override suspend fun onPreFling(available: Velocity): Velocity = if (at.pulled > 0f || (at.fill > 0f && at.fill < 1f)) { let(available.y); available } else Velocity.Zero
        }
    }
    val f = at.fill; val round = lerp(if (l.glass) 28.dp else if (l.expressive) 28.dp else l.bar, 0.dp, f)
    val shape = if (l.glass) RoundedCornerShape(round) else RoundedCornerShape(topStart = round, topEnd = round)
    val face = if (l.glass) Modifier.glass(behind, round, thick = true) else Modifier.background(l.menuFill(p), shape).then(l.menuLine(p)?.let { Modifier.border(1.dp, it, shape) } ?: Modifier).clip(shape)
    Box(Modifier.align(Alignment.TopCenter).fillMaxWidth().layout { q, c ->
        val h = c.maxHeight; val side = lerp(gap, 0.dp, f).roundToPx(); val from = (top + gap).roundToPx(); val end = h - foot.roundToPx()
        // a tall video leaves little: then the panel takes some of it rather than being too small to read in
        val y0 = minOf(from, end - 240.dp.roundToPx()).coerceAtLeast(status.roundToPx()); at.rest = (end - y0).coerceAtLeast(1); hand.way = y0.toFloat().coerceAtLeast(1f)
        val y = lerp(y0, 0, f); val high = (lerp(end, h, f) - y).coerceAtLeast(1); val wide = (c.maxWidth - side * 2).coerceAtLeast(1)
        val box = q.measure(c.copy(minWidth = wide, maxWidth = wide, minHeight = high, maxHeight = high))
        layout(c.maxWidth, h) { box.placeWithLayer(side, y) { translationY = (1f - at.up.value) * (h - y) + at.pulled; alpha = if (m.place == app.turboviewer.Place.WATCH) 1f - (m.fold * 4f).coerceIn(0f, 1f) else 1f } }
    }.then(face).clickable(remember { MutableInteractionSource() }, null) {}.nestedScroll(hand)) {
        if (f > 0f) Box(Modifier.matchParentSize().graphicsLayer { alpha = at.fill }.wash())
        Column(Modifier.fillMaxSize().padding(top = status * f, bottom = foot * f)) {
            Column(Modifier.draggable(rememberDraggableState { hand.by(it) }, Orientation.Vertical, onDragStopped = { hand.let(it) })) {
                Box(Modifier.fillMaxWidth().height(lerp(18.dp, 6.dp, f)), contentAlignment = Alignment.Center) { Box(Modifier.size(38.dp, 4.dp).graphicsLayer { alpha = 1f - at.fill }.clip(RoundedCornerShape(2.dp)).background(p.fg.copy(alpha = 0.3f))) }
                Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 10.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(if (shown == "comments") "Comments" else if (short) "About this Short" else "About this video", Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                    val n = (if (short) m.shortThread else m.thread).count; if (shown == "comments" && n.isNotEmpty()) Text(n, color = p.muted, style = MaterialTheme.typography.titleMedium)
                    Spacer(Modifier.weight(1f)); IconKey(R.drawable.ic_l_x, "Close", size = 44.dp, bare = true) { m.show(m.panel) }
                }
            }
            if (shown == "comments") Comments(m, short) else Description(if (short) m.short?.about else m.about) { m.show(m.panel); m.openPath(it) }
        }
    }
}
