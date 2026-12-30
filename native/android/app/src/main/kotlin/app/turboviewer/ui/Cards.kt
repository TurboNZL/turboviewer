// A video in a list, and the pages that are lists of them.
package app.turboviewer.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.turboviewer.Card
import app.turboviewer.Model
import app.turboviewer.Page
import app.turboviewer.R
import app.turboviewer.text
import coil3.compose.AsyncImage
import kotlinx.coroutines.flow.distinctUntilChanged
import turbonzl.kit.*

@Composable
fun Picture(url: String, modifier: Modifier = Modifier, fit: ContentScale = ContentScale.Crop) = AsyncImage(url.ifEmpty { null }, null, modifier.background(LocalPalette.current.fg.copy(alpha = 0.08f)), contentScale = fit)

/** The last picture that was really there, by name: YouTube gives the same face new addresses, and none at all for a moment, and the letter must not come back for that. */
val LocalFaces = staticCompositionLocalOf { true } // false: the person switched them off
private val faces = android.util.LruCache<String, String>(500)

/** Follows a channel, or stops. The same size both ways. Faint until YouTube has said which it is. */
@Composable
fun SubscribeKey(m: Model, channelId: String, name: String, said: Boolean?, over: Boolean = false) {
    val on = m.follows(channelId, said); val word = if (on == true) "Subscribed" else "Subscribe"; val run = { m.follow(channelId, name, on != true) }
    val look = Modifier.graphicsLayer { alpha = if (on == null && m.signedIn) 0.55f else 1f }
    if (!over) KButton(word, look.widthIn(min = 132.dp), strong = on != true, onClick = run)
    else { val source = remember { MutableInteractionSource() }; Box(look.squeeze(source, 0.93f).then(overVideo(CircleShape, source, on != true)).clickable(source, null, role = Role.Button, onClick = run).widthIn(min = 104.dp).height(34.dp).padding(horizontal = 12.dp), contentAlignment = Alignment.Center) { Text(word, color = overInk(on != true), style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, maxLines = 1) } }
}

/** A channel's picture, or its first letter. No address at all: pictures are switched off. */
@Composable
fun Face(url: String?, name: String, size: Dp, modifier: Modifier = Modifier) {
    val p = LocalPalette.current; val who = name.removePrefix("@").lowercase(); val old = if (url == null || !LocalFaces.current) null else faces[who]
    Box(modifier.size(size).clip(CircleShape).background(p.accent.copy(alpha = 0.28f)), contentAlignment = Alignment.Center) {
        Text(name.trim().take(1).uppercase(), style = MaterialTheme.typography.labelLarge, color = p.fg)
        if (old != null && old != url) AsyncImage(old, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        if (!url.isNullOrEmpty()) AsyncImage(url, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop, onSuccess = { faces.put(who, url) })
    }
}

@Composable
private fun Tag(text: String, live: Boolean, modifier: Modifier) { if (text.isNotEmpty()) Text(text, modifier.padding(6.dp).clip(RoundedCornerShape(6.dp)).background(if (live) Color(0xFFD32020) else Color.Black.copy(alpha = 0.78f)).padding(horizontal = 6.dp, vertical = 2.dp), color = Color.White, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold) }

/** How often it was watched: a play sign and the number. Words that say something else ("12 watching") stay words. */
@Composable
fun Views(views: String, ink: Color = LocalPalette.current.muted, style: TextStyle = MaterialTheme.typography.bodySmall) {
    if (views.isEmpty()) return
    val n = views.removeSuffix(" views").removeSuffix(" view")
    if (n == views && !views.first().isDigit() || "watching" in views) { Text(views, color = ink, style = style, maxLines = 1); return }
    Row(Modifier.clearAndSetSemantics { contentDescription = "$n views" }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) { Glyph(R.drawable.ic_play_full, null, Modifier.size(10.dp), ink); Text(n, color = ink, style = style, maxLines = 1) }
}
/** Channel, views and age in one line; a long name gives way. */
@Composable
fun Facts(channel: String, views: String, age: String) = Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
    val ink = LocalPalette.current.muted; val style = MaterialTheme.typography.bodySmall
    if (channel.isNotEmpty()) Text(channel, Modifier.weight(1f, false), color = ink, style = style, maxLines = 1, overflow = TextOverflow.Ellipsis)
    if (channel.isNotEmpty() && (views + age).isNotEmpty()) Small("·")
    Views(views)
    if (views.isNotEmpty() && age.isNotEmpty()) Small("·")
    if (age.isNotEmpty()) Text(age, color = ink, style = style, maxLines = 1)
}

