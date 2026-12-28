// The appearance panel's own parts, as TurboKeep draws them (its SettingsPage.kt): they keep one shape whatever look is worn, so the panel never moves while
// you try looks. And what captions will look like. Which looks, colours and words there are is the core's.
package app.turboviewer.ui

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import app.turboviewer.Edge
import app.turboviewer.Lettering
import app.turboviewer.R
import app.turboviewer.Tone
import app.turboviewer.objects
import app.turboviewer.text
import app.turboviewer.words
import org.json.JSONArray
import org.json.JSONObject
import turbonzl.kit.*

/** Two and two, the chosen one with a tick. */
@Composable
fun Tiles(all: List<JSONObject>, chosen: List<String>, choose: (String) -> Unit) = Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
    val p = LocalPalette.current; val shape = RoundedCornerShape(8.dp)
    for (pair in all.chunked(2)) Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        for (o in pair) {
            val on = o.text("id") in chosen
            Row(Modifier.weight(1f).height(44.dp).clip(shape).background(p.raised.copy(alpha = 0.4f)).border(if (on) 2.dp else 1.dp, if (on) p.accent else p.line, shape).selectable(on, role = Role.RadioButton) { choose(o.text("id")) }.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(o.text("label"), Modifier.weight(1f), style = MaterialTheme.typography.labelLarge, maxLines = 1)
                if (on) Glyph(R.drawable.ic_l_check, null, Modifier.size(16.dp), p.accent)
            }
        }
        repeat(2 - pair.size) { Spacer(Modifier.weight(1f)) }
    }
}

/** A few in one pill, the chosen one filled. */
@Composable
fun Pill(all: List<JSONObject>, chosen: List<String>, choose: (String) -> Unit) {
    val p = LocalPalette.current
    Row(Modifier.height(36.dp).clip(RoundedCornerShape(18.dp)).border(1.dp, p.line, RoundedCornerShape(18.dp)).padding(2.dp)) {
        for (o in all) {
            val on = o.text("id") in chosen; val fill by animateColorAsState(if (on) p.accent else p.accent.copy(alpha = 0f), label = "pill")
            Box(Modifier.fillMaxHeight().clip(RoundedCornerShape(16.dp)).background(fill).selectable(on, role = Role.RadioButton) { choose(o.text("id")) }.padding(horizontal = 14.dp), contentAlignment = Alignment.Center) { Text(o.text("label"), color = if (on) p.accentInk else p.muted, style = MaterialTheme.typography.labelMedium) }
        }
    }
}
/** The key beside a pill; strong: it is on. */
@Composable
fun Beside(b: JSONObject, desk: Desk) {
    val p = LocalPalette.current; val on = Tone.valueOf(b.text("tone")) == Tone.strong; val shape = RoundedCornerShape(8.dp)
    Box(Modifier.height(36.dp).clip(shape).background(if (on) p.accent else p.raised.copy(alpha = 0.4f)).border(1.dp, if (on) p.accent else p.line, shape).clickable { desk.use(b.getJSONObject("act")) }.padding(horizontal = 12.dp), contentAlignment = Alignment.Center) { Text(b.text("label"), color = if (on) p.accentInk else p.fg, style = MaterialTheme.typography.labelMedium, maxLines = 1) }
}

/** A round sample, half one colour and half the other. */
@Composable
fun Halves(name: String, one: Color, two: Color, on: Boolean, choose: () -> Unit) {
    val p = LocalPalette.current
    Canvas(Modifier.size(42.dp).clip(RoundedCornerShape(21.dp)).selectable(on, role = Role.RadioButton, onClick = choose).semantics { contentDescription = name }) {
        val r = size.minDimension / 2
        if (on) { drawCircle(p.accent, r); drawCircle(p.bg, r - 2.dp.toPx()) }
        val inner = r - 4.dp.toPx()
        drawCircle(if (on) p.fg else p.line, inner + 1.5.dp.toPx()); drawCircle(one, inner)
        drawArc(two, -90f, 180f, true, Offset(center.x - inner, center.y - inner), Size(inner * 2, inner * 2))
    }
}

