// The video screen: YouTube's player shows through the gap at the top, everything else is ours.
package app.turboviewer.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.interaction.MutableInteractionSource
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
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.turboviewer.Model
import app.turboviewer.R
import app.turboviewer.clock
import com.kyant.backdrop.backdrops.layerBackdrop
import com.kyant.backdrop.backdrops.rememberLayerBackdrop
import kotlin.math.abs
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import turbonzl.kit.*

val QUALITIES = listOf("auto" to "Auto", "hd2160" to "4K", "hd1440" to "1440p", "hd1080" to "1080p", "hd720" to "720p", "large" to "480p", "medium" to "360p", "small" to "240p", "tiny" to "144p")
fun qualityName(q: String) = QUALITIES.firstOrNull { it.first == q }?.second ?: "Auto"

@Composable
fun WatchScreen(m: Model, menus: Menus) {
    if (m.full) { val behind = rememberPageBehind(); Box(Modifier.fillMaxSize()) { VideoTouch(m, Modifier.fillMaxSize()); Overlays(behind) }; return }
    val behind = rememberLayerBackdrop()
    val screen = LocalConfiguration.current
    val w = m.watching
    // as tall as YouTube lays its player: 16:9 until it says otherwise, never most of the screen
    val ratio = if (w.w > 0 && w.h > 0) (w.h / w.w.toFloat()) else 9 / 16f
    val high by animateDpAsState((screen.screenWidthDp * ratio).coerceAtMost(screen.screenHeightDp * 0.7f).dp, label = "video")
    var sheet by remember { mutableStateOf("") }
    val list = rememberLazyListState()
    val menu = rememberCardMenu(m)
    LaunchedEffect(m.opening) { if (m.opening.isNotEmpty()) { list.scrollToItem(0); sheet = "" } }
    LaunchedEffect(list, m.related.size) { snapshotFlow { (list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= list.layoutInfo.totalItemsCount - 4 }.collect { if (it && m.related.isNotEmpty()) m.moreRelated() } }
    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            Box(Modifier.fillMaxWidth().windowInsetsTopHeight(WindowInsets.statusBars).background(Color.Black))
            VideoTouch(m, Modifier.fillMaxWidth().height(high))
            Box(Modifier.weight(1f).fillMaxWidth().clipToBounds().layerBackdrop(behind).wash()) {
                LazyColumn(Modifier.fillMaxSize(), list, PaddingValues(start = 12.dp, end = 12.dp, top = 12.dp, bottom = 24.dp + WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    item("about") { AboutVideo(m) { sheet = it } }
                    if (m.queue.isNotEmpty()) { item("queue") { Head("Playing next") }; items(m.queue.toList(), { "q" + it.id }) { VideoRow(m, it) { _, _ -> m.queue.remove(it) } } }
                    val shorts = m.related.filter { it.short }; val videos = m.related.filter { !it.short }
                    if (videos.isNotEmpty()) item("next") { Head("Up next") }
                    items(videos.take(6), { it.id }) { VideoRow(m, it, menu) }
                    if (shorts.isNotEmpty()) item("shorts") { LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) { items(shorts, { it.id }) { ShortCard(m, it, menu, Modifier.width(140.dp)) } } }
                    items(videos.drop(6), { it.id }) { VideoRow(m, it, menu) }
                    if (videos.isEmpty()) item("busy") { Busy() }
                }
            }
        }
        Box(Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(12.dp)) { NoticeBar(m, behind) }
        Overlays(behind)
    }
    val room = (screen.screenHeightDp - high.value).dp
    when (sheet) {
        "comments" -> Sheet({ sheet = "" }, "Comments" + m.thread.count.let { if (it.isEmpty()) "" else "  $it" }) { Column(Modifier.fillMaxWidth().height((room - 130.dp).coerceAtLeast(240.dp))) { Comments(m, short = false) } }
        "about" -> Sheet({ sheet = "" }, "About this video") { Column(Modifier.fillMaxWidth().heightIn(max = (room - 130.dp).coerceAtLeast(240.dp))) { Description(m.about) { link -> sheet = ""; m.openPath(link) } } }
    }
}

@Composable
private fun Head(text: String) = Text(text, Modifier.padding(start = 6.dp, top = 8.dp), style = MaterialTheme.typography.titleMedium)

