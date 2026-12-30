package app.turboviewer

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import turbonzl.kit.LOOKS
import turbonzl.kit.hex
import turbonzl.kit.paint.Words

/** The screens the core describes (native/screens): asks for one, sends back what the person did, and does the deeds the core answers with. No words and no rules here. */
class Described(private val m: Model) {
    private val data = m.data
    private val turn = Mutex()
    private var keys: List<String> = emptyList()
    /** What the painter says that belongs to no single page. There before the first screen is. */
    var words by mutableStateOf<Words?>(null); private set
    private val drawn = mutableStateMapOf<String, JSONObject>()
    /** The screen `name` (about `id`) as it was last described; null until the first time. */
    operator fun get(name: String, id: String = ""): JSONObject? = drawn["$name $id"]

    /** What only the phone knows. Reads the screen's own state, so a composable that calls it is told when something changes. */
    fun facts(): JSONObject = json(
        "version" to BuildConfig.VERSION_NAME, "styles" to JSONArray(LOOKS.map { json("id" to it.id, "label" to it.label) }), "palettes" to JSONArray(m.palettes.map { json("id" to it.id, "label" to it.label, "bg" to it.bg.hex(), "accent" to it.accent.hex(), "dark" to it.dark, "pair" to it.pair) }), "night" to m.night, "entryYouTube" to m.act.entryOn("YouTubeEntry"), "entryTwitch" to m.act.entryOn("TwitchEntry"),
        "ads" to AdBlock.enabled(m.act), "pip" to Prefs.sp(m.act).getBoolean("pipAuto", true), "alerts" to m.twitch.alerts, "signedIn" to m.signedIn, "twitchIn" to m.twitch.signedIn,
        "doing" to m.history.doing, "error" to m.history.error, "checking" to m.history.checking, "asking" to m.history.asking, "locked" to (m.history.locked != null),
        "update" to m.updates.state.run { json("status" to status, "version" to version, "percent" to percent, "message" to message) },
        "link" to m.links.run { json("busy" to busy, "error" to error, "code" to code, "address" to address, "asking" to asking, "found" to found?.let { l -> JSONArray(l.map { json("name" to it.name, "address" to it.address) }) }) },
    )
    /** What a backup's settings, or an action, ask for. */
    fun run(deeds: List<JSONObject>) = deeds.forEach(::run)
    /** The core, told what the phone knows and what it keeps. */
    suspend fun ask(name: String, more: JSONObject = JSONObject()): JSONObject {
        if (keys.isEmpty()) { words = Words(data.ask("words")); keys = data.ask("screenKeys").optJSONArray("keys").words() }
        return data.ask(name, more.put("app", facts()).put("kept", JSONObject().apply { for (k in keys) data.meta(k)?.let { put(k, it) } }))
    }
    /** The tabs' screens are described before anybody opens them, so that they slide in whole. */
    suspend fun ready() { for (n in listOf("you", "stats", "settings")) if (get(n) == null) load(n) }
    suspend fun load(name: String, id: String = "") = turn.withLock { draw(name, id) }
    private suspend fun draw(name: String, id: String) { try { drawn["$name $id"] = ask("screen", json("name" to name, "id" to id)) } catch (e: CoreError) { m.say(e.message.orEmpty()) } }

    /** What the person did, one after the other: the next one starts from what this one wrote down. */
    fun act(name: String, id: String, a: JSONObject, value: Any?, fields: Map<String, String>) {
        m.scope.launch {
            turn.withLock {
                try { ask("act", json("name" to name, "act" to a.text("act"), "of" to a.opt("of"), "value" to value, "fields" to JSONObject(fields))).optJSONArray("deeds").objects().forEach(::run) } catch (e: CoreError) { m.say(e.message.orEmpty()) }
                draw(name, id)
            }
        }
    }
    private fun run(d: JSONObject) {
        val h = m.history; val l = m.links
        when (Deed.valueOf(d.text("do"))) {
            Deed.keep -> m.keep(d.text("key"), d.get("value"))
            Deed.switch -> { val on = d.optBoolean("on"); when (val n = d.text("name")) { "ads" -> m.tube.ads(on); "pip" -> { Prefs.sp(m.act).edit().putBoolean("pipAuto", on).apply(); m.act.pipChanged() }; "alerts" -> m.twitch.alerts(on); "entryYouTube" -> m.act.entry("YouTubeEntry", on); "entryTwitch" -> m.act.entry("TwitchEntry", on); else -> m.say("This app has no switch $n") } }
            Deed.say -> m.say(d.text("text"))
            Deed.change -> h.change(d.text("doing"), d.text("name"), d.getJSONObject("args"), d.text("said"))
            Deed.clear -> h.clear()
            Deed.update -> if (d.optBoolean("get")) m.updates.get() else m.updates.look()
            Deed.chooseFile -> m.act.chooseFile()
            Deed.saveBackup -> m.act.saveBackup(d.text("pass"))
            Deed.unlock -> if (d.isNull("pass")) h.locked = null else h.unlock(d.text("pass"))
            Deed.lookUp -> if (d.optBoolean("kinds")) h.learn() else h.pictures()
            Deed.stopLookUp -> if (d.optBoolean("kinds")) h.stopLearning() else h.stopPictures()
            Deed.visit -> when (val p = d.text("place")) { "twitch" -> m.openTwitch(); "twitchSite" -> m.openTwitch(""); "twitchSignIn" -> m.openTwitch("login"); "signIn" -> m.signIn(Tube.Who.SIGN_IN); "switchAccount" -> m.signIn(Tube.Who.ACCOUNT); "switchChannel" -> m.signIn(Tube.Who.CHANNEL); else -> m.say("This app has no place $p") }
            Deed.play -> m.openPath(d.text("path"))
            Deed.list -> m.openPath(d.text("path"), d.text("title"))
            Deed.channel -> m.openChannel(d.text("path"), d.text("name"), d.text("pic"))
            Deed.twitch -> m.openTwitch(d.text("login"))
            Deed.screen -> m.open(Page.Told(d.text("name"), d.text("id"), d.text("title")))
            // from the Home, video and Shorts descriptions, which only the computer's try-out draws so far
            Deed.tube -> m.say("This app cannot do that here yet")
            Deed.scan -> m.act.scanCode()
            Deed.showCode -> l.show()
            Deed.hideCode -> l.hide()
            Deed.answer -> l.answer(d.optBoolean("yes"))
            Deed.findDevices -> l.search()
            Deed.askDevice -> l.ask(d.text("address"))
            Deed.sync -> l.peers.firstOrNull { it.id == d.text("id") }?.let(l::sync)
        }
    }
}