/** What a card's menu offers. */
@Composable
fun rememberCardMenu(m: Model): (Card, Rect) -> Unit {
    val menus = LocalMenus.current
    val clip = LocalClipboardManager.current
    return remember(m, menus) { { c, at ->
        menus.open = MenuSpec(at, buildList {
            if (c.kind != "playlist") {
                add(MenuItem("Save to Watch later", icon = R.drawable.ic_l_clock) { m.watchLater(c) })
                if (!c.short) add(MenuItem("Play next", icon = R.drawable.ic_l_list_plus) { m.queue.add(c); m.say("Plays after this video") })
            }
            if (c.channelId.isNotEmpty()) add(MenuItem("Go to ${c.channel.ifEmpty { "the channel" }}", icon = R.drawable.ic_l_user_round) { m.openChannel("/channel/${c.channelId}", c.channel, c.avatar) })
            add(MenuItem("Copy link", icon = R.drawable.ic_l_copy, group = true) { clip.setText(AnnotatedString(c.link)); m.say("Link copied") })
            add(MenuItem("Share", icon = R.drawable.ic_l_share_2) { m.share(c.link) })
            if (c.kind != "playlist") add(MenuItem("Not interested", icon = R.drawable.ic_l_eye_off, group = true) { m.notInterested(c) })
            if (c.hideChannel.isNotEmpty()) add(MenuItem("Don’t recommend this channel", icon = R.drawable.ic_l_ban) { m.hideChannel(c) })
        }, c.title)
    } }
}

/** Tap opens, holding opens its menu where the finger is. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun Modifier.opens(source: MutableInteractionSource, run: () -> Unit, menu: (Rect) -> Unit): Modifier {
    val finger = remember { Finger() }
    var at by remember { mutableStateOf(Offset.Zero) }
    val feel = LocalHapticFeedback.current
    return onGloballyPositioned { at = it.positionInRoot() }.follow(finger).squeeze(source, 0.98f).combinedClickable(source, null, role = Role.Button, onLongClick = { feel.performHapticFeedback(HapticFeedbackType.LongPress); menu(Rect(at + finger.at, Size.Zero)) }, onClick = run)
}

@Composable
fun VideoCard(m: Model, c: Card, menu: (Card, Rect) -> Unit, modifier: Modifier = Modifier) {
    val p = LocalPalette.current
    val source = remember { MutableInteractionSource() }
    val key = remember { Spot() }
    Column(modifier.fillMaxWidth().opens(source, { m.open(c) }) { menu(c, it) }.card().padding(6.dp)) {
        Box(Modifier.fillMaxWidth().aspectRatio(16 / 9f).clip(RoundedCornerShape((LocalLook.current.card - 6.dp).coerceAtLeast(0.dp)))) {
            if (m.flag("thumbs", true)) Picture(c.thumb, Modifier.fillMaxSize()) else Box(Modifier.fillMaxSize().background(p.fg.copy(alpha = 0.06f)))
            Tag(if (c.kind == "live") "LIVE" else c.length, c.kind == "live", Modifier.align(Alignment.BottomEnd))
            if (c.kind == "playlist") Glyph(R.drawable.ic_l_list_video, null, Modifier.align(Alignment.Center).size(38.dp), Color.White)
        }
        Row(Modifier.padding(start = 6.dp, top = 10.dp, bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (c.channel.isNotEmpty()) Face(if (m.flag("channelPics", true)) c.avatar else null, c.channel, 36.dp, Modifier.clip(CircleShape).then(if (c.channelId.isEmpty()) Modifier else Modifier.combinedClickableOnce { m.openChannel("/channel/${c.channelId}", c.channel, c.avatar) }))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(c.title, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Facts(c.channel, c.views, c.age)
            }
            MoreKey("More about ${c.title}", key) { menu(c, key.rect) }
        }
    }
}
/** The three dots: bare at rest, a face of its own under the finger and while its menu is open. */
@Composable
fun MoreKey(name: String, spot: Spot, run: () -> Unit) {
    val p = LocalPalette.current; val l = LocalLook.current; val menus = LocalMenus.current
    val source = remember { MutableInteractionSource() }; val pressed by source.collectIsPressedAsState()
    val key = remember(spot) { "more:${System.identityHashCode(spot)}" }
    val on = pressed || menus.open?.from == spot.rect && spot.rect != Rect.Zero
    val lit by animateFloatAsState(if (on) 1f else 0f, tween(if (on) 60 else 240), label = "lit")
    val r by animateFloatAsState(if (l.expressive) (if (pressed) 10f else if (on) 24f else 16f) else if (l.glass) 24f else minOf(l.control.value, 24f), spring(dampingRatio = 0.6f, stiffness = 800f), label = "round")
    val shape = RoundedCornerShape(r.coerceAtLeast(0f).dp); val fill = if (l.expressive) p.ex.sc else p.fg.copy(alpha = 0.14f)
    Box(Modifier.spot(spot).lent(key).squeeze(source, 0.92f).size(48.dp).clip(shape).background(fill.copy(alpha = fill.alpha * lit)).border(1.5.dp, p.accent.copy(alpha = 0.7f * lit), shape).clickable(source, null, role = Role.Button, onClick = { run(); menus.fromKey(key, R.drawable.ic_l_ellipsis_vertical, p.fg) }), contentAlignment = Alignment.Center) { Glyph(R.drawable.ic_l_ellipsis_vertical, name, Modifier.size(24.dp), if (on) p.fg else p.muted) }
}

