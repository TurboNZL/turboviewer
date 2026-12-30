// The video screen: YouTube's player shows through the gap at the top, everything else is ours.
package app.turboviewer.ui

import androidx.compose.ui.draw.drawBehind
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.AwaitPointerEventScope
import androidx.compose.ui.input.pointer.PointerEvent
import androidx.compose.ui.input.pointer.PointerInputChange
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.turboviewer.Model
import app.turboviewer.Place
import app.turboviewer.R
import app.turboviewer.clock
import com.kyant.backdrop.backdrops.layerBackdrop
import com.kyant.backdrop.backdrops.rememberLayerBackdrop
import kotlin.math.abs
import kotlin.math.sign
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import turbonzl.kit.*

val QUALITIES = listOf("auto" to "Auto", "hd2160" to "4K", "hd1440" to "1440p", "hd1080" to "1080p", "hd720" to "720p", "large" to "480p", "medium" to "360p", "small" to "240p", "tiny" to "144p")
fun qualityName(q: String) = QUALITIES.firstOrNull { it.first == q }?.second ?: "Auto"

/** As tall as YouTube lays its player: 16:9 until it says otherwise, never most of the screen. */
@Composable
fun videoHeight(m: Model): Dp {
    val screen = LocalConfiguration.current; val w = m.watching; val wide = minOf(screen.screenWidthDp, screen.screenHeightDp); val tall = maxOf(screen.screenWidthDp, screen.screenHeightDp)
    val high by animateDpAsState((wide * if (w.w > 0 && w.h > 0) (w.h / w.w.toFloat()) else 9 / 16f).coerceAtMost(tall * 0.7f).dp, label = "video")
    val px = with(LocalDensity.current) { high.roundToPx() }; SideEffect { if (!m.full) m.tube.high = px }
    return high
}

/** Moves with the video while it is folded into its corner, by the video's own numbers (Tube.folding). `from`: how far below the top of the screen the video begins. */
private fun Modifier.folded(m: Model, from: Int, fade: (Float) -> Float) = graphicsLayer {
    val f = m.fold; val at = m.tube.folding(f)
    transformOrigin = TransformOrigin(0f, 0f); scaleX = at[2]; scaleY = at[2]; translationX = at[0]; translationY = at[1] - from * at[2]; alpha = fade(f).coerceIn(0f, 1f)
}

