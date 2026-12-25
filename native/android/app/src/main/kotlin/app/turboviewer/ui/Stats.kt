// Stats: overview, top lists, when, insights and the list of everything watched.
package app.turboviewer.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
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

private val PARTS = listOf("Overview", "Top", "When", "Insights", "History")
private val RANGES = listOf("all" to "All time", "4w" to "4 weeks", "6m" to "6 months", "1y" to "1 year", "ytd" to "This year")
private val DAYS = listOf("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")

@Composable
fun StatsPage(m: Model, room: PaddingValues) {
    val h = m.history
    var part by rememberSaveable { mutableIntStateOf(0) }
    var filters by remember { mutableStateOf(false) }
    val state = rememberLazyGridState()
    LaunchedEffect(m.data.version, m.data.ready, h.filter, part) { if (m.data.ready) { if (part == 4) h.loadWatches() else { h.loadStats(); if (part == 3) h.loadInsights() } } }
    LaunchedEffect(m.toTop, part) { state.scrollToItem(0) }
    if (part == 4) Ending(state, h.watches.size) { if (h.watches.size < h.total) m.scope.launch { h.loadWatches(true) } }
    val s = h.stats
    Grid(state, room) {
        whole("head") { Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) { Text("Stats", Modifier.weight(1f).padding(start = 4.dp), style = MaterialTheme.typography.headlineMedium); IconKey(R.drawable.ic_l_filter, "Filter", on = h.filter != Filter(range = h.filter.range)) { filters = true } }
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) { PARTS.forEachIndexed { i, t -> Chip(t, i == part) { part = i } } }
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) { for ((id, t) in RANGES) Chip(t, h.filter.range == id) { h.filter = h.filter.copy(range = id) } }
        } }
        if (h.error.isNotEmpty()) whole("error") { Small(h.error, LocalPalette.current.bad) }
        if (part == 4) { history(m) }
        else if (s == null) whole("busy") { Busy() }
        else if (s.plays == 0) whole("none") { Blank(R.drawable.ic_l_chart_column, if (m.data.count == 0) "What you watch here is counted from now on. Older history comes in under Settings > Data." else "Nothing was watched in this time with this filter.") }
        else when (part) {
            0 -> {
                whole("tiles") { Tiles(s) }
                if (s.series.size > 1) whole("time") { Section(if (s.byMs) "Time watched" else "Watches") { Bars(s.series) { if (s.byMs) span(it) else many(it.toInt(), "watch", "watches") } } }
                item("tc") { TopList(m, "Top channels", s.topChannels.take(5), s.byMs, true) }
                item("tv") { TopList(m, "Top videos", s.topVideos.take(5), s.byMs, false) }
                item("kinds") { Section("What you open") { val all = s.kinds.sumOf { it.second }.coerceAtLeast(1); for ((name, n) in s.kinds) if (n > 0) Share(name, n / all.toFloat(), "%,d".format(n)) } }
                if (s.thisDay.isNotEmpty()) item("day") { Section("On this day") { for ((year, n, title) in s.thisDay) Column { Text("$year: ${many(n, "watch", "watches")}", style = MaterialTheme.typography.titleSmall); if (title.isNotEmpty()) Small(title) } } }
            }
            1 -> {
                item("c") { TopList(m, "Channels", s.topChannels, s.byMs, true) }
                item("v") { TopList(m, "Videos", s.topVideos, s.byMs, false) }
                if (s.topCategories.isNotEmpty()) item("g") { TopList(m, "Twitch categories", s.topCategories, s.byMs, null) }
            }
            2 -> {
                if (s.week.size == 7) whole("week") { Section("Week by hour") { Heat(s.week) } }
                item("days") { Section("Days of the week") { Bars(s.weekdays.mapIndexed { i, v -> Bar(DAYS.getOrElse(i) { "" }.take(3), DAYS.getOrElse(i) { "" }, v) }) { many(it.toInt(), "watch", "watches") } } }
                item("hours") { Section("Hours of the day") { val by = (0..23).map { hr -> s.week.sumOf { it.getOrElse(hr) { 0.0 } } }; Bars(by.mapIndexed { i, v -> Bar("$i", "$i:00", v) }) { many(it.toInt(), "watch", "watches") } } }
                if (s.months.size > 1) whole("months") { Section("Months") { Bars(s.months.takeLast(36).map { (k, v) -> Bar(k.takeLast(2).trimStart('0'), k, v) }) { if (s.byMs) span(it) else many(it.toInt(), "watch", "watches") } } }
                item("sit") { Section("Sittings") { Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) { Number("%,d".format(s.sittings), "sittings"); if (s.longestSitting > 0) Number(span(s.longestSitting), "longest") } } }
            }
            3 -> { val l = h.insights; if (l == null) whole("ib") { Busy() } else if (l.isEmpty()) whole("in") { Blank(R.drawable.ic_l_chart_column, "Nothing stands out yet.") } else items(l, { it.title }) { i -> Section(i.title) { if (i.value.isNotEmpty()) Text(i.value, style = MaterialTheme.typography.headlineSmall, color = LocalPalette.current.accent); Text(i.text, style = MaterialTheme.typography.bodyMedium) } } }
        }
    }
    if (filters) FilterSheet(m) { filters = false }
}