/** The menu just opened from a button becomes that button: its glass stretches into the menu, and the sign on it fades there. */
fun Menus.fromKey(key: String, icon: Int, ink: Color) { open = open?.let { MenuSpec(it.from, it.items, it.title, key = key, face = { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Glyph(icon, null, Modifier.size(22.dp), ink) } }) } }

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun Modifier.combinedClickableOnce(run: () -> Unit) = combinedClickable(onClick = run)

/** A line of a list: small picture, title, a word under it. */
@Composable
fun VideoRow(m: Model, c: Card, menu: (Card, Rect) -> Unit) = Line(if (m.flag("thumbs", true)) c.thumb else "", c.title, c.channel, if (c.kind == "live") "LIVE" else c.length, { menu(c, it) }, { Facts("", c.views, c.age) }) { m.open(c) }

@Composable
fun Line(pic: String, title: String, under: String, tag: String = "", menu: (Rect) -> Unit = {}, more: @Composable () -> Unit = {}, run: () -> Unit) {
    val source = remember { MutableInteractionSource() }
    Row(Modifier.fillMaxWidth().opens(source, run, menu).card().padding(6.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.width(132.dp).aspectRatio(16 / 9f).clip(RoundedCornerShape((LocalLook.current.card - 6.dp).coerceIn(0.dp, 18.dp)))) { Picture(pic, Modifier.fillMaxSize()); Tag(tag, tag == "LIVE", Modifier.align(Alignment.BottomEnd)) }
        Column(Modifier.weight(1f).padding(end = 6.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) { Text(title, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis); if (under.isNotEmpty()) Small(under); more() }
    }
}

@Composable
fun ShortCard(m: Model, c: Card, menu: (Card, Rect) -> Unit, modifier: Modifier = Modifier) {
    val source = remember { MutableInteractionSource() }
    Box(modifier.aspectRatio(9 / 16f).opens(source, { m.open(c) }) { menu(c, it) }.card().clip(RoundedCornerShape(LocalLook.current.card))) {
        if (m.flag("thumbs", true)) Picture(c.thumb.ifEmpty { "https://i.ytimg.com/vi/${c.id}/oardefault.jpg" }, Modifier.fillMaxSize())
        Column(Modifier.align(Alignment.BottomStart).fillMaxWidth().background(androidx.compose.ui.graphics.Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.8f)))).padding(start = 12.dp, end = 12.dp, top = 28.dp, bottom = 12.dp)) {
            Text(c.title, color = Color.White, style = MaterialTheme.typography.labelLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Views(c.views, Color.White.copy(alpha = 0.8f), MaterialTheme.typography.labelSmall)
        }
    }
}

fun LazyGridScope.whole(key: Any, content: @Composable () -> Unit) = item(key, { GridItemSpan(maxLineSpan) }) { content() }

/** Videos in a grid with their Shorts in one row that scrolls sideways, after the first few. */
fun LazyGridScope.cards(m: Model, all: List<Card>, menu: (Card, Rect) -> Unit) {
    val shorts = all.filter { it.short }; val videos = all.filter { !it.short }
    val first = videos.take(4)
    items(first, { it.id }) { VideoCard(m, it, menu, Modifier.animateItem()) }
    if (shorts.isNotEmpty()) whole("shorts") {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Shorts", Modifier.padding(start = 6.dp, top = 6.dp), style = MaterialTheme.typography.titleMedium)
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) { items(shorts, { it.id }) { ShortCard(m, it, menu, Modifier.width(158.dp)) } }
        }
    }
    items(videos.drop(4), { it.id }) { VideoCard(m, it, menu, Modifier.animateItem()) }
}

