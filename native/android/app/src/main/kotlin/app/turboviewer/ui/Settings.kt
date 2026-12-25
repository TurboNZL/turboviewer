// Settings: how it looks, the video, Twitch, the history's files, other devices.
package app.turboviewer.ui

import androidx.compose.foundation.border
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.foundation.horizontalScroll
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.foundation.Image
import androidx.compose.ui.graphics.FilterQuality
import org.json.JSONObject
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

private val PLACES = listOf("Appearance", "YouTube", "Twitch", "Data", "Devices")

@Composable
fun SettingsPage(m: Model, room: PaddingValues) {
    var part by rememberSaveable { mutableIntStateOf(0) }
    val state = rememberLazyGridState()
    LaunchedEffect(m.toTop, part) { state.scrollToItem(0) }
    Grid(state, room) {
        whole("head") { Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { Text("Settings", Modifier.padding(start = 4.dp), style = MaterialTheme.typography.headlineMedium); Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) { PLACES.forEachIndexed { i, t -> Chip(t, i == part) { part = i } } } } }
        when (part) {
            0 -> { item("look") { LookCard(m) }; item("about") { AboutCard(m) } }
            1 -> { item("video") { VideoCardSettings(m) }; item("cc") { CaptionsCard(m) }; item("acc") { Accounts(m) } }
            2 -> item("tw") { Section("Twitch") { Toggle("Tell me when a channel I watch goes live", m.twitch.alerts) { m.twitch.alerts(it) }; Small("Android asks Twitch every 15 minutes, about the channels you watched most and, when you are signed in, the ones you follow."); KButton("Who is live") { m.open(Page.Twitch()) } } }
            3 -> { item("in") { ImportCard(m) }; item("files") { FilesCard(m) }; item("out") { BackupCard(m) }; item("look up") { LookUpCard(m) }; item("rec") { RecordCard(m) } }
            else -> { item("pair") { PairCard(m) }; item("peers") { PeersCard(m) } }
        }
    }
}

/** Until the kit brings its own appearance panel. */
@Composable
private fun LookCard(m: Model) = Section("Appearance") {
    Text("Style", style = MaterialTheme.typography.titleSmall)
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { for (l in LOOKS) Chip(l.label, m.style == l.id) { m.wearStyle(l.id) } }
    Text("Colours", style = MaterialTheme.typography.titleSmall)
    Toggle("Follow the phone’s light and dark", m.palette.isEmpty()) { m.wearPalette(if (it) "" else m.palettes.first().id) }
    if (m.palette.isNotEmpty()) FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (c in m.palettes) Box(Modifier.size(46.dp).clip(CircleShape).background(c.bg).border(if (m.palette == c.id) 3.dp else 1.dp, if (m.palette == c.id) LocalPalette.current.accent else LocalPalette.current.fg.copy(alpha = 0.25f), CircleShape).clickable(onClickLabel = c.label) { m.wearPalette(c.id) }, contentAlignment = Alignment.Center) { Box(Modifier.size(22.dp).clip(CircleShape).background(c.accent)) }
    }
    m.palettes.firstOrNull { it.id == m.palette }?.let { Small(it.label) }
}

@Composable
private fun AboutCard(m: Model) = Section("This app") {
    Small("TurboViewer Native ${BuildConfig.VERSION_NAME}, a try-out beside the TurboViewer you have. ${many(m.data.count, "watch", "watches")} when it opened." + if (m.data.unread > 0) " ${many(m.data.unread, "watch", "watches")} could not be read; they are kept as they are." else "")
}

@Composable
private fun VideoCardSettings(m: Model) = Section("Video") {
    Text("Quality", style = MaterialTheme.typography.titleSmall)
    val now = m.look.text("quality").ifEmpty { "auto" }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { for ((id, t) in QUALITIES) Chip(t, now == id) { m.quality(id) } }
    val sp = Prefs.sp(m.act)
    var ads by remember { mutableStateOf(AdBlock.enabled(m.act)) }; var pip by remember { mutableStateOf(sp.getBoolean("pipAuto", true)) }
    Toggle("Block ads", ads) { ads = it; m.tube.ads(it) }
    Toggle("Picture in picture when you leave the app", pip) { pip = it; sp.edit().putBoolean("pipAuto", it).apply(); m.act.pipChanged() }
    Toggle("Thumbnails", m.flag("thumbs", true)) { m.setFlag("thumbs", it) }
    Toggle("Channel pictures", m.flag("channelPics", true)) { m.setFlag("channelPics", it) }
}