/** A small picture of the app in the look being worn. */
@Composable
fun LookSample(o: JSONObject) {
    val p = LocalPalette.current; val l = LocalLook.current; val tiny = MaterialTheme.typography.labelSmall
    fun r(d: Dp) = RoundedCornerShape(d * 0.6f)
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).border(1.dp, p.line, RoundedCornerShape(12.dp)).wash().padding(10.dp).clearAndSetSemantics { contentDescription = "Preview of the look" }, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.fillMaxWidth().clip(r(l.bar)).background(l.barFill(p)).padding(6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Box(Modifier.weight(1f).clip(r(minOf(l.control, 22.dp))).background(p.fg.copy(alpha = 0.08f)).padding(horizontal = 8.dp, vertical = 5.dp)) { Text(o.text("search"), style = tiny, color = p.muted) }
            Box(Modifier.clip(r(minOf(l.control, 22.dp))).background(l.strong(p)).padding(horizontal = 9.dp, vertical = 5.dp)) { Text(o.text("button"), style = tiny, color = l.strongInk(p)) }
        }
        Text(o.text("title"), style = MaterialTheme.typography.headlineSmall)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val lines = o.optJSONArray("lines") ?: JSONArray()
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(l.gap * 0.6f)) {
                for (i in 0 until lines.length()) { val (title, word) = lines.optJSONArray(i).words(); Row(Modifier.fillMaxWidth().card(r(l.card)).padding(6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    Box(Modifier.size(32.dp, 18.dp).clip(r(minOf(l.card, 8.dp))).background(Brush.linearGradient(listOf(p.accent, p.top))))
                    Text(title, Modifier.weight(1f), style = MaterialTheme.typography.labelMedium, maxLines = 1, overflow = TextOverflow.Ellipsis); Text(word, style = tiny, color = p.accent)
                } }
            }
            Column(Modifier.width(96.dp).clip(r(l.menu)).background(l.menuFill(p)).border(1.dp, l.menuLine(p) ?: p.line, r(l.menu)).padding(4.dp)) { o.optJSONArray("menu").words().forEachIndexed { i, t -> Box(Modifier.fillMaxWidth().clip(r(l.menu)).background(if (i == 0) p.accent.copy(alpha = 0.22f) else Color.Transparent).padding(horizontal = 8.dp, vertical = 5.dp)) { Text(t, style = tiny, maxLines = 1) } } }
        }
    }
}

/** Captions over a picture that has both light and dark in it, as large as on a video of this width. */
@Composable
fun TextSample(o: JSONObject) {
    val edge = Edge.valueOf(o.text("edge")); val ink = hex(o.text("colour")) ?: Color.White; val back = (hex(o.text("back")) ?: Color.Black).copy(alpha = (o.optDouble("strength", 0.0) / 100).toFloat().coerceIn(0f, 1f)); val close = with(LocalDensity.current) { 1.dp.toPx() }
    BoxWithConstraints(Modifier.fillMaxWidth().aspectRatio(16 / 7f).clip(RoundedCornerShape(12.dp)).background(Brush.linearGradient(listOf(Color(0xFF17324D), Color(0xFF4C7A8C), Color(0xFFE8C48A)))), contentAlignment = Alignment.BottomCenter) {
        val size = (maxWidth.value * 0.045f * (o.optDouble("size", 100.0) / 100).toFloat()).sp
        val style = TextStyle(color = ink, fontSize = size, lineHeight = size * 1.35f, textAlign = TextAlign.Center, fontFamily = if (Lettering.valueOf(o.text("font")) == Lettering.mono) FontFamily.Monospace else FontFamily.SansSerif,
            shadow = if (edge == Edge.shadow) Shadow(Color.Black, Offset(0f, close), close * 3) else null)
        val said = o.text("text"); val words = if (Lettering.valueOf(o.text("font")) != Lettering.smallcaps) AnnotatedString(said) else buildAnnotatedString { for (c in said) if (c.isLowerCase()) withStyle(SpanStyle(fontSize = 0.8.em)) { append(c.uppercase()) } else append(c) } // as a browser makes them
        Box(Modifier.padding(horizontal = 16.dp, vertical = 14.dp).background(back).padding(horizontal = 6.dp, vertical = 2.dp)) {
            if (edge == Edge.outline) Text(words, Modifier.clearAndSetSemantics { }, style = style.copy(color = Color.Black, drawStyle = Stroke(close * 2.4f)))
            Text(words, style = style)
        }
    }
}
