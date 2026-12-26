// Shorts, a tab like the others: YouTube's Shorts page shows through where the page would be, with our title and buttons over it. The next and the previous one
// lie below and above it as pictures and come along under the finger; the real one takes the picture's place once it plays.
package app.turboviewer.ui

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
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import app.turboviewer.Glow
import app.turboviewer.Model
import app.turboviewer.R
import coil3.compose.AsyncImage
import com.kyant.backdrop.backdrops.LayerBackdrop
import com.kyant.backdrop.backdrops.layerBackdrop
import com.kyant.backdrop.backdrops.rememberLayerBackdrop
import kotlin.math.abs
import kotlin.math.sign
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import turbonzl.kit.*

/** The Short's own colours, soft and a little darker, over all of the screen. */
private fun DrawScope.glow(g: Glow?) {
    drawRect(Color.Black)
    if (g != null) { drawImage(g.pic, dstOffset = IntOffset(-(size.width * 0.06f).roundToInt(), -(size.height * 0.06f).roundToInt()), dstSize = IntSize((size.width * 1.12f).roundToInt(), (size.height * 1.12f).roundToInt()), filterQuality = FilterQuality.High); drawRect(Color.Black.copy(alpha = 0.38f)) }
}
/** What glass over a Short looks through: a web view cannot be looked through, so it is the Short's colours, drawn where nobody sees them. */
@Composable
fun rememberGlowBehind(m: Model): LayerBackdrop {
    val behind = rememberLayerBackdrop()
    if (LocalLook.current.glass) Box(Modifier.fillMaxSize().graphicsLayer { alpha = 0.004f }.layerBackdrop(behind)) { Canvas(Modifier.fillMaxSize()) { glow(m.glow) } }
    return behind
}

/** Where the Shorts are between one and the next. Everything drawn follows [pull]. */
private class Reel(private val m: Model, private val scope: CoroutineScope) {
    var tall = 1f
    /** How far the one on screen is from its place, in pixels. */
    var pull by mutableFloatStateOf(0f); private set
    /** A picture stands for the Short that YouTube's page is still going to. */
    var cover by mutableStateOf<String?>(null); private set
    /** The one just left still slides out, live, on this side of the cover: 1 above it, -1 below. */
    private var leaving by mutableIntStateOf(0)
    private var line by mutableStateOf<List<String>>(emptyList()); private var behind by mutableStateOf("")
    private var job: Job? = null; private var owed = 0; private var sentAt = 0L
    private val live get() = m.short?.takeIf { cover == null || it.about.id == cover }
    val at get() = cover ?: m.short?.about?.id.orEmpty()
    val next get() = if (leaving < 0) "" else (live?.next ?: line).firstOrNull().orEmpty()
    val prev get() = if (leaving > 0) "" else live?.prev ?: behind
    /** How far YouTube's own page is from its place. */
    val web get() = if (leaving != 0) pull - leaving * tall else if (cover != null) 0f else pull

    private fun put(v: Float) { pull = v; m.tube.moveShort(web) }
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
        val to = if (dir > 0) next else prev; val now = at; val ahead = live?.next ?: line
        line = if (dir > 0) ahead.drop(1) else listOf(now) + ahead; behind = if (dir > 0) now else ""
        leaving = if (cover == null) dir else 0; cover = to
        pull += dir * tall
        if (owed == 0) { m.shortsCmd(if (dir > 0) "next" else "prev"); sentAt = SystemClock.elapsedRealtime() }
        owed += dir
        move(speed) {}
    }
    /** YouTube's page is at another Short: the ones swiped past meanwhile follow. */
    suspend fun arrived() {
        if (owed == 0) return
        owed -= if (owed > 0) 1 else -1
        if (owed != 0) { delay(80); m.shortsCmd(if (owed > 0) "next" else "prev"); sentAt = SystemClock.elapsedRealtime() }
    }
    fun uncover() { cover = null; owed = 0 }
    val late get() = SystemClock.elapsedRealtime() - sentAt > 4000
}

private class Heart(val at: Offset, val turn: Float) { val grow = Animatable(0f); val rise = Animatable(0f) }