private val COLOURS = listOf("#ffffff", "#ffff00", "#00ffff", "#00ff00", "#ff79c6", "#000000")
/** Each setting has a switch: off leaves it to the video, whose maker may colour captions by speaker. */
@Composable
private fun CaptionsCard(m: Model) = Section("Captions") {
    val c = m.look.optJSONObject("captions") ?: JSONObject()
    val own = c.optJSONObject("own") ?: JSONObject()
    fun set(k: String, v: Any) = m.look { put("captions", (optJSONObject("captions") ?: JSONObject()).apply { put("ownV", 2); put(k, v); put("own", (optJSONObject("own") ?: JSONObject()).put(k, true)) }) }
    fun leave(k: String, on: Boolean) = m.look { put("captions", (optJSONObject("captions") ?: JSONObject()).apply { put("ownV", 2); put("own", (optJSONObject("own") ?: JSONObject()).put(k, on)) }) }
    Small("What is off is left to the video.")
    Toggle("Size", own.optBoolean("size")) { leave("size", it) }
    if (own.optBoolean("size")) { val size = c.optInt("size", 100); Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) { KButton("−", enabled = size > 50) { set("size", size - 10) }; Text("$size%", style = MaterialTheme.typography.titleSmall); KButton("+", enabled = size < 300) { set("size", size + 10) } } }
    @Composable fun pick(k: String, name: String, otherwise: String, all: List<Pair<String, String>>) { Toggle(name, own.optBoolean(k)) { leave(k, it) }; if (own.optBoolean(k)) FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { for ((id, t) in all) Chip(t, c.text(k).ifEmpty { otherwise } == id) { set(k, id) } } }
    @Composable fun colour(k: String, name: String, otherwise: String, all: List<String>) { Toggle(name, own.optBoolean(k)) { leave(k, it) }; if (own.optBoolean(k)) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { for (x in all) { val on = c.text(k).ifEmpty { otherwise } == x; Box(Modifier.size(36.dp).clip(CircleShape).background(hex(x) ?: Color.White).border(if (on) 3.dp else 1.dp, if (on) LocalPalette.current.accent else LocalPalette.current.fg.copy(alpha = 0.3f), CircleShape).clickable { set(k, x) }) } } }
    pick("font", "Font", "default", listOf("default" to "YouTube", "smallcaps" to "Small caps", "mono" to "Mono"))
    pick("edge", "Edge", "shadow", listOf("none" to "None", "shadow" to "Shadow", "outline" to "Outline"))
    colour("color", "Text colour", "#ffffff", COLOURS)
    colour("bg", "Background colour", "#000000", listOf("#000000", "#1f1f26", "#ffffff", "#003366", "#4a0033"))
    Toggle("Background strength", own.optBoolean("bgOpacity")) { leave("bgOpacity", it) }
    if (own.optBoolean("bgOpacity")) { var v by remember(c.optInt("bgOpacity")) { mutableFloatStateOf(c.optInt("bgOpacity") / 100f) }; Level(v, { v = it }, { set("bgOpacity", (it * 100).toInt()) }) }
}

// ---- the history's files ----

@Composable
fun Unlock(m: Model) {
    if (m.history.locked == null) return
    var pass by remember { mutableStateOf("") }
    Ask({ m.history.locked = null }, "This backup has a password", R.drawable.ic_l_shield, confirm = { KButton("Open", strong = true, enabled = pass.isNotEmpty()) { m.history.unlock(pass) } }) { KField(pass, { pass = it }, "Password", hide = PasswordVisualTransformation()) }
}