@Composable
private fun AboutVideo(m: Model, sheet: (String) -> Unit) {
    val a = m.about; val card = m.shown
    val channel = a?.channel ?: card?.channel.orEmpty(); val channelId = a?.channelId ?: card?.channelId.orEmpty(); val face = a?.avatar?.ifEmpty { null } ?: card?.avatar.orEmpty()
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.fillMaxWidth().clickable(remember { MutableInteractionSource() }, null) { sheet("about") }.padding(horizontal = 6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(a?.title?.ifEmpty { null } ?: card?.title.orEmpty(), style = MaterialTheme.typography.titleLarge, maxLines = 3, overflow = TextOverflow.Ellipsis)
            Facts("", a?.views ?: card?.views.orEmpty(), listOf(a?.date ?: card?.age.orEmpty(), "more").filter { it.isNotEmpty() }.joinToString(" · "))
        }
        if (channel.isNotEmpty()) Row(Modifier.fillMaxWidth().clickable(remember { MutableInteractionSource() }, null, enabled = channelId.isNotEmpty()) { m.openChannel("/channel/$channelId", channel, face) }.padding(horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Face(if (m.flag("channelPics", true)) face else "", channel, 40.dp); Text(channel, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Chip(a?.likes?.ifEmpty { null } ?: "Like", a?.liked == true, leading = { if (a?.liked == true) Glyph(R.drawable.ic_heart_full, null, Modifier.size(18.dp), LocalLook.current.strongInk(LocalPalette.current)) else Glyph(R.drawable.ic_l_heart, null, Modifier.size(18.dp)) }) { if (a?.canLike == false) m.say("Sign in to YouTube to like videos") else m.cmd("like") }
            Chip("Comments" + m.thread.count.ifEmpty { null }?.let { " $it" }.orEmpty(), false, leading = { Glyph(R.drawable.ic_l_message_circle, null, Modifier.size(18.dp)) }) { sheet("comments") }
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

/** The glass over YouTube's player: taps, swipes and holds, and the controls. Nothing here is opaque, so the video shows. */
@Composable
private fun VideoTouch(m: Model, modifier: Modifier) {
    val scope = rememberCoroutineScope()
    var controls by remember { mutableStateOf(true) }
    var stir by remember { mutableIntStateOf(0) }
    var hop by remember { mutableStateOf(0) }
    var fast by remember { mutableStateOf(false) }
    val w = m.watching; val busy = m.opening.isNotEmpty() || (w.waiting && w.err.isEmpty())
    val full = m.full
    LaunchedEffect(controls, stir, w.paused) { if (controls && !w.paused) { delay(3000); controls = false } }
    LaunchedEffect(hop) { if (hop != 0) { delay(650); hop = 0 } }
    val menus = LocalMenus.current
    Box(modifier.pointerInput(full) {
        var lastTap = 0L; var tapJob: kotlinx.coroutines.Job? = null
        awaitEachGesture {
            val down = awaitFirstDown() // the buttons take theirs first
            val speed = VelocityTracker(); speed.addPosition(down.uptimeMillis, down.position)
            val slop = viewConfiguration.touchSlop; var dy = 0f; var dragging = false; var held = false; val began = down.uptimeMillis
            var up = false
            while (!up) {
                val left = if (!dragging && !held) (400 - ((currentEvent.changes.firstOrNull()?.uptimeMillis ?: began) - began)).coerceAtLeast(1) else 3_600_000L
                val e = withTimeoutOrNull(left) { awaitPointerEvent() }
                if (e == null) { held = true; if (!m.watching.paused) { fast = true; m.cmd("rate", "r" to 2) }; continue }
                val c = e.changes.firstOrNull { it.id == down.id } ?: break
                speed.addPosition(c.uptimeMillis, c.position)
                if (!c.pressed) { up = true; break }
                val d = c.position - down.position
                if (!dragging && !held && abs(d.y) > slop && abs(d.y) > abs(d.x)) dragging = true
                if (dragging) { dy = d.y; c.consume(); if (!full) { val k = 1 - (abs(dy) / size.height * 0.25f).coerceAtMost(0.2f); m.tube.moveVideo(if (dy > 0) dy * 0.9f else dy * 0.25f, k, size.height / 2f) } }
            }
            if (fast) { fast = false; m.cmd("rate", "r" to 1) }
            else if (dragging) {
                val v = speed.calculateVelocity().y; val far = size.height * 0.28f
                when { dy > far || v > 1400 -> if (full) m.fullScreen(false) else { m.toCorner() }; dy < -far * 0.6f || v < -1400 -> { m.tube.moveVideo(0f, 1f, size.height / 2f, 160); if (!full) m.fullScreen(true) }; else -> m.tube.moveVideo(0f, 1f, size.height / 2f, 220) }
            } else if (up && !held) {
                val side = when { down.position.x < size.width * 0.35f -> -1; down.position.x > size.width * 0.65f -> 1; else -> 0 }
                if (side != 0 && down.uptimeMillis - lastTap < 320) { tapJob?.cancel(); hop += side * 10; m.cmd("by", "d" to side * 10) }
                else tapJob = scope.launch { if (side != 0) delay(260); controls = !controls; stir++ }
                lastTap = down.uptimeMillis
            }
        }
    }) {
        // the picture of what is coming, until it is there
        val shown = m.shown
        AnimatedVisibility(m.opening.isNotEmpty() && shown != null, enter = fadeIn(tween(0)), exit = fadeOut(tween(250))) { Box(Modifier.fillMaxSize().background(Color.Black)) { Picture(shown?.thumb.orEmpty(), Modifier.fillMaxSize().graphicsLayer { alpha = 0.6f }) } }
        if (busy) Loading(Modifier.align(Alignment.Center).size(52.dp))
        if (w.err.isNotEmpty()) Text("YouTube says: ${w.err}", Modifier.align(Alignment.Center).background(Color.Black.copy(alpha = 0.8f)).padding(16.dp), color = Color.White, style = MaterialTheme.typography.bodyMedium)
        if (fast) Text("2× speed", Modifier.align(Alignment.TopCenter).padding(12.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.6f)).padding(horizontal = 14.dp, vertical = 6.dp), color = Color.White, style = MaterialTheme.typography.labelLarge)
        if (hop != 0) Text((if (hop > 0) "+" else "") + "$hop s", Modifier.align(if (hop > 0) Alignment.CenterEnd else Alignment.CenterStart).padding(horizontal = 36.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.6f)).padding(horizontal = 16.dp, vertical = 10.dp), color = Color.White, style = MaterialTheme.typography.titleMedium)
        AnimatedVisibility(controls, Modifier.fillMaxSize(), enter = fadeIn(tween(120)), exit = fadeOut(tween(220))) { Controls(m, menus, busy) { stir++ } }
    }
}

@Composable
private fun OnVideo(icon: Int, name: String, size: Int = 44, glyph: Int = 22, run: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    Box(Modifier.size(size.dp).squeeze(source, 0.9f).clip(CircleShape).background(Color.Black.copy(alpha = 0.42f)).clickable(source, null, onClick = run), contentAlignment = Alignment.Center) { Glyph(icon, name, Modifier.size(glyph.dp), Color.White) }
}

@Composable
private fun Controls(m: Model, menus: Menus, busy: Boolean, stir: () -> Unit) {
    val w = m.watching
    var seeking by remember { mutableStateOf<Float?>(null) }
    val spot = remember { Spot() }
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.32f)).then(if (m.full) Modifier.safeDrawingPadding() else Modifier)) {
        Row(Modifier.fillMaxWidth().padding(8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OnVideo(R.drawable.ic_l_chevron_down, if (m.full) "Leave full screen" else "To the corner") { if (m.full) m.fullScreen(false) else m.toCorner() }
            Spacer(Modifier.weight(1f))
            if (w.cc || w.d > 0) OnVideo(R.drawable.ic_l_captions, if (w.cc) "Captions off" else "Captions on") { stir(); m.cmd("cc") }
            VolumeKey(if (w.muted) 0 else w.vol, 44, 0.42f) { stir(); m.cmd("vol", "v" to it) }
            Box(Modifier.spot(spot)) {
                OnVideo(R.drawable.ic_l_settings, "Speed and quality") {
                    stir()
                    menus.open = MenuSpec(spot.rect, listOf(0.5, 1.0, 1.25, 1.5, 2.0).map { r -> MenuItem(if (r == 1.0) "Normal speed" else "${"%.2f".format(r).trimEnd('0').trimEnd('.', ',')}× speed", on = w.rate == r) { m.cmd("rate", "r" to r) } } +
                        (listOf("auto") + w.qs.filter { it != "auto" }).mapIndexed { i, q -> MenuItem(if (q == "auto") "Quality: auto" else qualityName(q), on = w.q == q, group = i == 0) { m.cmd("quality", "q" to q) } } +
                        MenuItem("Picture in picture", icon = R.drawable.ic_l_picture_in_picture_2, group = true) { m.act.enterPip() }, "Player")
                }
            }
        }
        if (!busy && w.err.isEmpty()) Row(Modifier.align(Alignment.Center), horizontalArrangement = Arrangement.spacedBy(28.dp), verticalAlignment = Alignment.CenterVertically) {
            Spacer(Modifier.size(48.dp))
            OnVideo(if (w.ended) R.drawable.ic_l_rotate_ccw else if (w.paused) R.drawable.ic_l_play else R.drawable.ic_l_pause, if (w.ended) "Play again" else if (w.paused) "Play" else "Pause", 68, 32) { stir(); m.toggle() }
            OnVideo(R.drawable.ic_l_skip_forward, "Next video", 48) { m.next() }
        }
        Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                val t = seeking?.let { it * w.d } ?: w.t
                Text(if (w.err.isNotEmpty()) "" else if (w.live) "Live" else if (w.ad) "Ad" else "${clock(t)} / ${clock(w.d)}", Modifier.weight(1f), color = Color.White, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold)
                OnVideo(if (m.full) R.drawable.ic_l_minimize else R.drawable.ic_l_maximize, if (m.full) "Leave full screen" else "Full screen", 40, 20) { m.fullScreen(!m.full) }
            }
            if (!w.live && w.d > 0) SeekBar(seeking ?: (w.t / w.d).toFloat(), { seeking = it; stir() }) { m.seek(it * w.d.toDouble()); seeking = null; stir() }
        }
    }
}