@Composable
private fun Tiles(s: Stats) {
    val all = buildList {
        if (s.ms > 0) add(span(s.ms) to "watched"); add("%,d".format(s.plays) to if (s.plays == 1) "watch" else "watches"); add("%,d".format(s.videos) to "different videos"); add("%,d".format(s.channels) to "channels")
        add("%,d".format(s.days) to "days with a watch"); if (s.perDay > 0) add(span(s.perDay) to "a day"); add("%,d".format(s.streak) to "days in a row now"); add("%,d".format(s.longest) to "days in a row at most")
    }
    BoxWithConstraints { val n = if (maxWidth > 700.dp) 4 else 2; Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { for (row in all.chunked(n)) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { for ((big, small) in row) Box(Modifier.weight(1f).card().padding(14.dp)) { Number(big, small) }; repeat(n - row.size) { Spacer(Modifier.weight(1f)) } } } }
}

@Composable
private fun Share(name: String, part: Float, value: String) = Column(verticalArrangement = Arrangement.spacedBy(5.dp)) { Row { Text(name, Modifier.weight(1f), style = MaterialTheme.typography.labelLarge); Small("$value · ${(part * 100).toInt()}%") }; Box(Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)).background(LocalPalette.current.fg.copy(alpha = 0.1f))) { Box(Modifier.fillMaxWidth(part).fillMaxHeight().clip(RoundedCornerShape(4.dp)).background(LocalPalette.current.accent)) } }

/** `channels`: rows open the channel; false, the video; null, nothing. */
@Composable
private fun TopList(m: Model, title: String, rows: List<Top>, byMs: Boolean, channels: Boolean?) = Section(title) {
    if (rows.isEmpty()) Small("Nothing yet.")
    val most = rows.maxOfOrNull { if (byMs && it.ms > 0) it.ms else it.plays.toDouble() } ?: 1.0
    rows.forEachIndexed { i, t ->
        Row(Modifier.fillMaxWidth().clickable(enabled = channels != null) { if (channels == true) m.open(Page.Channel(t)) else if (t.videoId.isNotEmpty() && !t.videoId.startsWith("tw:")) m.openVideo("/watch?v=${t.videoId}") }.padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("${i + 1}", Modifier.width(24.dp), color = LocalPalette.current.muted, style = MaterialTheme.typography.labelLarge)
            if (channels == true) Face(if (m.flag("channelPics", true)) t.pic else "", t.label, 38.dp) else if (channels == false) Picture(if (m.flag("thumbs", true)) thumbOf(t.videoId) else "", Modifier.width(76.dp).aspectRatio(16 / 9f).clip(RoundedCornerShape(8.dp)))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(t.label, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Small(listOfNotNull(t.sub.ifEmpty { null }.takeIf { channels == false }, many(t.plays, "watch", "watches"), if (t.ms > 0) span(t.ms) else null).joinToString(" · "))
                Box(Modifier.fillMaxWidth(((if (byMs && t.ms > 0) t.ms else t.plays.toDouble()) / most).toFloat().coerceIn(0.01f, 1f)).height(4.dp).clip(RoundedCornerShape(2.dp)).background(LocalPalette.current.accent))
            }
        }
    }
}

