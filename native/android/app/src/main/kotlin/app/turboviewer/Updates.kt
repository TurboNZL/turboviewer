package app.turboviewer

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/** Newer versions of the app, from its own releases on GitHub (AppUpdater). It looks twice a day at most; nothing is fetched or installed unless the person says so. */
class Updates(private val m: Model) {
    var state by mutableStateOf(AppUpdater.state()); private set
    private var installing = false

    fun start() {
        AppUpdater.setListener { now ->
            state = now
            if (now.status == "ready" && installing) { installing = false; AppUpdater.install(m.act) }
        }
        state = AppUpdater.state()
        val sp = Prefs.sp(m.act); val now = System.currentTimeMillis()
        if (m.flag("autoUpdate", true) && now - sp.getLong("lookedForUpdate", 0) > 12 * 3_600_000L) { sp.edit().putLong("lookedForUpdate", now).apply(); look() }
    }
    fun stop() = AppUpdater.setListener(null)
    fun look() = AppUpdater.check(m.act, false)
    /** Fetches what was found, or installs what was fetched. */
    fun get() { if (state.status == "ready") AppUpdater.install(m.act) else { installing = true; AppUpdater.check(m.act, true) } }
}