@Composable
fun ShortsScreen(m: Model, low: Dp) {
    val s = m.short
    var sheet by remember { mutableStateOf("") }
    var fast by remember { mutableStateOf(false) }
    /** A finger has the line at the bottom. */
    var seeking by remember { mutableStateOf(false) }; val aside by animateFloatAsState(if (seeking) 0.2f else 1f, tween(140))
    val scope = rememberCoroutineScope()
    val reel = remember { Reel(m, scope) }
    val hearts = remember { mutableStateListOf<Heart>() }
    val menus = LocalMenus.current
    val screen = LocalConfiguration.current.screenHeightDp
    val top = WindowInsets.statusBars.getTop(LocalDensity.current); val lowPx = with(LocalDensity.current) { low.roundToPx() }
    val id = s?.about?.id.orEmpty()
    LaunchedEffect(id) { if (id.isNotEmpty()) reel.arrived() }
    // the picture goes once the Short itself plays under it
    val playing = s != null && id == reel.cover && !s.waiting && s.t > 0.05
    val veil = remember { Animatable(1f) }
    LaunchedEffect(reel.cover) { veil.snapTo(1f); if (reel.cover != null) while (true) { delay(250); if (reel.late) { veil.animateTo(0f, tween(180)); reel.uncover(); break } } }
    LaunchedEffect(playing) { if (playing) { veil.animateTo(0f, tween(180)); reel.uncover() } }
    fun like() { if (s?.about?.canLike == false) m.say("Sign in to YouTube to like Shorts") else m.shortsCmd("like") }
    Box(Modifier.fillMaxSize().clipToBounds().onSizeChanged { reel.tall = it.height.toFloat() }.pointerInput(Unit) {
        var lastTap = 0L; var tap: Job? = null
        awaitEachGesture {
            val down = awaitFirstDown(); val speed = VelocityTracker(); speed.addPosition(down.uptimeMillis, down.position)
            var from = 0f; var dragging = false; var held = false; var up = false; var ended = down; val rate = m.short?.rate ?: 1.0
            while (!up) {
                val e = nextOrStill(if (dragging || held) 3_600_000L else 380L)
                if (e == null) { if (seeking) break; held = true; if (down.position.x > size.width * 0.7f || down.position.x < size.width * 0.3f) { fast = true; m.shortsCmd("rate", "r" to 2) } else m.shortsCmd("pause"); continue }
                val c = e.changes.firstOrNull { it.id == down.id } ?: break
                if (c.isConsumed) break // the line at the bottom took it
                speed.step(c)
                val d = c.position - down.position
                if (!dragging && !held && abs(d.y) > viewConfiguration.touchSlop && abs(d.y) > abs(d.x)) { dragging = true; from = down.position.y + viewConfiguration.touchSlop * sign(d.y); reel.hold() }
                if (dragging) { c.consume(); reel.drag(c.position.y - from) }
                if (!c.pressed) { up = true; ended = c }
            }
            if (fast) { fast = false; m.shortsCmd("rate", "r" to rate) } else if (held) m.shortsCmd("play")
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
        // the Short is shown whole, never cut: what it leaves of the screen (behind the clock, beside it, behind the dock) has its own colours
        Canvas(Modifier.fillMaxSize()) {
            val g = m.glow; val y = top + reel.web; val r = g?.at
            val hole = if (r != null && r[2] > 0) Rect(Offset(r[0].dp.toPx(), y + r[1].dp.toPx()), androidx.compose.ui.geometry.Size(r[2].dp.toPx(), r[3].dp.toPx())) else Rect(0f, y, size.width, y + size.height - top - lowPx)
            clipRect(hole.left, hole.top, hole.right, hole.bottom, ClipOp.Difference) { glow(g) }
        }
        if (s == null) m.shown?.takeIf { it.short }?.let { Still(it.id, top, low) }
        val shown = reel.cover; if (shown != null) key(shown) { Still(shown, top, low, Modifier.graphicsLayer { translationY = reel.pull; alpha = veil.value }) }
        val next = reel.next; if (next.isNotEmpty()) key(next) { Still(next, top, low, Modifier.graphicsLayer { translationY = reel.pull + size.height; alpha = if (reel.pull < 0f) 1f else 0f }) }
        val prev = reel.prev; if (prev.isNotEmpty()) key(prev) { Still(prev, top, low, Modifier.graphicsLayer { translationY = reel.pull - size.height; alpha = if (reel.pull > 0f) 1f else 0f }) }

        val here = s != null && id == reel.at
        // what belongs to the Short goes along with it
        Box(Modifier.fillMaxSize().graphicsLayer { translationY = reel.pull; alpha = 1f - (abs(reel.pull) / max(1f, size.height) * 1.6f).coerceIn(0f, 1f) }.statusBarsPadding().padding(bottom = low)) {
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
                        Disc(R.drawable.ic_l_message_circle, "Comments", if (a == null) "" else s?.comments?.ifEmpty { null } ?: m.shortThread.count, sheet == "comments") { sheet = "comments" }
                        Disc(R.drawable.ic_l_share_2, "Share") { a?.let { m.share("https://www.youtube.com/shorts/${it.id}") } }
                    }
                    Column(Modifier.fillMaxWidth().graphicsLayer { alpha = aside }, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (a != null && a.channel.isNotEmpty()) Row(Modifier.clickable(remember { MutableInteractionSource() }, null) { if (a.channelId.isNotEmpty()) m.openChannel("/channel/${a.channelId}", a.channel, a.avatar) }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) { Face(if (m.flag("channelPics", true)) a.avatar else "", a.channel.removePrefix("@"), 36.dp); Text(a.channel, color = Color.White, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        Text(a?.title ?: m.shown?.takeIf { it.short && s == null }?.title.orEmpty(), Modifier.clickable(remember { MutableInteractionSource() }, null) { sheet = "about" }, color = Color.White, style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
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
            Box(Modifier.spot(spot)) { OnVideo(R.drawable.ic_l_settings, "Speed and quality") { playerMenu(menus, spot.rect, s?.rate ?: 1.0, s?.q.orEmpty().ifEmpty { "auto" }, s?.qs.orEmpty(), s?.cc == true, { a, p -> if (p == null) m.shortsCmd(a) else m.shortsCmd(a, p) }) { m.act.enterPip() } } }
        }
        AnimatedVisibility(fast, Modifier.align(Alignment.TopCenter).statusBarsPadding().padding(16.dp), enter = scaleIn(spring(dampingRatio = 0.6f, stiffness = 700f)) + fadeIn(), exit = scaleOut() + fadeOut()) { Pill("2× speed") }
        val ink = LocalPalette.current.accent
        for (h in hearts) key(h) {
            LaunchedEffect(h) { h.grow.animateTo(1f, spring(dampingRatio = 0.45f, stiffness = 500f)); }
            LaunchedEffect(h) { delay(420); h.rise.animateTo(1f, tween(360)); hearts.remove(h) }
            Glyph(R.drawable.ic_heart_full, null, Modifier.size(96.dp).graphicsLayer { translationX = h.at.x - size.width / 2; translationY = h.at.y - size.height / 2 - h.rise.value * 90.dp.toPx(); rotationZ = h.turn; val k = h.grow.value * (1f + 0.25f * h.rise.value); scaleX = k; scaleY = k; alpha = 1f - h.rise.value }, ink)
        }
    }
    when (sheet) {
        "comments" -> Sheet({ sheet = "" }, "Comments" + m.shortThread.count.let { if (it.isEmpty()) "" else "  $it" }) { Column(Modifier.fillMaxWidth().height((screen * 0.66f).dp)) { Comments(m, short = true) } }
        "about" -> Sheet({ sheet = "" }, "About this Short") { Column(Modifier.fillMaxWidth().heightIn(max = (screen * 0.66f).dp)) { Description(s?.about) { sheet = ""; m.openPath(it) } } }
    }
}

/** A Short before it plays: its picture where the video will be, and the same picture blurred round it. */
@Composable
private fun Still(id: String, top: Int, low: Dp, modifier: Modifier = Modifier) = Box(modifier.fillMaxSize().clipToBounds().background(Color.Black)) {
    val url = "https://i.ytimg.com/vi/$id/oar2.jpg" // the one with the Short's own shape
    AsyncImage(url, null, Modifier.fillMaxSize().graphicsLayer { scaleX = 1.15f; scaleY = 1.15f }.blur(36.dp), contentScale = ContentScale.Crop, alpha = 0.62f)
    AsyncImage(url, null, Modifier.fillMaxSize().padding(top = with(LocalDensity.current) { top.toDp() }, bottom = low), contentScale = ContentScale.Fit)
}

@Composable
private fun Disc(icon: Int, name: String, under: String = "", on: Boolean = false, modifier: Modifier = Modifier, run: () -> Unit) = Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
    Box(modifier) { OnVideo(icon, name, 48, on, run) }
    if (under.isNotEmpty()) Text(under, color = Color.White, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold)
}