/** Bars over time. A touch says what one holds. */
@Composable
fun Bars(all: List<Bar>, say: (Double) -> String) {
    val p = LocalPalette.current
    val most = all.maxOfOrNull { it.value }?.coerceAtLeast(1.0) ?: 1.0
    var at by remember(all) { mutableIntStateOf(-1) }
    val told = all.getOrNull(at) ?: all.maxByOrNull { it.value }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (told != null) Small((if (at < 0) "Most: " else "") + "${told.full.ifEmpty { told.label }}, ${say(told.value)}")
        Canvas(Modifier.fillMaxWidth().height(150.dp).semantics { contentDescription = all.joinToString { "${it.full.ifEmpty { it.label }}: ${say(it.value)}" }.take(600) }.pointerInput(all) { detectTapGestures { o -> at = (o.x / size.width * all.size).toInt().coerceIn(0, all.lastIndex) } }) {
            val each = size.width / all.size; val gap = if (each > 7.dp.toPx()) 2.dp.toPx() else if (each > 3) 1f else 0f; val r = minOf(4.dp.toPx(), (each - gap) / 2)
            drawLine(p.fg.copy(alpha = 0.18f), Offset(0f, size.height), Offset(size.width, size.height), 1.dp.toPx())
            all.forEachIndexed { i, b -> if (b.value > 0) { val high = (size.height * b.value / most).toFloat().coerceAtLeast(2f); drawPath(Path().apply { addRoundRect(RoundRect(Rect(Offset(i * each + gap / 2, size.height - high), Size(each - gap, high)), topLeft = CornerRadius(r), topRight = CornerRadius(r))) }, if (at < 0 || at == i) p.accent else p.accent.copy(alpha = 0.4f)) } }
        }
        val every = (all.size / 6).coerceAtLeast(1)
        Row(Modifier.fillMaxWidth()) { all.chunked(every).forEach { part -> Text(part.first().label, Modifier.weight(part.size.toFloat()), style = MaterialTheme.typography.labelSmall, color = p.muted, maxLines = 1) } }
    }
}

/** Seven days by twenty-four hours: the stronger the colour, the more was watched. */
@Composable
private fun Heat(week: List<List<Double>>) {
    val p = LocalPalette.current
    val most = week.maxOf { it.maxOrNull() ?: 0.0 }.coerceAtLeast(1.0)
    var at by remember(week) { mutableStateOf<Pair<Int, Int>?>(null) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        val told = at ?: week.indices.flatMap { d -> week[d].indices.map { d to it } }.maxBy { (d, h) -> week[d][h] }
        Small((if (at == null) "Most: " else "") + "${DAYS[told.first]} ${told.second}:00, ${many(week[told.first][told.second].toInt(), "watch", "watches")}")
        Row {
            Column(Modifier.width(34.dp)) { for (d in DAYS) Box(Modifier.height(20.dp), contentAlignment = Alignment.CenterStart) { Text(d.take(3), style = MaterialTheme.typography.labelSmall, color = p.muted) } }
            Canvas(Modifier.weight(1f).height(140.dp).pointerInput(week) { detectTapGestures { o -> at = (o.y / size.height * 7).toInt().coerceIn(0, 6) to (o.x / size.width * 24).toInt().coerceIn(0, 23) } }) {
                val w = size.width / 24; val h = size.height / 7
                for (d in 0..6) for (hr in 0..23) { val v = (week[d].getOrElse(hr) { 0.0 } / most).toFloat(); drawRoundRect(if (v == 0f) p.fg.copy(alpha = 0.06f) else p.accent.copy(alpha = 0.18f + 0.82f * v), Offset(hr * w + 1, d * h + 1), Size(w - 2, h - 2), CornerRadius(3.dp.toPx())) }
            }
        }
        Row(Modifier.padding(start = 34.dp)) { for (hr in listOf(0, 6, 12, 18)) Text("$hr:00", Modifier.weight(1f), style = MaterialTheme.typography.labelSmall, color = p.muted) }
    }
}

