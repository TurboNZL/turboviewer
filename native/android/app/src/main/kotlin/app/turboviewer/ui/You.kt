// You: YouTube's lists, today, what was watched last, the accounts; and the bell's notifications.
package app.turboviewer.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import app.turboviewer.*
import app.turboviewer.R
import kotlinx.coroutines.launch
import turbonzl.kit.*

@Composable
fun Number(big: String, small: String) = Column { Text(big, style = MaterialTheme.typography.headlineSmall); Small(small) }

@Composable
fun BellPage(m: Model, room: PaddingValues) {
    val menus = LocalMenus.current
    // asked again every minute while this page is in front, and on coming back to the app (notes of 26 Dec: "by themselves")
    val owner = androidx.compose.ui.platform.LocalLifecycleOwner.current
    LaunchedEffect(owner) { owner.repeatOnLifecycle(Lifecycle.State.RESUMED) { while (true) { m.loadNotes(); delay(60_000) } } }
    val notes = m.notes
    Grid(rememberLazyGridState(), room) {
        if (notes == null) whole("busy") { Busy() }
        else if (notes.isEmpty()) whole("none") { Sorry(m.notesWhy.ifEmpty { "No notifications." }) { m.loadNotes() } }
        else {
            if (notes.any { !it.read && it.seen.isNotEmpty() }) whole("all") { Row { KButton("Mark all read") { notes.forEach(m::readNote) } } }
            items(notes, { it.path + it.text + it.whenAgo }) { n ->
                val source = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }
                Row(Modifier.fillMaxWidth().opens(source, { m.readNote(n); if (n.path.isNotEmpty()) m.openPath(n.path) }) { at -> menus.open = MenuSpec(at, listOfNotNull(if (!n.read && n.seen.isNotEmpty()) MenuItem("Mark as read", icon = R.drawable.ic_l_check) { m.readNote(n) } else null, if (n.hide.isNotEmpty()) MenuItem("Hide this notification", icon = R.drawable.ic_l_eye_off) { m.removeNote(n) } else null)) }.card().padding(10.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Face(n.avatar, n.text, 42.dp)
                    Column(Modifier.weight(1f)) { Text(n.text, style = MaterialTheme.typography.bodyMedium, fontWeight = if (n.read) null else FontWeight.SemiBold, maxLines = 3, overflow = TextOverflow.Ellipsis); Small(n.whenAgo) }
                    if (n.thumb.isNotEmpty()) Picture(n.thumb, Modifier.width(88.dp).aspectRatio(16 / 9f).clip(RoundedCornerShape(8.dp)))
                    if (!n.read) Box(Modifier.size(8.dp).clip(CircleShape).background(LocalPalette.current.accent))
                }
            }
        }
    }
}