@Composable
private fun ImportCard(m: Model) = Section("Bring history in") {
    val h = m.history
    Small("A TurboViewer backup, or Google Takeout’s watch history in JSON (the zip will do). Watches that are here already are not added twice.")
    KButton("Choose a file", strong = true, enabled = h.doing.isEmpty()) { m.act.chooseFile() }
    if (h.doing.isNotEmpty()) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) { Loading(Modifier.size(26.dp)); Small(h.doing + "…") }
    if (h.error.isNotEmpty()) Small(h.error, LocalPalette.current.bad)
    Unlock(m)
}

@Composable
private fun FilesCard(m: Model) = Section("Your history") {
    val h = m.history; val menus = LocalMenus.current
    LaunchedEffect(m.data.version, m.data.ready) { if (m.data.ready) h.loadGroups() }
    var remove by remember { mutableStateOf<Group?>(null) }; var name by remember { mutableStateOf<Group?>(null) }
    if (h.groups.isEmpty()) Small("Nothing yet.")
    for (g in h.groups) {
        var at by remember { mutableStateOf(Offset.Zero) }; val finger = remember { Finger() }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) { Text(g.name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis); Small(listOfNotNull(many(g.count, "watch", "watches"), g.account.ifEmpty { null }, "hidden from stats".takeIf { g.hidden }).joinToString(" · ")) }
            Box(Modifier.follow(finger).onPlace { at = it }) { IconKey(R.drawable.ic_l_ellipsis_vertical, "Change ${g.name}", bare = true) {
                menus.open = MenuSpec(at + finger.at, listOf(MenuItem(if (g.hidden) "Show in stats" else "Hide from stats", icon = R.drawable.ic_l_eye_off) { h.hide(g) }) +
                    (h.accounts + "").mapIndexed { i, a -> MenuItem(if (a.isEmpty()) "No profile" else "Profile: $a", on = g.account == a, group = i == 0) { h.assign(g, a) } } + MenuItem("New profile", icon = R.drawable.ic_l_plus) { name = g } +
                    (if (g.kind == "recorded") emptyList() else listOf(MenuItem("Remove this file’s watches", bad = true, icon = R.drawable.ic_l_trash_2, group = true) { remove = g })), g.name)
            } }
        }
    }
    remove?.let { g -> Confirm("Remove ${many(g.count, "watch", "watches")} that came from ${g.name}? The file itself is not touched, so you can add it again.", "Remove", { remove = null }) { h.removeFile(g); remove = null } }
    name?.let { g -> var text by remember { mutableStateOf("") }; Ask({ name = null }, "New profile", R.drawable.ic_l_user_round, confirm = { KButton("Add", strong = true, enabled = text.isNotBlank()) { h.assign(g, text.trim()); name = null } }) { KField(text, { text = it }, "Name") } }
}
private fun Modifier.onPlace(f: (Offset) -> Unit) = onGloballyPositioned { f(it.positionInRoot()) }

@Composable
private fun BackupCard(m: Model) = Section("Backup") {
    var pass by remember { mutableStateOf("") }
    Small("Everything in one file: every profile, every import. With a password only that password opens it, and nobody can recover it.")
    KField(pass, { pass = it }, "Password (leave empty for none)", Modifier.fillMaxWidth(), hide = PasswordVisualTransformation())
    KButton("Back up", strong = true, enabled = m.history.doing.isEmpty()) { m.act.saveBackup(pass) }
}

@Composable
private fun LookUpCard(m: Model) = Section("Ask YouTube what the files do not say") {
    val h = m.history
    Small("Google’s file does not say which videos are Shorts, and has no channel pictures. This asks YouTube, slowly, and goes on next time from where it stopped.")
    if (h.checking.isNotEmpty()) { Small(h.checking); KButton("Stop") { h.stopCheck() } } else Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { KButton("Find Shorts") { h.check(true) }; KButton("Channel pictures") { h.check(false) } }
}

