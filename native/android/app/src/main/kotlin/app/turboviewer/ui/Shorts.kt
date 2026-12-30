// Shorts, a tab like the others: YouTube's Shorts page shows through where the page would be, with our title and buttons over it. The next and the previous one
// lie below and above it as pictures and come along under the finger; the real one takes the picture's place once it plays.
package app.turboviewer.ui

import android.graphics.Bitmap
import android.graphics.Paint
import android.os.SystemClock
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import app.turboviewer.Model
import app.turboviewer.R
import app.turboviewer.Tube
import coil3.SingletonImageLoader
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.request.allowHardware
import coil3.toBitmap
import com.kyant.backdrop.backdrops.LayerBackdrop
import com.kyant.backdrop.backdrops.layerBackdrop
import com.kyant.backdrop.backdrops.rememberLayerBackdrop
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.sign
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import turbonzl.kit.*

/**
 * The colours round the Shorts. They stay where they are, whatever is swiped: only what they show changes, from the one Short's to the next one's as far as it is
 * pulled in. What is on screen follows the video softly.
 */
class Light {
    private val pic = Bitmap.createBitmap(18, 32, Bitmap.Config.ARGB_8888); private val on = android.graphics.Canvas(pic); private val all = android.graphics.Rect(0, 0, 18, 32)
    private val brush = Paint(Paint.FILTER_BITMAP_FLAG); private val known = object : LinkedHashMap<String, Bitmap>(32, 0.75f, true) { override fun removeEldestEntry(e: MutableMap.MutableEntry<String, Bitmap>) = size > 24 }
    /** Rises when there is something new to draw, and when a Short's colours became known. */
    var drawn by mutableIntStateOf(0); private set
    var news by mutableIntStateOf(0); private set
    /** The Short that is being pulled in, and how far, 0 to 1. */
    var beside by mutableStateOf(""); private set
    var much by mutableFloatStateOf(0f); private set
    fun learn(id: String, b: Bitmap) { if (id.isEmpty()) return; known[id] = b; news++ }
    fun of(id: String): Bitmap? = known[id]
    fun lean(id: String, much: Float) { beside = id; this.much = much }
    fun toward(b: Bitmap, much: Float) { brush.alpha = (much * 255).roundToInt().coerceIn(1, 255); on.drawBitmap(b, null, all, brush); drawn++ }

    /** Between `top` and `end` (pixels), gone softly at both: nothing runs behind the clock, and below it goes out behind the dock. */
    fun draw(d: DrawScope, top: Float, end: Float, from: Float) = with(d) {
        drawRect(Color.Black); drawn; news
        if (end <= top) return
        clipRect(0f, top, size.width, end) {
            val at = IntOffset(-(size.width * 0.06f).roundToInt(), (top - (end - top) * 0.06f).roundToInt()); val big = IntSize((size.width * 1.12f).roundToInt(), ((end - top) * 1.12f).roundToInt())
            drawImage(pic.asImageBitmap(), dstOffset = at, dstSize = big, filterQuality = FilterQuality.High)
            if (much > 0f) of(beside)?.let { drawImage(it.asImageBitmap(), dstOffset = at, dstSize = big, alpha = much.coerceIn(0f, 1f), filterQuality = FilterQuality.High) }
            drawRect(Color.Black.copy(alpha = 0.38f))
            val soft = 28.dp.toPx(); drawRect(Brush.verticalGradient(listOf(Color.Black, Color.Transparent), top, top + soft), Offset(0f, top), Size(size.width, soft))
            if (end > from) drawRect(Brush.verticalGradient(listOf(Color.Transparent, Color.Black), from, end), Offset(0f, from), Size(size.width, end - from))
        }
    }
}
/** What glass over a Short looks through: a web view cannot be looked through, so it is the Short's colours, drawn where nobody sees them. */
@Composable
fun rememberGlowBehind(m: Model, low: Dp): LayerBackdrop {
    val behind = rememberLayerBackdrop(); val top = WindowInsets.statusBars.getTop(LocalDensity.current).toFloat()
    if (LocalLook.current.glass) Box(Modifier.fillMaxSize().graphicsLayer { alpha = 0.004f }.layerBackdrop(behind)) { Canvas(Modifier.fillMaxSize()) { val l = low.toPx(); m.light.draw(this, top, size.height - l / 2, size.height - l) } }
    return behind
}
/** Where the panel begins over a Short, which gets smaller to stay whole above it. */
@Composable
fun shortsPanelTop(clock: Dp, low: Dp): Dp = clock + (LocalConfiguration.current.screenHeightDp.dp - clock - low) * 0.36f

