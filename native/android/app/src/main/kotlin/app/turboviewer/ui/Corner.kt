// The corner player's own buttons, in a view that lies on the little video.
package app.turboviewer.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.turboviewer.Model
import app.turboviewer.R
import app.turboviewer.Tube
import turbonzl.kit.Glyph

@Composable
fun CornerKeys(m: Model) = Box(Modifier.fillMaxSize().clip(RoundedCornerShape(Tube.CORNER.dp)).semantics { contentDescription = "Open the video" }.clickable(remember { MutableInteractionSource() }, null) { m.expand() }) {
    val w = m.watching
    Key(if (w.paused) R.drawable.ic_l_play else R.drawable.ic_l_pause, if (w.paused) "Play" else "Pause", Modifier.align(Alignment.TopStart)) { m.toggle() }
    Key(R.drawable.ic_l_x, "Close the video", Modifier.align(Alignment.TopEnd)) { m.closeMini() }
    if (w.d > 0 && !w.live) Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(4.dp).background(Color.White.copy(alpha = 0.3f))) { Box(Modifier.fillMaxWidth((w.t / w.d).toFloat().coerceIn(0f, 1f)).fillMaxHeight().background(m.accent)) }
}
@Composable
private fun Key(icon: Int, name: String, modifier: Modifier, run: () -> Unit) = Box(modifier.size(44.dp).clickable(remember { MutableInteractionSource() }, null, onClick = run), contentAlignment = Alignment.Center) { Box(Modifier.size(32.dp).clip(CircleShape).background(Color.Black.copy(alpha = 0.55f)), contentAlignment = Alignment.Center) { Glyph(icon, name, Modifier.size(17.dp), Color.White) } }
