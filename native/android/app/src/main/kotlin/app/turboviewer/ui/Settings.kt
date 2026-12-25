// Settings: the core describes it (native/core/src/settings.rs), Painter.kt draws it.
package app.turboviewer.ui

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.runtime.*
import androidx.compose.ui.text.input.PasswordVisualTransformation
import app.turboviewer.*
import app.turboviewer.R
import turbonzl.kit.*

@Composable
fun SettingsPage(m: Model, room: PaddingValues) {
    val state = rememberLazyGridState(); val s = m.described.settings; val tab = s?.text("tab")
    LaunchedEffect(m.described.facts().toString(), m.data.version, m.data.ready, m.settingsAt) { m.described.load() }
    LaunchedEffect(m.toTop, tab) { state.scrollToItem(0) }
    DescribedPage(s, state, room, m.described::act)
}

/** The password question outside Settings, after choosing a file on an empty screen. */
@Composable
fun Unlock(m: Model) {
    if (m.history.locked == null) return
    var pass by remember { mutableStateOf("") }
    Ask({ m.history.locked = null }, "This backup has a password", R.drawable.ic_l_shield, confirm = { KButton("Open", strong = true, enabled = pass.isNotEmpty()) { m.history.unlock(pass) } }) { KField(pass, { pass = it }, "Password", hide = PasswordVisualTransformation()) }
}