private fun still(id: String) = "https://i.ytimg.com/vi/$id/oar2.jpg" // the one with the Short's own shape

/** Where the Shorts are between one and the next. Everything drawn follows [pull]. */
private class Reel(private val m: Model, private val scope: CoroutineScope) {
    var tall = 1f
    /** How far the one on screen is from its place, in pixels. */
    var pull by mutableFloatStateOf(0f); private set
    /** A picture stands for the Short that YouTube's page is still going to. */
    var cover by mutableStateOf<String?>(null); private set
    /** The one just left still slides out, live, on this side of the cover: 1 above it, -1 below. */
    var leaving by mutableIntStateOf(0); private set
    private var line by mutableStateOf<List<String>>(emptyList()); private var behind by mutableStateOf<List<String>>(emptyList())
    private var job: Job? = null; private var owed = 0; private var sentAt = 0L
    private val live get() = m.short?.takeIf { cover == null || it.about.id == cover }
    val at get() = cover ?: m.short?.about?.id.orEmpty()
    val next get() = if (leaving < 0) "" else (live?.next ?: line).firstOrNull().orEmpty()
    val prev get() = if (leaving > 0) "" else (live?.back ?: behind).firstOrNull().orEmpty()
    /** How far YouTube's own page is from its place. */
    val web get() = if (leaving != 0) pull - leaving * tall else if (cover != null) 0f else pull

    private fun put(v: Float) { pull = v; m.tube.moveShort(web); m.light.lean(if (v < 0) next.ifEmpty { left } else if (v > 0) prev.ifEmpty { left } else "", abs(v) / tall) }
    /** The one that slides out. */
    private var left = ""
    private var from = 0f
    fun hold() { job?.cancel(); from = pull }
    fun drag(y: Float) { var v = from + y; if ((v < 0 && next.isEmpty() || v > 0 && prev.isEmpty()) && leaving == 0) v *= 0.25f; put(v.coerceIn(-tall, tall)) }
    fun let(speed: Float) {
        val dir = when { speed < -900 -> 1; speed > 900 -> -1; pull < -tall * 0.18f -> 1; pull > tall * 0.18f -> -1; else -> 0 }
        if (dir == 0 || (if (dir > 0) next else prev).isEmpty() || dir * pull > 0) { back(speed); if (dir > 0 && next.isEmpty() && cover == null && pull <= 0) m.shortsCmd("next") } else go(dir, speed)
    }
    private fun back(speed: Float) = move(speed) {}
    private fun move(speed: Float, then: () -> Unit) {
        job?.cancel(); job = scope.launch { animate(pull, 0f, speed.coerceIn(-9000f, 9000f), spring(dampingRatio = 0.95f, stiffness = 420f, visibilityThreshold = 0.5f)) { v, _ -> put(v) }; leaving = 0; put(0f); then() }
    }
    private fun go(dir: Int, speed: Float) {
        val to = if (dir > 0) next else prev; val now = at; val ahead = live?.next ?: line; val seen = live?.back ?: behind
        line = if (dir > 0) ahead.drop(1) else listOf(now) + ahead; behind = if (dir > 0) listOf(now) + seen else seen.drop(1); left = now
        leaving = if (cover == null) dir else 0; cover = to
        put(pull + dir * tall)
        if (owed == 0) { m.shortsCmd(if (dir > 0) "next" else "prev"); sentAt = SystemClock.elapsedRealtime() }
        owed += dir
        move(speed) {}
    }
    /** YouTube's page is at another Short: the ones swiped past meanwhile follow. */
    suspend fun arrived() {
        // it went on by itself, or somewhere else than was thought: what is shown is what is there
        if (owed == 0) { if (cover != null) cover = m.short?.about?.id; return }
        owed -= if (owed > 0) 1 else -1
        if (owed != 0) { delay(80); m.shortsCmd(if (owed > 0) "next" else "prev"); sentAt = SystemClock.elapsedRealtime() }
        else if (cover != null && cover != m.short?.about?.id) cover = m.short?.about?.id
    }
    fun uncover() { cover = null; owed = 0 }
    val late get() = SystemClock.elapsedRealtime() - sentAt > 4000
}