@Composable
private fun RecordCard(m: Model) = Section("Recording") {
    Toggle("Keep what I watch here", !m.flag("recordOff", false)) { m.setFlag("recordOff", !it) }
    var name by remember { mutableStateOf(m.data.words("device")) }; var profile by remember { mutableStateOf(m.data.words("account")) }
    KField(name, { name = it }, "Name of this phone", Modifier.fillMaxWidth()); KField(profile, { profile = it }, "Profile for new watches", Modifier.fillMaxWidth())
    if (name.trim() != m.data.words("device") || profile.trim() != m.data.words("account")) KButton("Save", strong = true) { m.data.keep("device", name.trim()); m.data.keep("account", profile.trim()); m.tube.scripts(); m.say("Saved. It counts from the next video.") }
    var sure by remember { mutableStateOf(false) }
    KButton("Delete the history on this phone", bad = true) { sure = true }
    if (sure) Confirm("Delete everything in this app’s history? Make a backup first if you may want it back.", "Delete", { sure = false }) { sure = false; m.history.clear() }
}

// ---- other devices ----

@Composable
private fun PairCard(m: Model) = Section("Pair a device") {
    val l = m.links
    var at by remember { mutableStateOf("") }
    Small("Both on the same Wi-Fi. After pairing they keep each other up to date by themselves.")
    KButton("Scan the code on a computer", Modifier.fillMaxWidth(), strong = true, enabled = l.busy.isEmpty()) { m.act.scanCode() }
    if (l.code.isEmpty()) KButton("Show a code here", Modifier.fillMaxWidth()) { l.show() }
    else {
        val link = "turboviewer://sync?h=${l.address.substringBefore(':')}&p=${l.address.substringAfter(':')}&c=${l.code}"
        val picture = remember(link) { val b = com.journeyapps.barcodescanner.BarcodeEncoder().encodeBitmap(link, com.google.zxing.BarcodeFormat.QR_CODE, 480, 480); b.asImageBitmap() }
        Image(picture, "Pairing code", Modifier.align(Alignment.CenterHorizontally).size(220.dp).clip(RoundedCornerShape(12.dp)), filterQuality = FilterQuality.None)
        Text(l.code, Modifier.align(Alignment.CenterHorizontally), style = MaterialTheme.typography.titleLarge); Small("Address: ${l.address}. It works for ten minutes.")
        KButton("Stop") { l.hide() }
    }
    l.asking?.let { who -> Ask({ l.answer(false) }, "Pair with $who?", R.drawable.ic_l_link_2, confirm = { KButton("Pair", strong = true) { l.answer(true) } }, dismiss = "No") { Text("It gets this phone’s watch history, and this phone gets its history. Only say yes if you asked for this.") } }
    KButton("Look for devices", Modifier.fillMaxWidth(), enabled = l.busy.isEmpty()) { l.search() }
    l.found?.let { all -> if (all.isEmpty()) Small("None found. Open the pairing screen on the other device first."); for (f in all) Row(verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Text(f.name, style = MaterialTheme.typography.titleSmall); Small(f.address) }; KButton("Pair") { l.ask(f.address) } } }
    KField(at, { at = it }, "Or type its address", Modifier.fillMaxWidth()); if (at.isNotBlank()) KButton("Ask to pair", enabled = l.busy.isEmpty()) { l.ask(at.trim()) }
    if (l.busy.isNotEmpty()) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) { Loading(Modifier.size(26.dp)); Small(l.busy + "…") }
    if (l.error.isNotEmpty()) Small(l.error, LocalPalette.current.bad)
}

@Composable
private fun PeersCard(m: Model) = Section("Paired devices") {
    if (m.links.peers.isEmpty()) Small("None yet.")
    for (p in m.links.peers) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Column(Modifier.weight(1f)) { Text(p.name, style = MaterialTheme.typography.titleSmall); Small(if (!p.linked) "Pair it once more to keep it linked" else "Last synced " + java.time.format.DateTimeFormatter.ofPattern("d MMM yyyy, HH:mm").format(java.time.Instant.ofEpochMilli(p.last).atZone(java.time.ZoneId.systemDefault()))) }
        if (p.linked) KButton("Sync now", enabled = m.links.busy.isEmpty()) { m.links.sync(p) }
        IconKey(R.drawable.ic_l_x, "Forget ${p.name}", bare = true) { m.links.forget(p) }
    }
}
