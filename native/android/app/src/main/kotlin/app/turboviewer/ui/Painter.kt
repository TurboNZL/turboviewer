// Draws what the core describes (native/screens): each kind of part once, with the kit. Words, choices and rules are the core's. `when` over the enums in
// Kinds.kt has no else on purpose: a part the core has and this cannot draw does not compile.
package app.turboviewer.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.turboviewer.*
import app.turboviewer.Icon
import app.turboviewer.R
import org.json.JSONArray
import org.json.JSONObject
import turbonzl.kit.*

/** What one screen remembers while it shows: the text of its fields, and an action waiting for its yes. */
class Desk(private val send: (JSONObject, Any?, Map<String, String>) -> Unit) {
    val fields = mutableStateMapOf<String, String>()
    var waiting by mutableStateOf<Pair<JSONObject, Any?>?>(null)
    fun use(act: JSONObject, value: Any? = null) { if (act.has("ask")) waiting = act to value else send(act, value, fields.toMap()) }
    /** After the question; what was typed in it is gone afterwards. */
    fun answer(act: JSONObject, value: Any?, ask: JSONObject) { send(act, value, fields.toMap()); ask.optJSONObject("field")?.let { fields.remove(it.text("id")) } }
}

/** One screen of the core's: asked for again whenever something it may show has changed. */
@Composable
fun DescribedPage(m: Model, name: String, room: PaddingValues, id: String = "") {
    val state = rememberLazyGridState(); val s = m.described[name, id]; val tab = s?.text("tab")
    LaunchedEffect(name, id, if (name != "stats") m.described.facts().toString() else "", m.data.version, m.data.ready, m.settingsAt) { if (m.data.ready || name == "settings") m.described.load(name, id) }
    // to the top when its tab is pressed again or it turned to another of its own tabs, not on coming back to it: that made it jump
    val was = remember { arrayOf<Any?>(m.toTop, tab) }
    LaunchedEffect(m.toTop, tab) { if (was[0] != m.toTop || (was[1] != null && was[1] != tab)) state.scrollToItem(0); was[0] = m.toTop; was[1] = tab }
    val desk = remember { Desk { a, v, f -> m.described.act(name, id, a, v, f) } }
    val more = s?.optJSONObject("more"); if (more != null) Ending(state, s.optJSONArray("sections").objects().sumOf { it.optJSONArray("parts")?.length() ?: 0 }) { desk.use(more) }
    Grid(state, room) {
        if (s == null) { whole("busy") { Busy() }; return@Grid }
        if (s.text("title").isNotEmpty()) whole("head") { Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) { Text(s.text("title"), Modifier.weight(1f).padding(start = 4.dp), style = MaterialTheme.typography.headlineMedium); for (t in s.optJSONArray("tools").objects()) picture(t.text("icon"))?.let { i -> IconKey(i, t.text("label"), on = t.optBoolean("on")) { desk.use(t.getJSONObject("act")) } } }
            s.optJSONObject("go")?.let { go -> Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) { for (t in s.optJSONArray("tabs").objects()) Chip(t.text("label"), t.text("id") == tab) { desk.use(go, t.text("id")) } } }
            Parts(s.optJSONArray("top"), desk)
        } }
        for (x in s.optJSONArray("sections").objects()) {
            val at = "$tab ${x.text("id")}"; val title = x.text("title"); val parts = x.optJSONArray("parts")
            if (x.optBoolean("bare")) {
                if (title.isNotEmpty()) whole(at) { Text(title, Modifier.padding(start = 6.dp, top = 8.dp), style = MaterialTheme.typography.titleMedium) }
                parts.objects().forEachIndexed { i, p -> val draw = @Composable { Column { Part(p, desk, true) } }; if (p.text("part") == PartKind.media.name && !round(p)) item("$at $i") { draw() } else whole("$at $i") { draw() } }
            } else { val card = @Composable { Section(title) { Parts(parts, desk) } }; if (x.optBoolean("wide")) whole(at) { card() } else item(at) { card() } }
        }
    }
    desk.waiting?.let { (a, v) -> val q = a.getJSONObject("ask"); Question(q, desk, { desk.waiting = null }) { desk.waiting = null; desk.answer(a, v, q) } }
    s?.optJSONObject("asking")?.let { o -> val q = o.getJSONObject("ask"); Question(q, desk, { desk.answer(o.getJSONObject("no"), null, q) }) { desk.answer(o.getJSONObject("yes"), null, q) } }
    s?.optJSONObject("sheet")?.let { o -> Sheet({ desk.use(o.getJSONObject("close")) }, o.text("title"), beside = { o.optJSONObject("button")?.let { Key(it, desk) } }) { Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 6.dp).padding(bottom = 18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Parts(o.optJSONArray("parts"), desk)
    } } }
}
private fun round(p: JSONObject) = p.optJSONObject("picture")?.optBoolean("round") == true
@Composable
private fun ColumnScope.Parts(all: JSONArray?, desk: Desk) = all.objects().forEachIndexed { i, p -> key(p.optJSONObject("field")?.text("id") ?: p.text("label").ifEmpty { p.text("title") }.ifEmpty { "$i" }) { Part(p, desk, false) } }

