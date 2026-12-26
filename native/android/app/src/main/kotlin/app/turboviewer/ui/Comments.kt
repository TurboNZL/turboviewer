// Comments under a video or a Short.
package app.turboviewer.ui

import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.turboviewer.Comment
import app.turboviewer.Model
import app.turboviewer.R
import turbonzl.kit.*

@Composable
fun ColumnScope.Comments(m: Model, short: Boolean) {
    val t = if (short) m.shortThread else m.thread
    val list = rememberLazyListState()
    /** The comment being answered; an empty one is a new comment. */
    var writing by remember { mutableStateOf<Comment?>(null) }
    var fresh by remember { mutableStateOf(false) }
    /** The comments whose replies are put away again. */
    val shut = remember(t.id) { mutableStateListOf<String>() }
    LaunchedEffect(t.id) { if (t.state.isEmpty() && !t.busy) m.loadComments(short) }
    LaunchedEffect(list, t.next) { snapshotFlow { (list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= list.layoutInfo.totalItemsCount - 4 }.collect { if (it && t.next.isNotEmpty() && !t.busy) m.loadComments(short, t.next) } }
    if (!short && t.state == "ok" && !fresh && writing == null) KButton("Write one", Modifier.padding(horizontal = 6.dp)) { fresh = true }
    if (fresh || writing != null) Write(m, writing) { fresh = false; writing = null }
    LazyColumn(Modifier.weight(1f).fillMaxWidth(), list, PaddingValues(start = 20.dp, end = 20.dp, top = 12.dp, bottom = 40.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
        for (c in t.items) {
            val r = if (c.rt.isEmpty()) null else t.replies[c.rt]; val open = r != null && c.rt !in shut
            // its replies line belongs to the comment: were it a line of the list, it would float after its comment whenever something above grows
            item("c" + c.cid.ifEmpty { c.author + c.text }) { Column(Modifier.animateItem(), verticalArrangement = Arrangement.spacedBy(18.dp)) { One(m, c, short) { writing = c; fresh = false }
            // a second press puts the replies away again
            if (c.rt.isNotEmpty() && (c.replies.isNotEmpty() || r != null)) Under { Replies(if (c.replies.isEmpty()) "Replies" else c.replies + if (c.replies.last().isLetter() && ' ' in c.replies) "" else if (c.replies == "1") " reply" else " replies", open) {
                if (r == null) m.loadComments(short, c.rt, c.rt) else if (open) shut.add(c.rt) else shut.remove(c.rt)
            } } } }
            if (r == null || !open) continue
            items(r.items, { "r" + c.cid + it.cid.ifEmpty { it.author + it.text } }) { Under(Modifier.animateItem()) { One(m, it, short) { writing = it; fresh = false } } }
            if (r.busy) item("b" + c.rt) { Under(Modifier.animateItem()) { Loading(Modifier.size(28.dp)) } }
            else if (r.state == "failed") item("f" + c.rt) { Under(Modifier.animateItem()) { Replies("YouTube did not send them. Try again", null) { m.loadComments(short, r.next.ifEmpty { c.rt }, c.rt) } } }
            else if (r.next.isNotEmpty()) item("m" + c.rt) { Under(Modifier.animateItem()) { Replies("More replies", null) { m.loadComments(short, r.next, c.rt) } } }
        }
        // a name of its own while it is alone: the list stays with the line it shows, and would open at its end
        item(if (t.items.isEmpty()) "alone" else "end") {
            when {
                t.busy || t.state.isEmpty() -> Busy()
                t.state == "off" -> Sorry("Comments are turned off.", null)
                t.state == "failed" -> Sorry("YouTube did not send the comments.") { m.loadComments(short) }
                t.items.isEmpty() -> Sorry("No comments yet.", null)
            }
        }
    }
}

@Composable
private fun Under(modifier: Modifier = Modifier, content: @Composable () -> Unit) = Box(modifier.padding(start = 46.dp)) { content() }

/** One quiet line under a comment, not a button to look at. `open`: whether what it opens is open; null when it only fetches. */
@Composable
private fun Replies(text: String, open: Boolean?, run: () -> Unit) = Row(Modifier.offset(y = (-10).dp).clip(CircleShape).clickable(role = Role.Button, onClick = run).padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    val p = LocalPalette.current; val turn by animateFloatAsState(if (open == true) 180f else 0f, spring(dampingRatio = 0.7f, stiffness = 500f), label = "turn")
    Glyph(R.drawable.ic_l_chevron_down, null, Modifier.size(14.dp).graphicsLayer { rotationZ = turn }, p.accent); Text(text, color = p.accent, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
}

@Composable
private fun One(m: Model, c: Comment, short: Boolean, reply: () -> Unit) {
    val p = LocalPalette.current
    var liked by remember(c.cid, c.liked) { mutableStateOf(c.liked) }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Face(if (m.flag("channelPics", true)) c.avatar else null, c.author.removePrefix("@"), 36.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            if (c.pinned) Row(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) { Glyph(R.drawable.ic_l_pin, null, Modifier.size(12.dp), p.muted); Small("Pinned") }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Text(c.author, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = if (c.creator) p.accent else p.fg); Small(c.`when`) }
            Text(c.text, style = MaterialTheme.typography.bodyMedium)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                // the Shorts page has no buttons we can press for the person yet
                if (!short && c.cid.isNotEmpty()) IconKey(R.drawable.ic_l_thumbs_up, if (liked) "Take the like back" else "Like", size = 36.dp, bare = true, ink = if (liked) p.accent else p.muted) { liked = !liked; m.commentAct("like", c.cid) { if (!it) liked = !liked } }
                if (c.likes.isNotBlank() && c.likes.trim() != "0") Small(if (short) "${c.likes} ${if (c.likes == "1") "like" else "likes"}" else c.likes)
                if (!short && c.cid.isNotEmpty()) IconKey(R.drawable.ic_l_reply, "Reply", size = 36.dp, bare = true, ink = p.muted, onClick = reply)
                if (c.hearted) Glyph(R.drawable.ic_l_heart, "Liked by the creator", Modifier.padding(start = 6.dp).size(14.dp), p.bad)
            }
        }
    }
}

@Composable
private fun Write(m: Model, to: Comment?, done: () -> Unit) {
    var text by remember(to) { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    Column(Modifier.padding(horizontal = 20.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        KField(text, { text = it }, if (to == null) "Your comment" else "Reply to ${to.author}", Modifier.fillMaxWidth(), single = false)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            KButton("Cancel", onClick = done)
            KButton(if (sending) "Sending…" else "Send", strong = true, enabled = text.isNotBlank() && !sending) { sending = true; m.commentAct(if (to == null) "new" else "reply", to?.cid.orEmpty(), text.trim()) { ok -> sending = false; if (ok) { m.say("Sent"); done() } } }
        }
    }
}