private class Heart(val at: Offset, val turn: Float) { val grow = Animatable(0f); val rise = Animatable(0f) }

@Composable
fun ShortsScreen(m: Model, low: Dp, panel: PanelState) {
    val s = m.short
    var fast by remember { mutableStateOf(false) }
    /** A finger has the line at the bottom. */
    var seeking by remember { mutableStateOf(false) }; val aside by animateFloatAsState(if (seeking) 0.2f else 1f, tween(140))
    val scope = rememberCoroutineScope()
    val reel = remember { Reel(m, scope) }
    val hearts = remember { mutableStateListOf<Heart>() }
    val menus = LocalMenus.current
    val top = WindowInsets.statusBars.getTop(LocalDensity.current); val lowPx = with(LocalDensity.current) { low.roundToPx() }
    val id = s?.about?.id.orEmpty()
    LaunchedEffect(id) { if (id.isNotEmpty()) reel.arrived() }
    // the picture goes once the Short itself plays under it
    val playing = s != null && id == reel.cover && !s.waiting && s.t > 0.05
    val veil = remember { Animatable(1f) }
    LaunchedEffect(reel.cover) { veil.snapTo(1f); if (reel.cover != null) while (true) { delay(250); if (reel.late) { veil.animateTo(0f, tween(180)); reel.uncover(); break } } }
    LaunchedEffect(playing) { if (playing) { veil.animateTo(0f, tween(180)); reel.uncover() } }
    // ---- the colours round it ----
    val light = m.light; val context = LocalContext.current; val near = listOf(reel.at, reel.next, reel.prev).filter { it.isNotEmpty() }
    LaunchedEffect(near) { for (n in near) if (light.of(n) == null) launch {
        val got = SingletonImageLoader.get(context).execute(ImageRequest.Builder(context).data(still(n)).size(18, 32).allowHardware(false).build()).image?.toBitmap()
        if (got != null && light.of(n) == null) light.learn(n, got)
    } }
    LaunchedEffect(Unit) {
        var on = ""
        snapshotFlow { light.news; val a = reel.at; Triple(a, light.of(a), reel.cover != null) }.collectLatest { (a, b, swiped) ->
            if (b == null) return@collectLatest
            // a swipe has already brought the new colours in with it
            if (on != a && swiped) { on = a; light.toward(b, 1f); return@collectLatest }
            on = a; var last = withFrameNanos { it }; val began = last
            while (last - began < 600_000_000L) { val t = withFrameNanos { it }; light.toward(b, 1f - exp(-(t - last) / 110e6f)); last = t }
        }
    }
    // ---- where it stands: the page, its pictures and the hole they show through all go by this ----
    var wide by remember { mutableIntStateOf(1) }; var high by remember { mutableIntStateOf(1) }
    val stand = Tube.stand(wide, high, top, lowPx); val y0 = stand[0]; val tall = stand[1]; SideEffect { reel.tall = tall.toFloat() }
    val rest = with(LocalDensity.current) { shortsPanelTop(top.toDp(), low).toPx() - 6.dp.toPx() }
    fun size() = 1f + (((rest - top) / tall).coerceIn(0.1f, 1f) - 1f) * panel.open
    fun lift() = (top - y0) * panel.open
    LaunchedEffect(tall, y0, rest) { snapshotFlow { size() to lift() }.collect { (k, y) -> m.tube.shrink(k, y) } }
    DisposableEffect(Unit) { onDispose { m.tube.shrink(1f, 0f) } }
    fun like() { if (s?.about?.canLike == false) m.say("Sign in to YouTube to like Shorts") else m.shortsCmd("like") }
    Box(Modifier.fillMaxSize().clipToBounds().onSizeChanged { wide = it.width; high = it.height }.pointerInput(Unit) {
        var lastTap = 0L; var tap: Job? = null
        awaitEachGesture {
            val down = awaitFirstDown(); val speed = VelocityTracker(); speed.addPosition(down.uptimeMillis, down.position)
            var from = 0f; var dragging = false; var held = false; var up = false; var ended = down; val room = m.panel.isNotEmpty(); val rate = m.short?.rate ?: 1.0
            while (!up) {
                val e = nextOrStill(if (dragging || held) 3_600_000L else 380L)
                val c = e?.changes?.firstOrNull { it.id == down.id }
                if (e != null && c == null) break
                if (c?.isConsumed == true) break // the line at the bottom took it
                if (!dragging && !held && stayed(c, down, 380, viewConfiguration.touchSlop)) { if (seeking) break; held = true; if (down.position.x > size.width * 0.7f || down.position.x < size.width * 0.3f) { fast = true; m.shortsCmd("rate", "r" to 2) } else m.shortsCmd("pause") }
                if (c == null) continue
                speed.step(c)
                val d = c.position - down.position
                if (!dragging && !held && abs(d.y) > viewConfiguration.touchSlop && abs(d.y) > abs(d.x)) { dragging = true; from = down.position.y + viewConfiguration.touchSlop * sign(d.y); if (!room) reel.hold() }
                if (dragging) { c.consume(); if (!room) reel.drag(c.position.y - from) }
                if (!c.pressed) { up = true; ended = c }
            }
            if (fast) { fast = false; m.shortsCmd("rate", "r" to rate) } else if (held) m.shortsCmd("play")
            else if (dragging && room) { if (up && ended.position.y - from > 40.dp.toPx()) m.show(m.panel) }
            else if (dragging) reel.let(if (up) speed.thrown(down, ended) else 0f)
            else if (up) {
                if (down.uptimeMillis - lastTap < 300) {
                    tap?.cancel(); val a = m.short?.about
                    if (a?.canLike == false) m.say("Sign in to YouTube to like Shorts")
                    else { if (a?.liked != true) m.shortsCmd("like"); hearts += Heart(down.position, ((down.uptimeMillis % 41) - 20).toFloat()) }
                } else tap = scope.launch { delay(240); m.shortsCmd("toggle") }
                lastTap = down.uptimeMillis
            }
        }
    }) {
        // the Short is shown whole, never cut: what it leaves of the room between the clock and the dock has its own colours
        Canvas(Modifier.fillMaxSize()) {
            val k = size(); val y = y0 + lift(); val r = m.glow?.takeIf { it.id == id }?.at; val mid = this.size.width / 2; val end = this.size.height - lowPx / 2f
            // while its picture stands there whole, nothing of the page is to be seen
            val shut = reel.cover != null && reel.leaving == 0 && veil.value >= 1f
            val box = if (r != null && r[2] > 0) Rect(Offset(r[0].dp.toPx(), r[1].dp.toPx()), Size(r[2].dp.toPx(), r[3].dp.toPx())) else Rect(0f, 0f, this.size.width, tall.toFloat())
            val a = (box.top + reel.web).coerceIn(0f, tall.toFloat()); val b = (box.bottom + reel.web).coerceIn(0f, tall.toFloat())
            if (shut || b <= a) light.draw(this, top.toFloat(), end, y0 + tall.toFloat())
            else clipRect(mid + (box.left - mid) * k, y + a * k, mid + (box.right - mid) * k, y + b * k, ClipOp.Difference) { light.draw(this, top.toFloat(), end, y0 + tall.toFloat()) }
        }
        Box(Modifier.graphicsLayer { transformOrigin = TransformOrigin(0.5f, 0f); val k = size(); scaleX = k; scaleY = k; translationY = y0 + lift() }.fillMaxWidth().height(with(LocalDensity.current) { tall.toDp() }).clipToBounds()) {
            if (s == null) m.shown?.takeIf { it.short }?.let { Still(it.id) }
            val shown = reel.cover; if (shown != null) key(shown) { Still(shown, Modifier.graphicsLayer { translationY = reel.pull; alpha = veil.value }) }
            val next = reel.next; if (next.isNotEmpty()) key(next) { Still(next, Modifier.graphicsLayer { translationY = reel.pull + size.height; alpha = if (reel.pull < 0f) 1f else 0f }) }
            val prev = reel.prev; if (prev.isNotEmpty()) key(prev) { Still(prev, Modifier.graphicsLayer { translationY = reel.pull - size.height; alpha = if (reel.pull > 0f) 1f else 0f }) }
        }

        val here = s != null && id == reel.at
        // what belongs to the Short goes along with it
        Box(Modifier.fillMaxSize().graphicsLayer { translationY = reel.pull; alpha = (1f - abs(reel.pull) / max(1f, reel.tall) * 1.6f - panel.open * 1.6f).coerceIn(0f, 1f) }.then(if (m.panel.isEmpty()) Modifier else Modifier.clearAndSetSemantics {}).statusBarsPadding().padding(bottom = low)) {
            if (s == null || (here && s.waiting)) Loading(Modifier.align(Alignment.Center).size(56.dp))
            AnimatedVisibility(here && s != null && s.paused && !s.waiting && reel.cover == null, Modifier.align(Alignment.Center), enter = scaleIn(spring(dampingRatio = 0.5f, stiffness = 600f), 0.4f) + fadeIn(tween(80)), exit = scaleOut(tween(180), 1.5f) + fadeOut(tween(180))) { Glyph(R.drawable.ic_play_full, "Paused", Modifier.size(64.dp), Color.White.copy(alpha = 0.9f)) }
            Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.6f)))).padding(start = 16.dp, end = 10.dp, top = 60.dp, bottom = 2.dp)) {
                Column {
                    val a = s?.about?.takeIf { here }
                    // the keys stand above the title, where a thumb reaches the lowest of them (owner, 25 Dec: Share was too low)
                    Column(Modifier.align(Alignment.End).padding(bottom = 14.dp).graphicsLayer { alpha = aside }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        val liked = a?.liked == true; val pop = remember { Animatable(1f) }; val was = remember { arrayOf<Any?>(a?.id, liked) }
                        LaunchedEffect(a?.id, liked) { if (was[0] == a?.id && was[1] != liked && liked) { pop.snapTo(0.6f); pop.animateTo(1f, spring(dampingRatio = 0.35f, stiffness = 500f)) }; was[0] = a?.id; was[1] = liked }
                        Disc(if (liked) R.drawable.ic_heart_full else R.drawable.ic_l_heart, if (liked) "Take the like back" else "Like", a?.likes.orEmpty(), liked, Modifier.graphicsLayer { scaleX = pop.value; scaleY = pop.value }) { like() }
                        Disc(R.drawable.ic_l_message_circle, "Comments", if (a == null) "" else s?.comments?.ifEmpty { null } ?: m.shortThread.count, m.panel == "comments") { if (m.panel.isEmpty()) m.show("comments") }
                        Disc(R.drawable.ic_l_share_2, "Share") { a?.let { m.share("https://www.youtube.com/shorts/${it.id}") } }
                    }
                    Column(Modifier.fillMaxWidth().graphicsLayer { alpha = aside }, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (a != null && a.channel.isNotEmpty()) Row(Modifier.clickable(remember { MutableInteractionSource() }, null) { if (a.channelId.isNotEmpty()) m.openChannel("/channel/${a.channelId}", a.channel, a.avatar) }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) { Face(if (m.flag("channelPics", true)) a.avatar else null, a.channel.removePrefix("@"), 36.dp); Text(a.channel, Modifier.weight(1f, false), color = Color.White, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis); if (a.channelId.isNotEmpty() && m.panel.isEmpty()) SubscribeKey(m, a.channelId, a.channel, a.sub, over = true) }
                        Text(a?.title ?: m.shown?.takeIf { it.short && s == null }?.title.orEmpty(), Modifier.clickable(remember { MutableInteractionSource() }, null) { if (m.panel.isEmpty()) m.show("about") }, color = Color.White, style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                    Box(Modifier.padding(end = 6.dp)) { if (s != null && here) key(id) {
                        // the length can go missing for a moment while it loads: the line stays, or the finger on it would be lost
                        val long = remember { doubleArrayOf(0.0) }; if (s.d > 0) long[0] = s.d
                        SeekLine(if (long[0] > 0) (s.t / long[0]).toFloat() else 0f, !s.paused && !s.waiting, { seeking = it }) { if (long[0] > 0) m.shortsCmd("seek", "t" to it * long[0]) }
                    } else Spacer(Modifier.height(24.dp)) }
                }
            }
        }
        // these are the player's, not the Short's: they stay
        Row(Modifier.fillMaxWidth().statusBarsPadding().padding(10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (m.shortsOver) OnVideo(R.drawable.ic_l_arrow_left, "Back") { m.back() }
            Spacer(Modifier.weight(1f))
            VolumeKey(if (s?.muted == true) 0 else s?.vol ?: 100, 44) { m.shortsCmd("vol", "v" to it) }
            val spot = remember { Spot() }
            Box(Modifier.spot(spot).lent("player")) { OnVideo(R.drawable.ic_l_settings, "Speed and quality") { playerMenu(menus, spot.rect, s?.rate ?: 1.0, s?.q.orEmpty().ifEmpty { "auto" }, s?.qs.orEmpty(), s?.cc == true, { a, p -> if (p == null) m.shortsCmd(a) else m.shortsCmd(a, p) }) { m.act.enterPip() } } }
        }
        AnimatedVisibility(fast, Modifier.align(Alignment.TopCenter).statusBarsPadding().padding(16.dp), enter = scaleIn(spring(dampingRatio = 0.6f, stiffness = 700f)) + fadeIn(), exit = scaleOut() + fadeOut()) { Pill("2× speed") }
        val ink = LocalPalette.current.accent
        for (h in hearts) key(h) {
            LaunchedEffect(h) { h.grow.animateTo(1f, spring(dampingRatio = 0.45f, stiffness = 500f)); }
            LaunchedEffect(h) { delay(420); h.rise.animateTo(1f, tween(360)); hearts.remove(h) }
            Glyph(R.drawable.ic_heart_full, null, Modifier.size(96.dp).graphicsLayer { translationX = h.at.x - size.width / 2; translationY = h.at.y - size.height / 2 - h.rise.value * 90.dp.toPx(); rotationZ = h.turn; val k = h.grow.value * (1f + 0.25f * h.rise.value); scaleX = k; scaleY = k; alpha = 1f - h.rise.value }, ink)
        }
    }
}

/** A Short before it plays: its picture where the video will be. */
@Composable
private fun Still(id: String, modifier: Modifier = Modifier) = AsyncImage(still(id), null, modifier.fillMaxSize(), contentScale = ContentScale.Fit)

@Composable
private fun Disc(icon: Int, name: String, under: String = "", on: Boolean = false, modifier: Modifier = Modifier, run: () -> Unit) = Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
    Box(modifier) { OnVideo(icon, name, 48, on, run) }
    if (under.isNotEmpty()) Text(under, color = Color.White, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold)
}