private fun androidx.compose.foundation.lazy.grid.LazyGridScope.history(m: Model) {
    val h = m.history
    whole("find") { var text by remember { mutableStateOf(h.filter.text) }; Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { KField(text, { text = it; h.filter = h.filter.copy(text = it) }, "Find a title or channel", Modifier.fillMaxWidth()); Small(many(h.total, "watch", "watches")) } }
    val days = h.watches.groupBy { it.day }
    for ((day, l) in days) {
        whole("d$day") { Text(dayName(day), Modifier.padding(start = 6.dp, top = 8.dp), style = MaterialTheme.typography.titleMedium) }
        items(l, { it.id }) { w ->
            val menus = LocalMenus.current
            Line(if (m.flag("thumbs", true)) thumbOf(w.videoId) else "", w.title, listOfNotNull(w.channel.ifEmpty { null }, TIME.format(java.time.Instant.ofEpochMilli(w.ts).atZone(java.time.ZoneId.systemDefault())), if (w.ms > 0) span(w.ms) else null).joinToString(" · "), "", { at ->
                menus.open = MenuSpec(at, listOfNotNull(if (w.channelId.isNotEmpty() && !w.twitch) MenuItem("Go to ${w.channel}", icon = R.drawable.ic_l_user_round) { m.openChannel("/channel/${w.channelId}", w.channel, w.avatar) } else null, MenuItem("Remove from the history", bad = true, icon = R.drawable.ic_l_trash_2, group = true) { h.remove(w) }), w.title)
            }) { if (w.twitch) m.open(Page.Twitch(w.channelId.removePrefix("tw:"))) else m.openPath(w.path) }
        }
    }
    if (h.watches.size < h.total) whole("more") { Busy() } else if (h.total == 0) whole("none") { Blank(R.drawable.ic_l_history, "Nothing here.") }
}
private val TIME = java.time.format.DateTimeFormatter.ofPattern("HH:mm")
private val DATE = java.time.format.DateTimeFormatter.ofPattern("EEEE d MMM yyyy")
private fun dayName(d: String): String { val t = runCatching { java.time.LocalDate.parse(d.replace('/', '-')) }.getOrNull() ?: return d; val now = java.time.LocalDate.now(); return if (t == now) "Today" else if (t == now.minusDays(1)) "Yesterday" else DATE.format(t) }

@Composable
private fun FilterSheet(m: Model, done: () -> Unit) = Sheet(done, whole = true) {
    val h = m.history; val f = h.filter
    LaunchedEffect(Unit) { h.loadGroups() }
    @Composable fun pick(title: String, now: String, all: List<Pair<String, String>>, set: (String) -> Unit) { Text(title, style = MaterialTheme.typography.titleSmall); FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { for ((id, t) in all) Chip(t, now == id) { set(id) } } }
    Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 32.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) { Text("Filter", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge); KButton("Reset") { h.filter = Filter() } }
        pick("Kind", f.kind, listOf("all" to "Everything", "video" to "Videos", "short" to "Shorts", "live" to "Live")) { h.filter = f.copy(kind = it) }
        pick("Site", f.platform, listOf("youtube" to "YouTube", "twitch" to "Twitch", "all" to "Both")) { h.filter = f.copy(platform = it) }
        pick("Shortest watch", "${f.minMs}", listOf("0" to "Any length", "30000" to "30 s", "60000" to "1 min", "300000" to "5 min")) { h.filter = f.copy(minMs = it.toInt()) }
        pick("Time of day", f.dayPart, listOf("all" to "Any", "morning" to "Morning", "afternoon" to "Afternoon", "evening" to "Evening", "night" to "Night")) { h.filter = f.copy(dayPart = it) }
        pick("Days", f.days, listOf("all" to "All", "weekdays" to "Weekdays", "weekends" to "Weekend")) { h.filter = f.copy(days = it) }
        if (h.accounts.isNotEmpty()) pick("Profile", f.account, listOf("all" to "All") + h.accounts.map { it to it }) { h.filter = f.copy(account = it) }
    }
}

/** One channel in your own history. */
@Composable
fun ChannelStats(m: Model, top: Top, room: PaddingValues) {
    var s by remember { mutableStateOf<Stats?>(null) }
    LaunchedEffect(m.data.version, m.history.filter) { s = m.history.statsOf(top.label) }
    Grid(rememberLazyGridState(), room) {
        whole("head") { Row(Modifier.fillMaxWidth().card().padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) { Face(top.pic, top.label, 60.dp); Column(Modifier.weight(1f)) { Text(top.label, style = MaterialTheme.typography.titleLarge); Small(many(top.plays, "watch", "watches") + if (top.ms > 0) ", ${span(top.ms)}" else "") }; if (top.channelId.isNotEmpty() && !top.channelId.startsWith("tw:")) KButton("Open", strong = true) { m.openChannel("/channel/${top.channelId}", top.label, top.pic) } } }
        val now = s
        if (now == null) whole("busy") { Busy() } else {
            if (now.series.size > 1) whole("time") { Section(if (now.byMs) "Time watched" else "Watches") { Bars(now.series) { if (now.byMs) span(it) else many(it.toInt(), "watch", "watches") } } }
            whole("videos") { TopList(m, "Videos", now.topVideos, now.byMs, false) }
        }
    }
}
