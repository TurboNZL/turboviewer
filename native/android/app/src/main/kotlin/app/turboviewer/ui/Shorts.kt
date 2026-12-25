// Shorts, a tab like the others: YouTube's Shorts page shows through where the page would be, with our title and buttons over it.
package app.turboviewer.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.turboviewer.Model
import app.turboviewer.R
import com.kyant.backdrop.backdrops.rememberLayerBackdrop
import kotlin.math.abs
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import turbonzl.kit.*

@Composable
fun ShortsScreen(m: Model, low: Dp) {
    val s = m.short
    var sheet by remember { mutableStateOf("") }
    var fast by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val high = LocalConfiguration.current.screenHeightDp
    Column(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxWidth().windowInsetsTopHeight(WindowInsets.statusBars).background(Color.Black))
        Box(Modifier.weight(1f).fillMaxWidth().pointerInput(Unit) {
            var lastTap = 0L; var tap: Job? = null
            awaitEachGesture {
                val down = awaitFirstDown(); val speed = VelocityTracker(); speed.addPosition(down.uptimeMillis, down.position)
                var dy = 0f; var dragging = false; var held = false; var up = false
                while (!up) {
                    val e = withTimeoutOrNull(if (dragging || held) 3_600_000L else 380L) { awaitPointerEvent() }
                    if (e == null) { held = true; if (down.position.x > size.width * 0.7f || down.position.x < size.width * 0.3f) { fast = true; m.shortsCmd("rate", "r" to 2) } else m.shortsCmd("pause"); continue }
                    val c = e.changes.firstOrNull { it.id == down.id } ?: break
                    speed.addPosition(c.uptimeMillis, c.position)
                    if (!c.pressed) { up = true; break }
                    val d = c.position - down.position
                    if (!dragging && !held && abs(d.y) > viewConfiguration.touchSlop && abs(d.y) > abs(d.x)) dragging = true
                    if (dragging) { dy = d.y; c.consume(); m.tube.moveShort(dy) }
                }
                if (fast) { fast = false; m.shortsCmd("rate", "r" to 1) } else if (held) m.shortsCmd("play")
                else if (dragging) { val v = speed.calculateVelocity().y; when { dy < -size.height * 0.18f || v < -900 -> m.shortsCmd("next"); dy > size.height * 0.18f || v > 900 -> m.shortsCmd("prev"); else -> m.tube.moveShort(0f, 180) } }
                else if (up) {
                    if (down.uptimeMillis - lastTap < 300) { tap?.cancel(); if (m.short?.about?.liked != true) m.shortsCmd("like") } else tap = scope.launch { delay(240); m.shortsCmd("toggle") }
                    lastTap = down.uptimeMillis
                }
            }
        }) {
            if (s == null) { m.shown?.takeIf { it.short }?.let { Picture(it.thumb, Modifier.fillMaxSize()) }; Loading(Modifier.align(Alignment.Center).size(56.dp)) }
            else {
                if (s.waiting) Loading(Modifier.align(Alignment.Center).size(56.dp))
                else if (s.paused) Glyph(R.drawable.ic_l_play, "Paused", Modifier.align(Alignment.Center).size(72.dp), Color.White.copy(alpha = 0.85f))
            }
            if (fast) Text("2× speed", Modifier.align(Alignment.TopCenter).padding(16.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.6f)).padding(horizontal = 14.dp, vertical = 6.dp), color = Color.White, style = MaterialTheme.typography.labelLarge)
            Row(Modifier.fillMaxWidth().padding(10.dp)) { if (m.shortsOver) Disc(R.drawable.ic_l_arrow_left, "Back") { m.back() }; Spacer(Modifier.weight(1f)); VolumeKey(if (s?.muted == true) 0 else s?.vol ?: 100, 48, 0.4f) { m.shortsCmd("vol", "v" to it) } }
            Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.7f)))).padding(start = 16.dp, end = 10.dp, top = 60.dp, bottom = 2.dp)) {
                Column {
                    val a = s?.about
                    // the keys stand above the title, where a thumb reaches the lowest of them (owner, 25 Dec: Share was too low)
                    Column(Modifier.align(Alignment.End).padding(bottom = 14.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        Disc(if (a?.liked == true) R.drawable.ic_heart_full else R.drawable.ic_l_heart, if (a?.liked == true) "Take the like back" else "Like", a?.likes.orEmpty(), if (a?.liked == true) LocalPalette.current.accent else Color.White) { if (a?.canLike == false) m.say("Sign in to YouTube to like Shorts") else m.shortsCmd("like") }
                        Disc(R.drawable.ic_l_message_circle, "Comments", s?.comments?.ifEmpty { null } ?: m.shortThread.count) { sheet = "comments" }
                        Disc(R.drawable.ic_l_share_2, "Share") { a?.let { m.share("https://www.youtube.com/shorts/${it.id}") } }
                    }
                    Column(Modifier.fillMaxWidth().padding(bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (a != null && a.channel.isNotEmpty()) Row(Modifier.clickable(remember { MutableInteractionSource() }, null) { if (a.channelId.isNotEmpty()) m.openChannel("/channel/${a.channelId}", a.channel, a.avatar) }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) { Face(if (m.flag("channelPics", true)) a.avatar else "", a.channel.removePrefix("@"), 36.dp); Text(a.channel, color = Color.White, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                        Text(a?.title ?: m.shown?.takeIf { it.short }?.title.orEmpty(), Modifier.clickable(remember { MutableInteractionSource() }, null) { sheet = "about" }, color = Color.White, style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                    var seek by remember { mutableStateOf<Float?>(null) }
                    if (s != null && s.d > 0) SeekBar(seek ?: (s.t / s.d).toFloat(), !s.paused && !s.waiting, { seek = it }) { m.shortsCmd("seek", "t" to it * s.d); seek = null } else Spacer(Modifier.height(40.dp))
                }
            }
        }
        Spacer(Modifier.fillMaxWidth().height(low).background(Color.Black)) // the dock lies here
    }
    when (sheet) {
        "comments" -> Sheet({ sheet = "" }, "Comments" + m.shortThread.count.let { if (it.isEmpty()) "" else "  $it" }) { Column(Modifier.fillMaxWidth().height((high * 0.66f).dp)) { Comments(m, short = true) } }
        "about" -> Sheet({ sheet = "" }, "About this Short") { Column(Modifier.fillMaxWidth().heightIn(max = (high * 0.66f).dp)) { Description(s?.about) { sheet = ""; m.openPath(it) } } }
    }
}

@Composable
private fun Disc(icon: Int, name: String, under: String = "", ink: Color = Color.White, run: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Box(Modifier.size(48.dp).squeeze(source, 0.88f).clip(CircleShape).background(Color.Black.copy(alpha = 0.4f)).clickable(source, null, onClick = run), contentAlignment = Alignment.Center) { Glyph(icon, name, Modifier.size(24.dp), ink) }
        if (under.isNotEmpty()) Text(under, color = Color.White, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold)
    }
}