/** The level to go back to when a muted key is pressed again. */
private var loud = 0.7f
/**
 * TurboMusic's sound key: a tap mutes and unmutes, and sliding sideways from it turns it into a slider for as long as it is held (112 dp from silent to full).
 * `vol` is 0 to 100, what is set 0 to 1.
 */
@Composable
fun VolumeKey(vol: Int, size: Int, shade: Float, set: (Float) -> Unit) {
    val p = LocalPalette.current; val feel = LocalHapticFeedback.current
    var mine by remember { mutableStateOf<Float?>(null) }; var held by remember { mutableStateOf(false) }; var touched by remember { mutableIntStateOf(0) }
    // what was just chosen shows until the video says so itself
    LaunchedEffect(touched, held) { if (!held && mine != null) { delay(900); mine = null } }
    val now = mine ?: (vol / 100f); val at by rememberUpdatedState(now); val put by rememberUpdatedState(set)
    fun choose(v: Float) { mine = v; touched++; put(v) }
    val wide by animateDpAsState(if (held) 128.dp else 0.dp, spring(dampingRatio = 0.85f, stiffness = 700f), label = "volume")
    Row(Modifier.clip(CircleShape).background(Color.Black.copy(alpha = shade)), verticalAlignment = Alignment.CenterVertically) {
        if (wide > 1.dp) Box(Modifier.width(wide).height(size.dp), contentAlignment = Alignment.CenterStart) { Canvas(Modifier.fillMaxWidth().padding(start = 18.dp).height(6.dp)) {
            val r = CornerRadius(this.size.height / 2); drawRoundRect(Color.White.copy(alpha = 0.3f), cornerRadius = r); drawRoundRect(p.accent, size = Size(this.size.width * now, this.size.height), cornerRadius = r)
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
        }, contentAlignment = Alignment.Center) { Glyph(if (now <= 0f) R.drawable.ic_l_volume_x else if (now < 0.5f) R.drawable.ic_l_volume_1 else R.drawable.ic_l_volume_2, null, Modifier.size((size / 2).dp), Color.White) }
    }
}