/** What lies under the video: about it, and what is next. The video itself shows through the gap above. */
@Composable
fun WatchPage(m: Model, high: Dp, low: Dp) {
    val list = rememberLazyListState()
    val menu = rememberCardMenu(m)
    val top = WindowInsets.statusBars.getTop(LocalDensity.current); val here = m.place == Place.WATCH
    LaunchedEffect(m.opening) { if (m.opening.isNotEmpty()) list.scrollToItem(0) }
    LaunchedEffect(list, m.related.size) { snapshotFlow { (list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= list.layoutInfo.totalItemsCount - 4 }.collect { if (it && m.related.isNotEmpty()) m.moreRelated() } }
    val bg = LocalPalette.current.bg
    Box(Modifier.fillMaxSize().then(if (here) Modifier.pointerInput(Unit) {} else Modifier.clearAndSetSemantics {}).graphicsLayer { alpha = if (m.full) 0f else 1f }) {
        Box(Modifier.graphicsLayer { alpha = 1f - m.fold.coerceIn(0f, 0.2f) * 5f }.fillMaxWidth().windowInsetsTopHeight(WindowInsets.statusBars).background(Color.Black))
        // pulled up towards full screen the page leaves room under itself: the page's own colour goes on there
        Box(Modifier.fillMaxSize().folded(m, top) { 1f - (it - 0.12f) / 0.6f }.drawBehind { if (m.fold < 0f) drawRect(bg, Offset(0f, size.height), size) }.statusBarsPadding().padding(top = high)) {
            Box(Modifier.fillMaxSize().clipToBounds().wash()) {
                LazyColumn(Modifier.fillMaxSize(), list, PaddingValues(start = 12.dp, end = 12.dp, top = 12.dp, bottom = low + 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    item("about") { AboutVideo(m) }
                    if (m.queue.isNotEmpty()) { item("queue") { Head("Playing next") }; items(m.queue.toList(), { "q" + it.id }) { VideoRow(m, it) { _, _ -> m.queue.remove(it) } } }
                    val shorts = m.related.filter { it.short }; val videos = m.related.filter { !it.short }
                    if (videos.isNotEmpty()) item("next") { Head("Up next") }
                    // Home's cards, with the Shorts in their row after the first few, as there
                    items(videos.take(4), { it.id }) { VideoCard(m, it, menu) }
                    if (shorts.isNotEmpty()) item("shorts") { Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { Head("Shorts"); LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) { items(shorts, { it.id }) { ShortCard(m, it, menu, Modifier.width(158.dp)) } } } }
                    items(videos.drop(4), { it.id }) { VideoCard(m, it, menu) }
                    if (videos.isEmpty()) item("busy") { Busy() }
                }
            }
        }
    }
}

@Composable
private fun Head(text: String) = Text(text, Modifier.padding(start = 6.dp, top = 8.dp), style = MaterialTheme.typography.titleMedium)

@Composable
private fun AboutVideo(m: Model) {
    val a = m.about; val card = m.shown
    val channel = a?.channel ?: card?.channel.orEmpty(); val channelId = a?.channelId ?: card?.channelId.orEmpty(); val face = a?.avatar?.ifEmpty { null } ?: card?.avatar.orEmpty()
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.fillMaxWidth().clickable(remember { MutableInteractionSource() }, null) { m.show("about") }.padding(horizontal = 6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(a?.title?.ifEmpty { null } ?: card?.title.orEmpty(), style = MaterialTheme.typography.titleLarge, maxLines = 3, overflow = TextOverflow.Ellipsis)
            Facts("", a?.views ?: card?.views.orEmpty(), listOf(a?.date ?: card?.age.orEmpty(), "more").filter { it.isNotEmpty() }.joinToString(" · "))
        }
        if (channel.isNotEmpty()) Row(Modifier.fillMaxWidth().clickable(remember { MutableInteractionSource() }, null, enabled = channelId.isNotEmpty()) { m.openChannel("/channel/$channelId", channel, face) }.padding(horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Face(if (m.flag("channelPics", true)) face else null, channel, 40.dp); Text(channel, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (channelId.isNotEmpty()) SubscribeKey(m, channelId, channel, a?.sub)
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Chip(a?.likes?.ifEmpty { null } ?: "Like", a?.liked == true, leading = { if (a?.liked == true) Glyph(R.drawable.ic_heart_full, null, Modifier.size(18.dp), LocalLook.current.strongInk(LocalPalette.current)) else Glyph(R.drawable.ic_l_heart, null, Modifier.size(18.dp)) }) { if (a?.canLike == false) m.say("Sign in to YouTube to like videos") else m.cmd("like") }
            Chip("Comments" + m.thread.count.ifEmpty { null }?.let { " $it" }.orEmpty(), m.panel == "comments", leading = { Glyph(R.drawable.ic_l_message_circle, null, Modifier.size(18.dp), if (m.panel == "comments") LocalLook.current.strongInk(LocalPalette.current) else LocalPalette.current.fg) }) { m.show("comments") }
            Chip("Share", false, leading = { Glyph(R.drawable.ic_l_share_2, null, Modifier.size(18.dp)) }) { m.share("https://youtu.be/" + m.watching.id.ifEmpty { m.opening }) }
        }
    }
}

private val LINK = Regex("https?://[^\\s]+")
@Composable
fun ColumnScope.Description(a: app.turboviewer.About?, open: (String) -> Unit) = Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 32.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
    if (a == null) { Busy(); return@Column }
    Text(a.title, style = MaterialTheme.typography.titleLarge)
    Row(horizontalArrangement = Arrangement.spacedBy(22.dp)) { for ((n, what) in listOf(a.views to "Views", a.likes to "Likes", a.date to "Date")) if (n.isNotEmpty()) Column { Text(n.removeSuffix(" views"), style = MaterialTheme.typography.titleMedium); Small(what) } }
    if (a.desc.isEmpty()) Small("No description.") else SelectionContainer { Text(a.desc, style = MaterialTheme.typography.bodyMedium) }
    for (link in LINK.findAll(a.desc).map { it.value.trimEnd('.', ',', ')') }.distinct().take(12)) Row(Modifier.fillMaxWidth().clickable { open(link) }.padding(vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) { Glyph(R.drawable.ic_l_external_link, null, Modifier.size(16.dp), LocalPalette.current.accent); Text(link, color = LocalPalette.current.accent, maxLines = 1, overflow = TextOverflow.Ellipsis, style = MaterialTheme.typography.bodyMedium) }
}

/** Every place the finger was since the last frame, not only the newest. */
fun VelocityTracker.step(c: PointerInputChange) { for (h in c.historical) addPosition(h.uptimeMillis, h.position); addPosition(c.uptimeMillis, c.position) }
/** How fast it was going when let go, pixels a second down. A swipe that was over within a frame or two is too short to measure at its end: its whole way counts. */
fun VelocityTracker.thrown(down: PointerInputChange, up: PointerInputChange): Float {
    val end = calculateVelocity().y; val ms = up.uptimeMillis - down.uptimeMillis; if (ms !in 1..250) return end
    val whole = (up.position.y - down.position.y) * 1000f / ms; return if (abs(whole) > abs(end)) whole else end
}
/** The finger's next step, or null when it stays where it is for `ms`. After a slow frame the timer runs out before a step that already waits is handed over: one more look, or a swipe is taken for a hold. */
suspend fun AwaitPointerEventScope.nextOrStill(ms: Long): PointerEvent? = withTimeoutOrNull(ms) { awaitPointerEvent() } ?: withTimeoutOrNull(48L) { awaitPointerEvent() }

/** A finger that has stayed where it went down for that long: silent since (`c` is null), or still sending the little movements a finger makes. */
fun stayed(c: PointerInputChange?, down: PointerInputChange, ms: Long, slop: Float) = c == null || (c.pressed && c.uptimeMillis - down.uptimeMillis >= ms && (c.position - down.position).getDistance() <= slop)

/** The glass over YouTube's player: taps, swipes and holds, and the controls. Nothing here is opaque, so the video shows. It stays where it is while the video under it follows the finger. */
@Composable
fun VideoTouch(m: Model, high: Dp) {
    val scope = rememberCoroutineScope()
    var controls by remember { mutableStateOf(true) }
    var stir by remember { mutableIntStateOf(0) }
    var hop by remember { mutableIntStateOf(0) }; var hops by remember { mutableIntStateOf(0) }
    var fast by remember { mutableStateOf(false) }
    val w = m.watching; val busy = m.opening.isNotEmpty() || (w.waiting && w.err.isEmpty())
    val full = m.full; val menus = LocalMenus.current
    val top = if (full) 0 else WindowInsets.statusBars.getTop(LocalDensity.current)
    // a menu keeps the controls it belongs to
    LaunchedEffect(controls, stir, w.paused, menus.open == null) { if (controls && !w.paused && menus.open == null) { delay(3000); controls = false } }
    LaunchedEffect(hops) { if (hop != 0) { delay(700); hop = 0 } }
    Box((if (full) Modifier.fillMaxSize() else Modifier.fillMaxWidth().height(high + with(LocalDensity.current) { top.toDp() })).pointerInput(full) {
        var lastTap = 0L; var tapJob: kotlinx.coroutines.Job? = null
        awaitEachGesture {
            val down = awaitFirstDown() // the buttons take theirs first
            val speed = VelocityTracker(); speed.addPosition(down.uptimeMillis, down.position)
            val slop = viewConfiguration.touchSlop; var from = 0f; var dragging = false; var held = false; val began = down.uptimeMillis; val rate = m.watching.rate
            var up = false; var ended = down
            while (!up) {
                val left = if (!dragging && !held) (400 - ((currentEvent.changes.firstOrNull()?.uptimeMillis ?: began) - began)).coerceAtLeast(1) else 3_600_000L
                val e = nextOrStill(left)
                val c = e?.changes?.firstOrNull { it.id == down.id }
                if (e != null && c == null) break
                if (!dragging && !held && stayed(c, down, 400, slop)) { held = true; if (!m.watching.paused) { fast = true; m.cmd("rate", "r" to 2) } }
                if (c == null) continue
                speed.step(c)
                val d = c.position - down.position
                if (!dragging && !held && abs(d.y) > slop && abs(d.y) > abs(d.x)) { dragging = true; from = down.position.y + slop * sign(d.y); if (!full) m.tube.hold() }
                if (dragging) { c.consume(); m.tube.drag(c.position.y - from) }
                if (!c.pressed) { up = true; ended = c }
            }
            if (fast) { fast = false; m.cmd("rate", "r" to rate) }
            else if (dragging) {
                val v = if (up) speed.thrown(down, ended) else 0f
                if (full) { if (m.tube.let(v)) m.fullScreen(false) }
                else if (up && m.fold < 0f && (v < -900 || m.fold < -0.06f)) m.fullScreen(true)
                else if (m.tube.let(v)) m.toCorner()
            } else if (up && !held) {
                val side = when { down.position.x < size.width * 0.35f -> -1; down.position.x > size.width * 0.65f -> 1; else -> 0 }
                if (side != 0 && down.uptimeMillis - lastTap < 320) { tapJob?.cancel(); hop = (if (hop * side > 0) hop else 0) + side * 10; hops++; m.cmd("by", "d" to side * 10) }
                else tapJob = scope.launch { if (side != 0) delay(260); controls = !controls; stir++ }
                lastTap = down.uptimeMillis
            }
        }
    }) { Box(Modifier.fillMaxSize().then(if (full) Modifier else Modifier.folded(m, top) { 1f }).padding(top = with(LocalDensity.current) { top.toDp() })) {
        // the picture of what is coming, until it is there
        val shown = m.shown
        AnimatedVisibility(m.opening.isNotEmpty(), enter = fadeIn(tween(0)), exit = fadeOut(tween(250))) { Box(Modifier.fillMaxSize().background(Color.Black)) { if (shown != null) Picture(shown.thumb, Modifier.fillMaxSize().graphicsLayer { alpha = 0.6f }) } }
        if (busy) Loading(Modifier.align(Alignment.Center).size(52.dp))
        if (w.err.isNotEmpty()) Text("YouTube says: ${w.err}", Modifier.align(Alignment.Center).background(Color.Black.copy(alpha = 0.8f)).padding(16.dp), color = Color.White, style = MaterialTheme.typography.bodyMedium)
        AnimatedVisibility(controls, Modifier.fillMaxSize().graphicsLayer { alpha = 1f - abs(m.fold).coerceIn(0f, 0.15f) / 0.15f }, enter = fadeIn(tween(120)), exit = fadeOut(tween(220))) { Controls(m, menus, busy) { stir++ } }
        Hop(hop, hops)
        AnimatedVisibility(fast, Modifier.align(Alignment.TopCenter).then(if (full) Modifier.safeDrawingPadding() else Modifier).padding(12.dp), enter = scaleIn(spring(dampingRatio = 0.6f, stiffness = 700f)) + fadeIn(), exit = scaleOut() + fadeOut()) { Pill("2× speed") }
    } }
}

/** A word over a video. */
@Composable
fun Pill(text: String, modifier: Modifier = Modifier) = Text(text, modifier.then(overVideo(CircleShape, null)).padding(horizontal = 16.dp, vertical = 8.dp), color = overInk(), style = MaterialTheme.typography.titleSmall, maxLines = 1)

/** Ten seconds on or back: half of the video lights up from its edge and the number jumps with every tap. */
@Composable
private fun BoxScope.Hop(hop: Int, hops: Int) {
    val side = remember { intArrayOf(1) }; if (hop != 0) side[0] = if (hop > 0) 1 else -1
    var said by remember { mutableIntStateOf(0) }; if (hop != 0) said = hop
    val lit by animateFloatAsState(if (hop != 0) 1f else 0f, tween(if (hop != 0) 90 else 260), label = "hop")
    val jump = remember { androidx.compose.animation.core.Animatable(1f) }
    LaunchedEffect(hops) { if (hops > 0) { jump.snapTo(0.7f); jump.animateTo(1f, spring(dampingRatio = 0.4f, stiffness = 600f)) } }
    if (lit <= 0f) return
    val ink = LocalPalette.current.accent
    Canvas(Modifier.fillMaxSize().clipToBounds()) { drawCircle(ink.copy(alpha = 0.28f * lit), size.height * (0.75f + 0.25f * lit), Offset(if (side[0] > 0) size.width * 1.02f else -size.width * 0.02f, size.height / 2)) }
    Pill((if (said > 0) "+" else "−") + "${abs(said)} s", Modifier.align(if (side[0] > 0) Alignment.CenterEnd else Alignment.CenterStart).padding(horizontal = 34.dp).graphicsLayer { alpha = lit; scaleX = jump.value; scaleY = jump.value; translationX = side[0] * (jump.value - 1f) * -60f })
}

/** Speed and quality behind one key: short lists that open from it one at a time. */
fun playerMenu(menus: Menus, at: Rect, rate: Double, q: String, qs: List<String>, captions: Boolean?, cmd: (String, Pair<String, Any?>?) -> Unit, pip: () -> Unit) {
    // the key these come from is glass of its own: it turns into the menu, and stays the menu through speed and quality
    fun from(items: List<MenuItem>, title: String = "") = MenuSpec(at, items, title, key = "player", glassy = true, face = { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Glyph(R.drawable.ic_l_settings, null, Modifier.size(21.dp), Color.White) } })
    fun speed(r: Double) = if (r == 1.0) "Normal" else "${"%.2f".format(java.util.Locale.ROOT, r).trimEnd('0').trimEnd('.')}×"
    val levels = listOf("auto") + qs.filter { it != "auto" }
    menus.open = from(listOfNotNull(
        MenuItem("Speed: ${speed(rate)}", icon = R.drawable.ic_l_gauge) { menus.open = from(listOf(0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0).map { r -> MenuItem(speed(r), on = rate == r) { cmd("rate", "r" to r) } }, "Speed") },
        if (levels.size > 1) MenuItem("Quality: ${qualityName(q)}", icon = R.drawable.ic_l_film) { menus.open = from(levels.map { l -> MenuItem(qualityName(l), on = q == l) { cmd("quality", "q" to l) } }, "Quality") } else null,
        captions?.let { on -> MenuItem("Captions", on = on, icon = R.drawable.ic_l_captions) { cmd("cc", null) } },
        MenuItem("Picture in picture", icon = R.drawable.ic_l_picture_in_picture_2, run = pip),
    ))
}

@Composable
private fun Controls(m: Model, menus: Menus, busy: Boolean, stir: () -> Unit) {
    val w = m.watching
    var seeking by remember { mutableStateOf<Float?>(null) }
    val spot = remember { Spot() }
    // glass cannot blur what lies on the video itself, so the keys under an open menu make room for its words
    val under by animateFloatAsState(if (menus.open != null) 0f else 1f, tween(140), label = "under the menu")
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.32f)).then(if (m.full) Modifier.safeDrawingPadding() else Modifier)) {
        Row(Modifier.fillMaxWidth().padding(8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OnVideo(R.drawable.ic_l_chevron_down, if (m.full) "Leave full screen" else "To the corner") { if (m.full) m.fullScreen(false) else m.toCorner() }
            Spacer(Modifier.weight(1f))
            if (w.cc || w.d > 0) OnVideo(if (w.cc) R.drawable.ic_captions_full else R.drawable.ic_l_captions, if (w.cc) "Captions off" else "Captions on", on = w.cc) { stir(); m.cmd("cc") }
            VolumeKey(if (w.muted) 0 else w.vol, 44) { stir(); m.cmd("vol", "v" to it) }
            Box(Modifier.spot(spot).lent("player")) { OnVideo(R.drawable.ic_l_settings, "Speed and quality") { stir(); playerMenu(menus, spot.rect, w.rate, w.q, w.qs, null, { a, p -> if (p == null) m.cmd(a) else m.cmd(a, p) }) { m.act.enterPip() } } }
        }
        if (!busy && w.err.isEmpty()) Row(Modifier.align(Alignment.Center).graphicsLayer { alpha = under }, horizontalArrangement = Arrangement.spacedBy(28.dp), verticalAlignment = Alignment.CenterVertically) {
            Spacer(Modifier.size(48.dp))
            OnVideo(if (w.ended) R.drawable.ic_l_rotate_ccw else if (w.paused) R.drawable.ic_l_play else R.drawable.ic_l_pause, if (w.ended) "Play again" else if (w.paused) "Play" else "Pause", 64, on = true) { stir(); m.toggle() }
            OnVideo(R.drawable.ic_l_skip_forward, "Next video", 48) { m.next() }
        }
        Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().graphicsLayer { alpha = under }.padding(horizontal = 12.dp, vertical = 6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                val t = seeking?.let { it * w.d } ?: w.t
                Text(if (w.err.isNotEmpty()) "" else if (w.live) "Live" else if (w.ad) "Ad" else if (w.d <= 0) "" else "${clock(t)} / ${clock(w.d)}", Modifier.weight(1f), color = Color.White, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
                // only the sign, no disc: it lies in the corner of the video, where a big one covers the picture (owner, 25 Dec)
                IconKey(if (m.full) R.drawable.ic_l_minimize else R.drawable.ic_l_maximize, if (m.full) "Leave full screen" else "Full screen", size = 40.dp, bare = true, ink = Color.White) { m.fullScreen(!m.full) }
            }
            if (!w.live && w.d > 0) SeekBar(seeking ?: (w.t / w.d).toFloat(), !w.paused && !busy, { seeking = it; stir() }) { m.seek(it * w.d.toDouble()); seeking = null; stir() }
        }
    }
}