@Composable
private fun Question(q: JSONObject, desk: Desk, no: () -> Unit, yes: () -> Unit) {
    val field = q.optJSONObject("field"); val bad = q.optBoolean("bad")
    Ask(no, q.text("title").ifEmpty { null }, picture(q.text("icon")), bad, confirm = { KButton(q.text("yes"), strong = !bad, bad = bad, enabled = field == null || !desk.fields[field.text("id")].isNullOrBlank(), onClick = yes) }, dismiss = q.text("no")) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { if (q.text("text").isNotEmpty()) Text(q.text("text"), style = MaterialTheme.typography.bodyLarge); if (field != null) Typed(field, desk) }
    }
}
@Composable
private fun Typed(f: JSONObject, desk: Desk, live: JSONObject? = null) { val id = f.text("id"); KField(desk.fields[id] ?: f.text("text"), { desk.fields[id] = it; if (live != null) desk.use(live, it) }, f.text("label"), Modifier.fillMaxWidth(), hide = if (f.optBoolean("secret")) PasswordVisualTransformation() else VisualTransformation.None) }

private fun picture(name: String): Int? = if (name.isEmpty()) null else when (Icon.valueOf(name)) {
    Icon.chartColumn -> R.drawable.ic_l_chart_column
    Icon.clock -> R.drawable.ic_l_clock
    Icon.eyeOff -> R.drawable.ic_l_eye_off
    Icon.filter -> R.drawable.ic_l_filter
    Icon.heart -> R.drawable.ic_l_heart
    Icon.history -> R.drawable.ic_l_history
    Icon.link2 -> R.drawable.ic_l_link_2
    Icon.listVideo -> R.drawable.ic_l_list_video
    Icon.plus -> R.drawable.ic_l_plus
    Icon.rss -> R.drawable.ic_l_rss
    Icon.shield -> R.drawable.ic_l_shield
    Icon.trash2 -> R.drawable.ic_l_trash_2
    Icon.tv -> R.drawable.ic_l_tv
    Icon.userRound -> R.drawable.ic_l_user_round
}

@Composable
private fun Words(text: String, tone: Tone, modifier: Modifier = Modifier) = when (tone) {
    Tone.plain, Tone.strong -> Text(text, modifier, style = MaterialTheme.typography.bodyLarge)
    Tone.quiet -> Text(text, modifier, style = MaterialTheme.typography.bodySmall, color = LocalPalette.current.muted)
    Tone.title -> Text(text, modifier, style = MaterialTheme.typography.titleSmall)
    Tone.big -> Text(text, modifier, style = MaterialTheme.typography.titleLarge)
    Tone.figure -> Text(text, modifier, style = MaterialTheme.typography.headlineSmall, color = LocalPalette.current.accent)
    Tone.bad -> Text(text, modifier, style = MaterialTheme.typography.bodySmall, color = LocalPalette.current.bad)
}
@Composable
private fun Key(b: JSONObject, desk: Desk, value: Any? = null) { val t = Tone.valueOf(b.text("tone")); KButton(b.text("label"), if (b.optBoolean("wide")) Modifier.fillMaxWidth() else Modifier, strong = t == Tone.strong, bad = t == Tone.bad, enabled = b.optBoolean("enabled")) { desk.use(b.getJSONObject("act"), value) } }