/** Asks for more when the end comes near. */
@Composable
fun Ending(state: LazyGridState, size: Int, more: () -> Unit) {
    val go by rememberUpdatedState(more)
    LaunchedEffect(state, size) { snapshotFlow { (state.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= state.layoutInfo.totalItemsCount - 5 }.distinctUntilChanged().collect { if (it && size > 0) go() } }
}
@Composable
fun Grid(state: LazyGridState, room: PaddingValues, content: LazyGridScope.() -> Unit) = LazyVerticalGrid(GridCells.Adaptive(300.dp), Modifier.fillMaxSize(), state, room, verticalArrangement = Arrangement.spacedBy(10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), content = content)
@Composable
fun Busy() = Box(Modifier.fillMaxWidth().padding(28.dp), contentAlignment = Alignment.Center) { Loading(Modifier.size(44.dp)) }
@Composable
fun Sorry(text: String, again: (() -> Unit)?) = Column(Modifier.fillMaxWidth().padding(28.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) { Text(text, textAlign = TextAlign.Center, color = LocalPalette.current.muted); if (again != null) KButton("Try again", strong = true, onClick = again) }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomePage(m: Model, room: PaddingValues) {
    val state = rememberLazyGridState()
    val menu = rememberCardMenu(m)
    val was = remember { intArrayOf(m.toTop) }
    LaunchedEffect(m.toTop) { if (was[0] != m.toTop) { was[0] = m.toTop; state.animateScrollToItem(0) } }
    Ending(state, m.home.size) { m.moreHome() }
    PullToRefreshBox(m.homeBusy && m.home.isNotEmpty() && !state.canScrollBackward, { m.refreshHome() }, Modifier.fillMaxSize()) {
        Grid(state, room) {
            if (m.data.ready && m.data.count == 0 && !m.flag("welcomed", false)) whole("welcome") { Welcome(m) }
            cards(m, m.home, menu)
            if (m.homeBusy) whole("busy") { Busy() }
            else if (m.homeLate) whole("late") { Sorry(if (m.signedIn) "YouTube sent nothing for Home yet." else "YouTube shows suggestions here once you are signed in, or have watched something.", m::refreshHome) }
        }
    }
}

@Composable
private fun Welcome(m: Model) = Section("Bring your history over") {
    Small("A backup from TurboViewer on another device, or the watch history from Google Takeout. Without one, it fills up as you watch.")
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { KButton("Choose the file", strong = true) { m.act.chooseFile() }; KButton("Not now") { m.setFlag("welcomed", true) } }
    if (m.history.doing.isNotEmpty()) Small(m.history.doing + "…")
    if (m.history.error.isNotEmpty()) Small(m.history.error, LocalPalette.current.bad)
    Unlock(m)
}

@Composable
fun ListingPage(m: Model, l: Page.Listing, room: PaddingValues) {
    val state = rememberLazyGridState()
    val menu = rememberCardMenu(m)
    val all = l.cards
    Ending(state, all?.size ?: 0) { m.more(l) }
    Grid(state, room) {
        if (l.feed == "channel") whole("head") { ChannelHead(m, l) }
        if (all != null) { cards(m, all, menu); if (all.isEmpty()) whole("none") { Sorry("Nothing here.", null) } }
        if (l.busy) whole("busy") { Busy() }
        else if (l.late) whole("late") { Sorry("YouTube did not send this list.", { m.load(l) }) }
    }
}

@Composable
private fun ChannelHead(m: Model, l: Page.Listing) {
    val id = l.channelId.ifEmpty { l.said?.text("id").orEmpty() }.ifEmpty { l.cards?.firstOrNull { it.channelId.isNotEmpty() }?.channelId.orEmpty() }
    var mine by remember(id) { mutableStateOf<app.turboviewer.Stats?>(null) }
    LaunchedEffect(id) { if (id.isNotEmpty()) mine = m.history.statsOf(l.title) }
    Row(Modifier.fillMaxWidth().card().padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        val name = l.said?.text("name").orEmpty().ifEmpty { l.title }
        Face(if (m.flag("channelPics", true)) l.pic.ifEmpty { l.said?.text("pic").orEmpty() } else null, name, 60.dp)
        Column(Modifier.weight(1f)) {
            Text(name, style = MaterialTheme.typography.titleLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            mine?.topChannels?.firstOrNull { it.channelId == id }?.let { Small("You watched ${app.turboviewer.many(it.plays, "video")}" + if (it.ms > 0) ", ${app.turboviewer.span(it.ms)}" else "") }
        }
        if (id.isNotEmpty()) SubscribeKey(m, id, name, l.said?.opt("sub") as? Boolean)
    }
}

/** The password question outside Settings, after choosing a file on an empty screen. */
@Composable
fun Unlock(m: Model) {
    if (m.history.locked == null) return
    var pass by remember { mutableStateOf("") }
    Ask({ m.history.locked = null }, "This backup has a password", R.drawable.ic_l_shield, confirm = { KButton("Open", strong = true, enabled = pass.isNotEmpty()) { m.history.unlock(pass) } }) { KField(pass, { pass = it }, "Password", hide = PasswordVisualTransformation()) }
}