// ---- what floats over a video, in the look and colours of everything else ----

/** The face of a control over a video. `on`: it is switched on, or it is the one that matters most. */
@Composable
fun overVideo(shape: androidx.compose.ui.graphics.Shape, source: MutableInteractionSource?, on: Boolean = false): Modifier {
    val p = LocalPalette.current; val l = LocalLook.current
    return when {
        l.glass -> Modifier.glassy(shape, source, if (on) p.accent else null, 1.3f)
        l.expressive -> Modifier.clip(shape).background(if (on) p.accent else p.ex.sc.copy(alpha = 0.92f))
        else -> { val line = if (on) l.strongLine(p) else l.tonalLine(p); Modifier.clip(shape).background(if (on) l.strong(p) else l.tonal(p).compositeOver(p.surface).copy(alpha = 0.92f)).then(if (line != null) Modifier.border(1.dp, line, shape) else Modifier) }
    }
}
@Composable
fun overInk(on: Boolean = false): Color { val p = LocalPalette.current; val l = LocalLook.current; return when { on && (l.glass || l.expressive) -> p.accentInk; on -> l.strongInk(p); l.expressive -> p.ex.onSc; else -> p.fg } }

@Composable
fun OnVideo(icon: Int, name: String, size: Int = 44, on: Boolean = false, run: () -> Unit) {
    val l = LocalLook.current; val source = remember { MutableInteractionSource() }; val pressed by source.collectIsPressedAsState()
    // Expressive: a soft square that is round when it is on and tightens under the finger, as everywhere
    val r by animateFloatAsState(if (l.expressive) (if (pressed) size * 0.2f else if (on) size / 2f else size * 0.34f) else if (l.glass) size / 2f else minOf(l.control.value, size / 2f), spring(dampingRatio = 0.6f, stiffness = 800f), label = "key")
    Box(Modifier.squeeze(source, 0.9f).size(size.dp).then(overVideo(androidx.compose.foundation.shape.RoundedCornerShape(r.coerceAtLeast(0f).dp), source, on)).clickable(source, if (l.glass) null else LocalIndication.current, role = Role.Button, onClick = run), contentAlignment = Alignment.Center) {
        AnimatedContent(icon, label = "icon", transitionSpec = { (scaleIn(spring(dampingRatio = 0.55f, stiffness = 700f), 0.5f) + fadeIn(tween(90))) togetherWith (scaleOut(tween(90), 0.5f) + fadeOut(tween(90))) }) { Glyph(it, name, Modifier.size((size * 0.48f).dp), overInk(on)) }
    }
}

