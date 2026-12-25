// Draws what the core describes (native/screens): each kind of part once, with the kit. Words, choices and rules are the core's. `when` over the enums in
// Kinds.kt has no else on purpose: a part the core has and this cannot draw does not compile.
package app.turboviewer.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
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

@Composable
fun DescribedPage(s: JSONObject?, state: LazyGridState, room: PaddingValues, send: (JSONObject, Any?, Map<String, String>) -> Unit) {
    val latest by rememberUpdatedState(send); val desk = remember { Desk { a, v, f -> latest(a, v, f) } }
    Grid(state, room) {
        if (s == null) { whole("busy") { Busy() }; return@Grid }
        whole("head") { Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(s.text("title"), Modifier.padding(start = 4.dp), style = MaterialTheme.typography.headlineMedium)
            val go = s.optJSONObject("go")
            if (go != null) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) { for (t in s.optJSONArray("tabs").objects()) Chip(t.text("label"), t.text("id") == s.text("tab")) { desk.use(go, t.text("id")) } }
        } }
        for (x in s.optJSONArray("sections").objects()) item(x.text("id")) { Section(x.text("title")) { x.optJSONArray("parts").objects().forEachIndexed { i, p -> key(p.optJSONObject("field")?.text("id") ?: p.text("label").ifEmpty { p.text("title") }.ifEmpty { "$i" }) { Part(p, desk) } } } }
    }
    desk.waiting?.let { (a, v) -> val q = a.getJSONObject("ask"); Question(q, desk, { desk.waiting = null }) { desk.waiting = null; desk.answer(a, v, q) } }
    s?.optJSONObject("asking")?.let { o -> val q = o.getJSONObject("ask"); Question(q, desk, { desk.answer(o.getJSONObject("no"), null, q) }) { desk.answer(o.getJSONObject("yes"), null, q) } }
}

@Composable
private fun Question(q: JSONObject, desk: Desk, no: () -> Unit, yes: () -> Unit) {
    val field = q.optJSONObject("field"); val bad = q.optBoolean("bad")
    Ask(no, q.text("title").ifEmpty { null }, picture(q.text("icon")), bad, confirm = { KButton(q.text("yes"), strong = !bad, bad = bad, enabled = field == null || !desk.fields[field.text("id")].isNullOrBlank(), onClick = yes) }, dismiss = q.text("no")) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { if (q.text("text").isNotEmpty()) Text(q.text("text"), style = MaterialTheme.typography.bodyLarge); if (field != null) Typed(field, desk) }
    }
}
@Composable
private fun Typed(f: JSONObject, desk: Desk) { val id = f.text("id"); KField(desk.fields[id] ?: f.text("text"), { desk.fields[id] = it }, f.text("label"), Modifier.fillMaxWidth(), hide = if (f.optBoolean("secret")) PasswordVisualTransformation() else VisualTransformation.None) }

private fun picture(name: String): Int? = if (name.isEmpty()) null else when (Icon.valueOf(name)) {
    Icon.eyeOff -> R.drawable.ic_l_eye_off
    Icon.link2 -> R.drawable.ic_l_link_2
    Icon.plus -> R.drawable.ic_l_plus
    Icon.shield -> R.drawable.ic_l_shield
    Icon.trash2 -> R.drawable.ic_l_trash_2
    Icon.userRound -> R.drawable.ic_l_user_round
}

@Composable
private fun Words(text: String, tone: Tone, modifier: Modifier = Modifier) = when (tone) {
    Tone.plain, Tone.strong -> Text(text, modifier, style = MaterialTheme.typography.bodyLarge)
    Tone.quiet -> Text(text, modifier, style = MaterialTheme.typography.bodySmall, color = LocalPalette.current.muted)
    Tone.title -> Text(text, modifier, style = MaterialTheme.typography.titleSmall)
    Tone.big -> Text(text, modifier, style = MaterialTheme.typography.titleLarge)
    Tone.bad -> Text(text, modifier, style = MaterialTheme.typography.bodySmall, color = LocalPalette.current.bad)
}
@Composable
private fun Key(b: JSONObject, desk: Desk, value: Any? = null) { val t = Tone.valueOf(b.text("tone")); KButton(b.text("label"), if (b.optBoolean("wide")) Modifier.fillMaxWidth() else Modifier, strong = t == Tone.strong, bad = t == Tone.bad, enabled = b.optBoolean("enabled")) { desk.use(b.getJSONObject("act"), value) } }

