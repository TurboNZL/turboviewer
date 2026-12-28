// The pages the core describes (native/screens) are drawn by the engine's shared painter (turbonzl.kit.paint). Here only what this app has to give it: its
// pictures for the icons' names, how a photo is loaded and the look that is worn. Words, choices and rules are the core's.
package app.turboviewer.ui

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.runtime.*
import app.turboviewer.Model
import app.turboviewer.R
import turbonzl.kit.LocalWords
import turbonzl.kit.paint.*

private fun picture(name: String): Int? = when (name) {
    "check" -> R.drawable.ic_l_check
    "chartColumn" -> R.drawable.ic_l_chart_column
    "clock" -> R.drawable.ic_l_clock
    "eyeOff" -> R.drawable.ic_l_eye_off
    "filter" -> R.drawable.ic_l_filter
    "heart" -> R.drawable.ic_l_heart
    "history" -> R.drawable.ic_l_history
    "link2" -> R.drawable.ic_l_link_2
    "listVideo" -> R.drawable.ic_l_list_video
    "plus" -> R.drawable.ic_l_plus
    "rss" -> R.drawable.ic_l_rss
    "shield" -> R.drawable.ic_l_shield
    "trash2" -> R.drawable.ic_l_trash_2
    "tv" -> R.drawable.ic_l_tv
    "userRound" -> R.drawable.ic_l_user_round
    else -> null
}

/**
 * What the painter needs, once the core has said its words. Provided at the root of the app: a sheet or a question is drawn there, not inside its page.
 */
@Composable
fun painterLocals(m: Model): Array<ProvidedValue<*>> {
    val say = m.described.words ?: return emptyArray()
    val kitchen = remember(say) { Kitchen(say, icon = ::picture, wearing = { Wearing(m.style, m.palette, m.follow, m.palettes) }, photo = { url, modifier -> Picture(url, modifier) }) }
    return arrayOf(LocalKitchen provides kitchen, LocalWords provides turbonzl.kit.Words(say.back, say.cancel))
}

/** One screen of the core's: asked for again whenever something it may show has changed. */
@Composable
fun DescribedPage(m: Model, name: String, room: PaddingValues, id: String = "") {
    val s = m.described[name, id]; val tab = s?.optJSONObject("places")?.optString("at")
    LaunchedEffect(name, id, if (name != "stats") m.described.facts().toString() else "", m.data.version, m.data.ready, m.settingsAt) { if (m.data.ready || name == "settings") m.described.load(name, id) }
    if (s == null) { Grid(rememberLazyGridState(), room) { whole("busy") { Busy() } }; return }
    val state = rememberLazyGridState()
    // to the top when its tab is pressed again, not on coming back to it: that made it jump
    val was = remember { intArrayOf(m.toTop.hashCode()) }
    LaunchedEffect(m.toTop) { if (was[0] != m.toTop.hashCode()) state.scrollToItem(0); was[0] = m.toTop.hashCode() }
    val send = remember(name, id) { { a: org.json.JSONObject, v: Any?, f: Map<String, String> -> m.described.act(name, id, a, v, f) } }
    val desk = remember(name, id, tab) { Desk(send) }
    Page(s, desk, room, state, tools = true)
    Over(s, desk) { Desk(send) }
}