/** The level to go back to when a muted key is pressed again. */
private var loud = 0.7f
/**
 * TurboMusic's sound key: a tap mutes and unmutes, and sliding sideways from it turns it into a slider for as long as it is held (112 dp from silent to full).
 * `vol` is 0 to 100, what is set 0 to 1.
 */
@Composable
fun VolumeKey(vol: Int, size: Int, set: (Float) -> Unit) {
    val p = LocalPalette.current; val feel = LocalHapticFeedback.current
    var mine by remember { mutableStateOf<Float?>(null) }; var held by remember { mutableStateOf(false) }; var touched by remember { mutableIntStateOf(0) }
    // what was just chosen shows until the video says so itself
    LaunchedEffect(touched, held) { if (!held && mine != null) { delay(900); mine = null } }
    val now = mine ?: (vol / 100f); val at by rememberUpdatedState(now); val put by rememberUpdatedState(set)
    fun choose(v: Float) { mine = v; touched++; put(v) }
    val wide by animateDpAsState(if (held) 128.dp else 0.dp, spring(dampingRatio = 0.85f, stiffness = 700f), label = "volume")
    val off = now <= 0f && !held; val l = LocalLook.current; val ink = overInk(off)
    val shape = androidx.compose.foundation.shape.RoundedCornerShape(if (l.glass || held) (size / 2).dp else if (l.expressive) (size * 0.34f).dp else minOf(l.control, (size / 2).dp))
    Row(overVideo(shape, null, off), verticalAlignment = Alignment.CenterVertically) {
        if (wide > 1.dp) Box(Modifier.width(wide).height(size.dp), contentAlignment = Alignment.CenterStart) { Canvas(Modifier.fillMaxWidth().padding(start = 18.dp).height(6.dp)) {
            val r = CornerRadius(this.size.height / 2); drawRoundRect(ink.copy(alpha = 0.3f), cornerRadius = r); drawRoundRect(p.accent, size = Size(this.size.width * now, this.size.height), cornerRadius = r)
        } }
        Box(Modifier.size(size.dp).semantics { contentDescription = "Sound"; progressBarRangeInfo = ProgressBarRangeInfo(now, 0f..1f); setProgress { choose(it.coerceIn(0f, 1f)); true }; onClick(if (now > 0) "Sound off" else "Sound on") { if (at > 0) { loud = at; choose(0f) } else choose(loud); true } }.pointerInput(Unit) {
            awaitEachGesture {
                val d = awaitFirstDown(); d.consume(); val from = at; var moved = false; var up = false; var sent = -1f
                while (!up) {
                    val c = awaitPointerEvent().changes.firstOrNull { it.id == d.id } ?: break; c.consume(); if (!c.pressed) { up = true; break }
                    val dx = c.position.x - d.position.x; if (!moved && abs(dx) < 8.dp.toPx()) continue
                    if (!moved) { moved = true; held = true; feel.performHapticFeedback(HapticFeedbackType.TextHandleMove) }
                    val v = (from + dx / 112.dp.toPx()).coerceIn(0f, 1f); if (abs(v - sent) >= 0.01f) { sent = v; choose(v) }
                }
                if (up && !moved) { if (at > 0) { loud = at; choose(0f) } else choose(loud) } else if (sent > 0) loud = sent
                held = false
            }
        }, contentAlignment = Alignment.Center) { Glyph(if (now <= 0f) R.drawable.ic_volume_x_full else if (now < 0.5f) R.drawable.ic_l_volume_1 else R.drawable.ic_l_volume_2, null, Modifier.size((size / 2).dp), ink) }
    }
}