@Composable
private fun ColumnScope.Part(p: JSONObject, desk: Desk, bare: Boolean) {
    val act = p.optJSONObject("act")
    fun use(v: Any?) { if (act != null) desk.use(act, v) }
    when (PartKind.valueOf(p.text("part"))) {
        PartKind.text -> { val t = Tone.valueOf(p.text("tone")); Words(p.text("text"), t, if (t == Tone.big) Modifier.align(Alignment.CenterHorizontally) else Modifier) }
        // shows the new side at once; the core's answer follows
        PartKind.switch -> { var on by remember(p.toString()) { mutableStateOf(p.optBoolean("on")) }; Toggle(p.text("label"), on) { on = it; use(it) } }
        PartKind.choices -> {
            val chips = @Composable { for (o in p.optJSONArray("options").objects()) Chip(o.text("label"), o.text("id") == p.text("on")) { use(o.text("id")) } }
            when (Spread.valueOf(p.text("set"))) {
                Spread.line -> Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) { chips() }
                Spread.chips -> FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { chips() }
                Spread.tiles -> Tiles(p.optJSONArray("options").objects(), p.text("on"), ::use)
                Spread.pill -> FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { Pill(p.optJSONArray("options").objects(), p.text("on"), ::use); p.optJSONObject("beside")?.let { Beside(it, desk) } }
            }
        }
        PartKind.swatches -> FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            for (o in p.optJSONArray("options").objects()) {
                val on = o.text("id") == p.text("on"); val c = LocalPalette.current; val inner = hex(o.text("inner"))
                if (inner != null) { Halves(o.text("label"), hex(o.text("colour")) ?: Color.Gray, inner, on) { use(o.text("id")) }; continue }
                Box(Modifier.size(36.dp).clip(CircleShape).background(hex(o.text("colour")) ?: Color.Gray).border(if (on) 3.dp else 1.dp, if (on) c.accent else c.fg.copy(alpha = 0.28f), CircleShape).clickable(onClickLabel = o.text("label")) { use(o.text("id")) })
            }
        }
        PartKind.slider -> { val lo = p.optDouble("min"); val wide = p.optDouble("max") - lo; var v by remember(p.toString()) { mutableFloatStateOf(((p.optDouble("value") - lo) / wide).toFloat()) }; Level(v, { v = it }, { use(lo + it * wide) }) }
        PartKind.stepper -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            val less = p.optJSONObject("less"); val more = p.optJSONObject("more")
            KButton("−", enabled = less != null) { less?.let { desk.use(it) } }; Words(p.text("text"), Tone.title); KButton("+", enabled = more != null) { more?.let { desk.use(it) } }
        }
        PartKind.buttons -> FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { for (b in p.optJSONArray("buttons").objects()) Key(b, desk) }
        PartKind.field -> { val f = p.getJSONObject("field"); Typed(f, desk, p.optJSONObject("live")); val now = desk.fields[f.text("id")]?.trim(); p.optJSONObject("save")?.let { b -> if (now != null && now != f.text("text")) Key(b, desk, now) } }
        PartKind.row -> Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Column(Modifier.weight(1f)) { Text(p.text("title"), style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis); Words(p.text("note"), Tone.quiet) }
            for (b in p.optJSONArray("buttons").objects()) Key(b, desk)
            p.optJSONArray("menu")?.let { More(p.text("title"), it, desk) }
        }
        PartKind.busy -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) { Loading(Modifier.size(26.dp)); Words(p.text("text"), Tone.quiet) }
        PartKind.code -> { val text = p.text("text"); val b = remember(text) { com.journeyapps.barcodescanner.BarcodeEncoder().encodeBitmap(text, com.google.zxing.BarcodeFormat.QR_CODE, 480, 480).asImageBitmap() }; Image(b, p.text("label"), Modifier.align(Alignment.CenterHorizontally).size(220.dp).clip(RoundedCornerShape(12.dp)), filterQuality = FilterQuality.None) }
        PartKind.numbers -> {
            val all = p.optJSONArray("numbers").objects()
            if (!p.optBoolean("tiles")) Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) { for (n in all) Number(n.text("big"), n.text("small")) }
            else BoxWithConstraints { val across = if (maxWidth > 700.dp) 4 else 2; Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { for (row in all.chunked(across)) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { for (n in row) Box(Modifier.weight(1f).card().padding(14.dp)) { Number(n.text("big"), n.text("small")) }; repeat(across - row.size) { Spacer(Modifier.weight(1f)) } } } }
        }
        PartKind.bars -> Bars(p)
        PartKind.heat -> Heat(p)
        PartKind.meter -> Column(verticalArrangement = Arrangement.spacedBy(5.dp)) { Row { Text(p.text("label"), Modifier.weight(1f), style = MaterialTheme.typography.labelLarge); Words(p.text("note"), Tone.quiet) }; Filled(p.optDouble("share"), 8) }
        PartKind.media -> Media(p, desk, bare)
        PartKind.links -> BoxWithConstraints {
            val across = if (maxWidth > 700.dp) 3 else 2; val shape = RoundedCornerShape(LocalLook.current.card)
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) { for (row in p.optJSONArray("links").objects().chunked(across)) Row(Modifier.height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (w in row) Column(Modifier.weight(1f).fillMaxHeight().card().clip(shape).clickable { desk.use(w.getJSONObject("act")) }.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { picture(w.text("icon"))?.let { Glyph(it, null, Modifier.size(22.dp), LocalPalette.current.accent) }; Text(w.text("title"), style = MaterialTheme.typography.titleSmall); Words(w.text("note"), Tone.quiet) }
                repeat(across - row.size) { Spacer(Modifier.weight(1f)) }
            } }
        }
        PartKind.shelf -> LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) { items(p.optJSONArray("items").objects()) { w ->
            val go = w.optJSONObject("act")
            Column(Modifier.width(190.dp).card().clip(RoundedCornerShape(LocalLook.current.card)).clickable(enabled = go != null) { if (go != null) desk.use(go) }) { Picture(w.optJSONObject("picture")?.text("url").orEmpty(), Modifier.fillMaxWidth().aspectRatio(16 / 9f)); Column(Modifier.padding(10.dp)) { Text(w.text("title"), style = MaterialTheme.typography.labelLarge, maxLines = 2, minLines = 2, overflow = TextOverflow.Ellipsis); Words(w.text("note"), Tone.quiet) } }
        } }
        PartKind.lookSample -> LookSample(p)
        PartKind.textSample -> TextSample(p)
        PartKind.own -> Unit // only a web page has parts of its own
        PartKind.blank -> picture(p.text("icon"))?.let { Blank(it, p.text("text")) }
    }
}