@Composable
private fun ColumnScope.Part(p: JSONObject, desk: Desk) {
    val act = p.optJSONObject("act")
    fun use(v: Any?) { if (act != null) desk.use(act, v) }
    when (PartKind.valueOf(p.text("part"))) {
        PartKind.text -> { val t = Tone.valueOf(p.text("tone")); Words(p.text("text"), t, if (t == Tone.big) Modifier.align(Alignment.CenterHorizontally) else Modifier) }
        // shows the new side at once; the core's answer follows
        PartKind.switch -> { var on by remember(p.toString()) { mutableStateOf(p.optBoolean("on")) }; Toggle(p.text("label"), on) { on = it; use(it) } }
        PartKind.choices -> FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) { for (o in p.optJSONArray("options").objects()) Chip(o.text("label"), o.text("id") == p.text("on")) { use(o.text("id")) } }
        PartKind.swatches -> FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (o in p.optJSONArray("options").objects()) {
                val on = o.text("id") == p.text("on"); val c = LocalPalette.current; val inner = hex(o.text("inner"))
                Box(Modifier.size(if (inner != null) 46.dp else 36.dp).clip(CircleShape).background(hex(o.text("colour")) ?: Color.Gray).border(if (on) 3.dp else 1.dp, if (on) c.accent else c.fg.copy(alpha = 0.28f), CircleShape).clickable(onClickLabel = o.text("label")) { use(o.text("id")) }, contentAlignment = Alignment.Center) { if (inner != null) Box(Modifier.size(22.dp).clip(CircleShape).background(inner)) }
            }
        }
        PartKind.slider -> { val lo = p.optDouble("min"); val wide = p.optDouble("max") - lo; var v by remember(p.toString()) { mutableFloatStateOf(((p.optDouble("value") - lo) / wide).toFloat()) }; Level(v, { v = it }, { use(lo + it * wide) }) }
        PartKind.stepper -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            val less = p.optJSONObject("less"); val more = p.optJSONObject("more")
            KButton("−", enabled = less != null) { less?.let { desk.use(it) } }; Words(p.text("text"), Tone.title); KButton("+", enabled = more != null) { more?.let { desk.use(it) } }
        }
        PartKind.buttons -> FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { for (b in p.optJSONArray("buttons").objects()) Key(b, desk) }
        PartKind.field -> { val f = p.getJSONObject("field"); Typed(f, desk); val now = desk.fields[f.text("id")]?.trim(); p.optJSONObject("save")?.let { b -> if (now != null && now != f.text("text")) Key(b, desk, now) } }
        PartKind.row -> Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Column(Modifier.weight(1f)) { Text(p.text("title"), style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis); Words(p.text("note"), Tone.quiet) }
            for (b in p.optJSONArray("buttons").objects()) Key(b, desk)
            p.optJSONArray("menu")?.let { More(p.text("title"), it, desk) }
        }
        PartKind.busy -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) { Loading(Modifier.size(26.dp)); Words(p.text("text"), Tone.quiet) }
        PartKind.code -> { val text = p.text("text"); val b = remember(text) { com.journeyapps.barcodescanner.BarcodeEncoder().encodeBitmap(text, com.google.zxing.BarcodeFormat.QR_CODE, 480, 480).asImageBitmap() }; Image(b, p.text("label"), Modifier.align(Alignment.CenterHorizontally).size(220.dp).clip(RoundedCornerShape(12.dp)), filterQuality = FilterQuality.None) }
    }
}

@Composable
private fun More(title: String, menu: JSONArray, desk: Desk) {
    val menus = LocalMenus.current; var at by remember { mutableStateOf(Offset.Zero) }; val finger = remember { Finger() }
    Box(Modifier.follow(finger).onGloballyPositioned { at = it.positionInRoot() }) { IconKey(R.drawable.ic_l_ellipsis_vertical, "Change $title", bare = true) {
        menus.open = MenuSpec(at + finger.at, menu.objects().map { i -> MenuItem(i.text("label"), i.optBoolean("bad"), i.optBoolean("on"), i.optBoolean("group"), picture(i.text("icon"))) { desk.use(i.getJSONObject("act")) } }, title)
    } }
}