/** Press anywhere on it and drag: the bar grows under the finger and the video follows when it lets go. */
@Composable
fun SeekBar(value: Float, moving: (Float) -> Unit, done: (Float) -> Unit) {
    val p = LocalPalette.current
    val grow = remember { Animatable(0f) }
    val scope = rememberCoroutineScope()
    val move by rememberUpdatedState(moving); val end by rememberUpdatedState(done)
    Canvas(Modifier.fillMaxWidth().height(34.dp).semantics { contentDescription = "Seek"; progressBarRangeInfo = ProgressBarRangeInfo(value.coerceIn(0f, 1f), 0f..1f); setProgress { end(it.coerceIn(0f, 1f)); true } }.pointerInput(Unit) {
        awaitEachGesture {
            val d = awaitFirstDown(pass = PointerEventPass.Main); d.consume()
            scope.launch { grow.animateTo(1f) }
            var x = (d.position.x / size.width).coerceIn(0f, 1f); move(x)
            while (true) { val c = awaitPointerEvent().changes.firstOrNull { it.id == d.id } ?: break; c.consume(); if (!c.pressed) break; x = (c.position.x / size.width).coerceIn(0f, 1f); move(x) }
            end(x); scope.launch { grow.animateTo(0f) }
        }
    }) {
        val high = (4 + 5 * grow.value).dp.toPx(); val y = (size.height - high) / 2; val x = size.width * value.coerceIn(0f, 1f); val knob = (6.5f + 3 * grow.value).dp.toPx(); val gap = knob + 3.dp.toPx(); val r = CornerRadius(high / 2)
        if (x + gap < size.width) drawRoundRect(Color.White.copy(alpha = 0.35f), Offset(x + gap, y), Size(size.width - x - gap, high), r)
        if (x - gap > 0) drawRoundRect(p.accent, Offset(0f, y), Size(x - gap, high), r)
        drawCircle(p.accent, knob, Offset(x.coerceIn(knob, size.width - knob), size.height / 2))
    }
}