/** A line as wide as its share, on a faint one. */
@Composable
private fun Filled(share: Double, high: Int, faint: Boolean = true) { val p = LocalPalette.current; val shape = RoundedCornerShape((high / 2).dp); Box(Modifier.fillMaxWidth().height(high.dp).clip(shape).background(if (faint) p.fg.copy(alpha = 0.1f) else Color.Transparent)) { Box(Modifier.fillMaxWidth(share.toFloat().coerceIn(0f, 1f)).fillMaxHeight().clip(shape).background(p.accent)) } }

@Composable
private fun Media(p: JSONObject, desk: Desk, bare: Boolean) {
    val act = p.optJSONObject("act"); val pic = p.optJSONObject("picture"); val menus = LocalMenus.current; val menu = p.optJSONArray("menu")
    fun use() { if (act != null) desk.use(act) }
    if (bare && !round(p)) { Line(pic?.text("url").orEmpty(), p.text("title"), p.text("note"), "", { at -> if (menu != null) menus.open = spec(at, p.text("title"), menu, desk) }) { use() }; return }
    val shape = RoundedCornerShape(LocalLook.current.card)
    Row(Modifier.fillMaxWidth().then(if (bare) Modifier.card().clip(shape) else Modifier).clickable(enabled = act != null, onClick = { use() }).padding(if (bare) 14.dp else 0.dp).padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        if (p.text("rank").isNotEmpty()) Text(p.text("rank"), Modifier.width(24.dp), color = LocalPalette.current.muted, style = MaterialTheme.typography.labelLarge)
        if (pic != null) { if (round(p)) Face(pic.text("url"), pic.text("name"), if (bare) 60.dp else 38.dp) else Picture(pic.text("url"), Modifier.width(76.dp).aspectRatio(16 / 9f).clip(RoundedCornerShape(8.dp))) }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(p.text("title"), style = if (bare) MaterialTheme.typography.titleLarge else MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis); Words(p.text("note"), Tone.quiet)
            if (p.has("share")) Filled(p.optDouble("share"), 4, false)
        }
        if (menu != null) More(p.text("title"), menu, desk)
    }
}

