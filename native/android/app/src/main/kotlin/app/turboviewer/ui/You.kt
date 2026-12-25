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
import app.turboviewer.*
import app.turboviewer.R
import kotlinx.coroutines.launch
import turbonzl.kit.*

private class Way(val title: String, val under: String, val icon: Int, val go: (Model) -> Unit)
private val WAYS = listOf(
    Way("Subscriptions", "New videos from your channels", R.drawable.ic_l_rss) { it.openPath("/feed/subscriptions") },
    Way("Watch later", "Saved for later", R.drawable.ic_l_clock) { it.openPath("/playlist?list=WL", "Watch later") },
    Way("Liked videos", "Everything you liked", R.drawable.ic_l_heart) { it.openPath("/playlist?list=LL", "Liked videos") },
    Way("Playlists", "Your own and saved ones", R.drawable.ic_l_list_video) { it.openPath("/feed/playlists") },
    Way("YouTube’s history", "What YouTube remembers", R.drawable.ic_l_history) { it.openPath("/feed/history") },
    Way("Twitch", "Who is live now", R.drawable.ic_l_tv) { it.open(Page.Twitch()) },
)

@Composable
fun YouPage(m: Model, room: PaddingValues) {
    val h = m.history
    val state = rememberLazyGridState()
    LaunchedEffect(m.data.version, m.data.ready) { if (m.data.ready) h.loadToday() }
    LaunchedEffect(m.toTop) { if (m.toTop > 0) state.animateScrollToItem(0) }
    Grid(state, room) {
        whole("ways") {
            BoxWithConstraints {
                val across = if (maxWidth > 700.dp) 3 else 2
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { for (row in WAYS.chunked(across)) Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(8.dp)) { for (w in row) Column(Modifier.weight(1f).fillMaxHeight().card().clip(RoundedCornerShape(LocalLook.current.card)).clickable { w.go(m) }.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { Glyph(w.icon, null, Modifier.size(22.dp), LocalPalette.current.accent); Text(w.title, style = MaterialTheme.typography.titleSmall); Small(w.under) } } }
            }
        }
        h.today?.let { t -> whole("today") { Section("Today") {
            if (t.plays == 0) Small("Nothing yet.") else Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) { Number("%,d".format(t.plays), if (t.plays == 1) "watch" else "watches"); if (t.ms > 0) Number(span(t.ms), "watched"); Number("%,d".format(t.channels), if (t.channels == 1) "channel" else "channels") }
        } } }
        if (h.recent.isNotEmpty()) whole("recent") { Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Watched recently", Modifier.padding(start = 6.dp, top = 6.dp), style = MaterialTheme.typography.titleMedium)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) { items(h.recent.filter { !it.twitch }, { it.id }) { w -> Column(Modifier.width(190.dp).card().clip(RoundedCornerShape(LocalLook.current.card)).clickable { m.openPath(w.path) }) { Picture(if (m.flag("thumbs", true)) thumbOf(w.videoId) else "", Modifier.fillMaxWidth().aspectRatio(16 / 9f)); Column(Modifier.padding(10.dp)) { Text(w.title, style = MaterialTheme.typography.labelLarge, maxLines = 2, minLines = 2, overflow = TextOverflow.Ellipsis); Small(w.channel) } } } }
        } }
        whole("accounts") { Accounts(m) }
    }
}

@Composable
fun Number(big: String, small: String) = Column { Text(big, style = MaterialTheme.typography.headlineSmall); Small(small) }

@Composable
fun Accounts(m: Model) = Section("Accounts") {
    Row(verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Text("YouTube", style = MaterialTheme.typography.titleSmall); Small(if (m.signedIn) "Signed in" else "Not signed in") }; KButton(if (m.signedIn) "Switch account" else "Sign in", strong = !m.signedIn) { m.signIn(m.signedIn) } }
    Row(verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Text("Twitch", style = MaterialTheme.typography.titleSmall); Small(if (m.twitch.signedIn) "Signed in" else "Not signed in") }; KButton(if (m.twitch.signedIn) "Open Twitch" else "Sign in") { m.open(Page.Twitch().apply { site = if (m.twitch.signedIn) "https://m.twitch.tv/" else "https://m.twitch.tv/login" }) } }
}

@Composable
fun BellPage(m: Model, room: PaddingValues) {
    val menus = LocalMenus.current
    LaunchedEffect(Unit) { m.loadNotes() }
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
