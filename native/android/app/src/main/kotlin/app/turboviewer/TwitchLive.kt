package app.turboviewer

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

class Live(val login: String, val name: String, val title: String, val game: String, val viewers: Int, val live: Boolean, val pic: String, val preview: String)

/** Which Twitch channels are live: the ones followed, the ones in the history, and Twitch's own list (core/twitch-live.ts). */
class TwitchLive(private val m: Model) {
    var follows by mutableStateOf<List<Live>?>(null); private set
    var mine by mutableStateOf<List<Live>>(emptyList()); private set
    var top by mutableStateOf<List<Live>>(emptyList()); private set
    var state by mutableStateOf(""); private set
    var signedIn by mutableStateOf(false)
    var alerts by mutableStateOf(false); private set
    private var logins = emptyList<String>()

    fun start() { alerts = Prefs.sp(m.act).getBoolean("twAlerts", false); signedIn = runCatching { TwitchAlerts.twitchToken() != null }.getOrDefault(false) }
    fun load() {
        m.scope.launch {
            state = "Asking Twitch"
            logins = runCatching { Stats(m.data.ask("stats", json("filter" to Filter(platform = "twitch", minMs = 0).json(), "top" to 60))).topChannels }.getOrDefault(emptyList()).map { it.channelId.removePrefix("tw:").lowercase() }.filter(LOGIN::matches).distinct()
            val token = runCatching { TwitchAlerts.twitchToken() }.getOrNull(); signedIn = token != null
            val fields = "login displayName profileImageURL(width: 70) stream { id title viewersCount previewImageURL(width: 320, height: 180) game { name } }"
            val users = if (logins.isEmpty()) "" else "users(logins: ${JSONArray(logins)}) { $fields } "
            val q = json("query" to "query { ${users}streams(first: 20) { edges { node { title viewersCount previewImageURL(width: 320, height: 180) game { name } broadcaster { login displayName profileImageURL(width: 70) } } } } }").toString()
            val d = withContext(Dispatchers.IO) { runCatching { JSONObject(TwitchAlerts.gql(q, null)).optJSONObject("data") }.getOrNull() }
            follows = if (token == null) null else withContext(Dispatchers.IO) { runCatching { JSONObject(TwitchAlerts.gql(TwitchAlerts.FOLLOWS, token)).getJSONObject("data").getJSONObject("currentUser").getJSONObject("follows").getJSONArray("edges").objects().mapNotNull { e -> e.optJSONObject("node")?.let { row(it, it.optJSONObject("stream")) } } }.getOrNull() }?.sortedWith(ORDER)
            mine = d?.optJSONArray("users").objects().mapNotNull { row(it, it.optJSONObject("stream")) }.sortedWith(ORDER)
            val have = (mine + follows.orEmpty()).map { it.login }.toSet()
            top = d?.optJSONObject("streams")?.optJSONArray("edges").objects().mapNotNull { e -> e.optJSONObject("node")?.let { n -> n.optJSONObject("broadcaster")?.let { row(it, n) } } }.filter { it.login !in have }
            state = if (d == null) "Twitch did not answer." else ""
            if (alerts) keep(true)
        }
    }
    private fun row(u: JSONObject, s: JSONObject?): Live? = u.text("login").lowercase().takeIf(LOGIN::matches)?.let { Live(it, u.text("displayName").ifEmpty { it }, s?.text("title").orEmpty(), s?.optJSONObject("game")?.text("name").orEmpty(), s?.optInt("viewersCount") ?: 0, s != null, pic(u.text("profileImageURL")), pic(s?.text("previewImageURL").orEmpty())) }
    private fun pic(u: String) = u.takeIf { it.startsWith("https://static-cdn.jtvnw.net/") }.orEmpty()

    /** An alert when one of them goes live: Android asks Twitch every 15 minutes (TwitchAlerts). */
    fun alerts(on: Boolean) { if (on) { TwitchAlerts.ensureChannel(m.act); m.act.askNotifications() }; alerts = on; keep(on) }
    private fun keep(on: Boolean) { Prefs.sp(m.act).edit().putBoolean("twAlerts", on).putString("twAlertLogins", logins.joinToString(",")).apply { if (!on) remove("twAlertLive") }.apply(); TwitchAlerts.schedule(m.act, on) }
    private companion object { val LOGIN = Regex("[a-z0-9_]{2,25}"); val ORDER = compareByDescending<Live> { it.live }.thenByDescending { it.viewers } }
}