/** Bars over time, and with `scales` a line over them with a scale of its own. A touch says what one holds. */
@Composable
private fun Bars(part: JSONObject) {
    class One(val label: String, val said: String, val value: Double, val line: Double?)
    val p = LocalPalette.current; val all = remember(part.toString()) { part.optJSONArray("bars").objects().map { One(it.text("label"), it.text("said"), it.optDouble("value", 0.0), if (it.has("line")) it.optDouble("line") else null) } }
    if (all.isEmpty()) return
    val scales = part.optJSONArray("scales").objects(); val top = all.maxOf { it.value }.coerceAtLeast(1.0); val high = all.maxOf { it.line ?: 0.0 }.coerceAtLeast(1.0); var at by remember(all) { mutableIntStateOf(-1) }
    // the bars step back a little for the line that crosses them
    val bar = if (scales.isEmpty()) p.accent else p.accent.copy(alpha = 0.62f)
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Words((if (at < 0) "Most: " else "") + all[if (at < 0) part.optInt("most") else at].said, Tone.quiet)
        if (scales.size == 2) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            for ((i, s) in scales.withIndex()) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (i == 0) Box(Modifier.size(10.dp, 12.dp).clip(RoundedCornerShape(topStart = 3.dp, topEnd = 3.dp)).background(bar)) else Box(Modifier.size(16.dp, 3.dp).clip(RoundedCornerShape(2.dp)).background(p.fg))
                Text("${s.text("name")}, up to ${s.text("most")}", style = MaterialTheme.typography.labelSmall, color = p.fg)
            }
        }
        Canvas(Modifier.fillMaxWidth().height(150.dp).semantics { contentDescription = all.joinToString { it.said }.take(600) }.pointerInput(all) { detectTapGestures { o -> at = (o.x / size.width * all.size).toInt().coerceIn(0, all.lastIndex) } }) {
            val each = size.width / all.size; val gap = if (each > 7.dp.toPx()) 2.dp.toPx() else if (each > 3) 1f else 0f; val r = minOf(4.dp.toPx(), (each - gap) / 2)
            drawLine(p.fg.copy(alpha = 0.18f), Offset(0f, size.height), Offset(size.width, size.height), 1.dp.toPx())
            all.forEachIndexed { i, b -> if (b.value > 0) { val tall = (size.height * b.value / top).toFloat().coerceAtLeast(2f); drawPath(Path().apply { addRoundRect(RoundRect(Rect(Offset(i * each + gap / 2, size.height - tall), Size(each - gap, tall)), topLeft = CornerRadius(r), topRight = CornerRadius(r))) }, if (at < 0) bar else if (at == i) p.accent else p.accent.copy(alpha = 0.3f)) } }
            if (scales.size == 2) {
                fun spot(i: Int) = Offset((i + 0.5f) * each, size.height - 2.dp.toPx() - ((size.height - 5.dp.toPx()) * (all[i].line ?: 0.0) / high).toFloat())
                val way = Path(); var on = false
                all.forEachIndexed { i, b ->
                    if (b.line == null) { on = false; return@forEachIndexed }
                    val o = spot(i); if (on) way.lineTo(o.x, o.y) else way.moveTo(o.x, o.y)
                    // alone between two that were not measured there is no line to draw
                    if (!on && all.getOrNull(i + 1)?.line == null) drawCircle(p.fg, 2.5.dp.toPx(), o); on = true
                }
                drawPath(way, p.bg.copy(alpha = 0.7f), style = Stroke(5.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round)) // a rim, so that it stands off the bars
                drawPath(way, p.fg, style = Stroke(2.2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
                if (at >= 0 && all[at].line != null) { drawCircle(p.bg, 5.5.dp.toPx(), spot(at)); drawCircle(p.fg, 4.dp.toPx(), spot(at)) }
            }
        }
        Row(Modifier.fillMaxWidth()) { all.chunked((all.size / 6).coerceAtLeast(1)).forEach { some -> Text(some.first().label, Modifier.weight(some.size.toFloat()), style = MaterialTheme.typography.labelSmall, color = p.muted, maxLines = 1) } }
    }
}
/** A table of strengths: the stronger the colour, the more. */
@Composable
private fun Heat(part: JSONObject) {
    val p = LocalPalette.current; val names = part.optJSONArray("rows").words(); val said = remember(part.toString()) { part.getJSONArray("said").let { a -> List(a.length()) { a.optJSONArray(it).words() } } }
    val cells = remember(said) { part.getJSONArray("cells").let { a -> List(a.length()) { r -> a.getJSONArray(r).let { l -> FloatArray(l.length()) { l.optDouble(it, 0.0).toFloat() } } } } }
    val across = cells.firstOrNull()?.size ?: return; var at by remember(said) { mutableStateOf<Pair<Int, Int>?>(null) }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        val most = part.getJSONArray("most"); val (r, c) = at ?: (most.getInt(0) to most.getInt(1)); Words((if (at == null) "Most: " else "") + said[r][c], Tone.quiet)
        Row {
            Column(Modifier.width(34.dp)) { for (n in names) Box(Modifier.height(20.dp), contentAlignment = Alignment.CenterStart) { Text(n, style = MaterialTheme.typography.labelSmall, color = p.muted) } }
            Canvas(Modifier.weight(1f).height((20 * cells.size).dp).semantics { contentDescription = said[most.getInt(0)][most.getInt(1)] }.pointerInput(said) { detectTapGestures { o -> at = (o.y / size.height * cells.size).toInt().coerceIn(cells.indices) to (o.x / size.width * across).toInt().coerceIn(0, across - 1) } }) {
                val w = size.width / across; val h = size.height / cells.size
                cells.forEachIndexed { y, l -> l.forEachIndexed { x, v -> drawRoundRect(if (v == 0f) p.fg.copy(alpha = 0.06f) else p.accent.copy(alpha = 0.18f + 0.82f * v), Offset(x * w + 1, y * h + 1), Size(w - 2, h - 2), CornerRadius(3.dp.toPx())) } }
            }
        }
        Row(Modifier.padding(start = 34.dp)) { for (n in part.optJSONArray("columns").words()) Text(n, Modifier.weight(1f), style = MaterialTheme.typography.labelSmall, color = p.muted) }
    }
}

private fun spec(at: Rect, title: String, menu: JSONArray, desk: Desk) = MenuSpec(at, menu.objects().map { i -> MenuItem(i.text("label"), i.optBoolean("bad"), i.optBoolean("on"), i.optBoolean("group"), picture(i.text("icon"))) { desk.use(i.getJSONObject("act")) } }, title)
@Composable
private fun More(title: String, menu: JSONArray, desk: Desk) {
    val menus = LocalMenus.current; val spot = remember { Spot() }; val ink = LocalPalette.current.fg
    val key = remember(spot) { "row:${System.identityHashCode(spot)}" }
    Box(Modifier.spot(spot).lent(key)) { IconKey(R.drawable.ic_l_ellipsis_vertical, "Change $title", bare = true) {
        menus.open = spec(spot.rect, title, menu, desk)
        menus.fromKey(key, R.drawable.ic_l_ellipsis_vertical, ink)
    } }
}
