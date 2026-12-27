package app.turboviewer

import android.net.Uri
import android.provider.OpenableColumns
import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.zip.ZipInputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject

/** The few figures the You page and a channel's head still take from the core as numbers; the Stats screen itself is described by the core. */
class Stats(o: JSONObject) {
    private val s = o.getJSONObject("stats")
    val plays = s.optInt("plays"); val ms = s.optDouble("ms", 0.0); val channels = s.optInt("distinctChannels"); val topChannels = Top.all(s.optJSONArray("topChannels"))
}
/** What was watched: the numbers, the list, the files it came from. */
class History(private val m: Model) {
    private val data = m.data
    /** What an import, restore or check is doing, in words; "" when nothing is. */
    var doing by mutableStateOf(""); private set
    var error by mutableStateOf("")

    private suspend fun <T> tried(f: suspend () -> T): T? = try { f() } catch (e: CoreError) { error = e.message.orEmpty(); null }

    /** The watches of one channel, video or category, for its own screen. */
    suspend fun statsOf(text: String): Stats? = tried { Stats(data.ask("stats", json("filter" to Filter(platform = "all", minMs = 0, text = text).json(), "top" to 30))) }
    /** Something the core does to the history, with words for meanwhile and after. */
    fun change(what: String, name: String, args: JSONObject, said: String) { m.scope.launch { doing = what; error = ""; tried { data.ask(name, args); data.changed(); if (said.isNotEmpty()) m.say(said) }; doing = "" } }
    fun clear() { m.scope.launch { doing = "Deleting"; data.clear(); doing = ""; m.say("The history on this phone is deleted") } }

    // ---- files ----
    /** A sealed backup waiting for its password. */
    var locked by mutableStateOf<String?>(null)

    fun import(uri: Uri) {
        m.scope.launch {
            doing = "Reading the file"; error = ""
            try {
                val (name, size) = m.act.contentResolver.query(uri, null, null, null, null)?.use { c -> if (!c.moveToFirst()) null else c.getString(c.getColumnIndexOrThrow(OpenableColumns.DISPLAY_NAME)) to c.getLong(c.getColumnIndexOrThrow(OpenableColumns.SIZE)) } ?: ("file" to 0L)
                val text = withContext(Dispatchers.IO) { m.act.contentResolver.openInputStream(uri)?.use(::read) } ?: throw CoreError("The file could not be opened.")
                doing = "Adding what is in it"
                if (text.trimStart().startsWith("[")) {
                    val r = data.ask("takeout", json("name" to name, "size" to size, "text" to text, "account" to ""))
                    m.say("Added ${many(r.optInt("added"), "watch", "watches")} of ${"%,d".format(r.optInt("found"))} in the file")
                } else restore(text, "")
                data.changed(); learn()
            } catch (e: CoreError) { error = e.message.orEmpty() } catch (e: java.io.IOException) { error = "The file could not be read." } catch (e: OutOfMemoryError) { error = "The file is too big for this phone." }
            doing = ""
        }
    }
    /** The text of a file; of a zip from Takeout, the watch history in it. */
    private fun read(s: InputStream): String {
        val b = s.buffered(); b.mark(4); val zip = b.read() == 'P'.code && b.read() == 'K'.code; b.reset()
        if (!zip) return b.reader().readText()
        val z = ZipInputStream(b)
        while (true) { val e = z.nextEntry ?: break; if (!e.isDirectory && e.name.endsWith(".json") && ("watch" in e.name || "history" in e.name.lowercase())) return z.reader().readText() }
        throw CoreError("No watch history in JSON was found in this zip. In Takeout choose JSON for the History format.")
    }
    private suspend fun restore(text: String, pass: String) {
        val r = m.described.ask("restore", json("text" to text, "pass" to pass))
        if (r.optBoolean("needsPass")) { locked = text; return }
        val set = r.optJSONArray("deeds").objects(); m.described.run(set)
        locked = null; m.say("Added ${many(r.optInt("added"), "watch", "watches")}${if (set.isEmpty()) "" else " and the settings"} from the backup")
    }
    fun unlock(pass: String) { val t = locked ?: return; m.scope.launch { doing = "Opening the backup"; error = ""; tried { restore(t, pass); data.changed(); learn() }; doing = "" } }
    fun backup(to: Uri, pass: String) {
        m.scope.launch {
            doing = "Writing the backup"; error = ""
            tried { val o = m.described.ask("backup", json("pass" to pass)); withContext(Dispatchers.IO) { m.act.contentResolver.openOutputStream(to, "wt")?.use { it.write(o.toString().toByteArray()) } ?: throw CoreError("The file could not be written.") }; m.say("The backup is saved") }
            doing = ""
        }
    }

    // ---- what YouTube knows and the file does not ----
    /** Whether YouTube is being asked what the imported watches were: "on", "wait" (it wants a pause), "offline", or "". */
    var asking by mutableStateOf(""); private set
    private var ask: Job? = null
    private val back = Channel<Unit>(Channel.CONFLATED)
    /** Asks what the core wants to know next, a few videos at a time, until nothing is left or the person stops it; every answer is written down at once, so it goes on where it was. */
    fun learn() {
        if (ask?.isActive == true) return
        ask = m.scope.launch {
            try {
                var n = 0
                while (!data.flag("askOff", false)) {
                    val until = (data.meta("askWait") as? Number)?.toLong() ?: 0L; val now = System.currentTimeMillis()
                    if (until > now) { asking = "wait"; delay(minOf(until - now, PAUSE)); continue }
                    val next = data.ask("toAsk", json("limit" to 8)); val ids = next.optJSONArray("ids").words(); if (ids.isEmpty()) break
                    asking = "on"
                    val got = try { coroutineScope { ids.map { id -> async(Dispatchers.IO) { id to player(id, next.getJSONObject("how")) } }.awaitAll() } } catch (e: CoreError) { Log.i("TurboViewer", "sorting: ${e.message}"); emptyList() } catch (e: java.io.IOException) {
                        Log.i("TurboViewer", "sorting: no connection (${e.javaClass.simpleName}), ${if (hidden) "until the app is back" else "again in $again ms"}"); asking = "offline"
                        if (hidden) back.receive() else { withTimeoutOrNull(again) { back.receive() }; again = minOf(again * 2, 60_000L) }; continue
                    }
                    again = SOON
                    // no answer about any of them, or a plain "slow down": leave YouTube alone for an hour
                    if (got.isEmpty() || data.ask("said", json("answers" to JSONObject().apply { got.forEach { (id, a) -> put(id, a) } })).optBoolean("stop")) { Log.i("TurboViewer", "sorting: YouTube wants a pause"); data.keep("askWait", System.currentTimeMillis() + PAUSE); continue }
                    if (++n % 4 == 0) data.changed()
                    delay(1200)
                }
                if (n > 0) { tried { data.ask("heal") }; data.changed() }
            } catch (e: CoreError) { error = e.message.orEmpty() } finally { asking = "" }
        }
    }
    /** How long until YouTube is tried again when it cannot be reached: soon at first, then less and less often. */
    private var again = SOON
    /** The app is on screen again. Android cuts a hidden app off from the network and gives it back a moment after this: tried at once, and soon again. */
    fun resumed() { hidden = false; again = SOON; back.trySend(Unit) }
    fun left() { hidden = true }
    private var hidden = false
    fun stopLearning() { ask?.cancel(); data.changed() }
    private fun player(id: String, how: JSONObject): JSONObject {
        val c = URL(how.text("url")).openConnection() as HttpURLConnection
        c.connectTimeout = 8000; c.readTimeout = 10_000; c.requestMethod = "POST"; c.doOutput = true; c.setRequestProperty("Content-Type", "application/json"); c.setRequestProperty("X-Goog-FieldMask", how.text("mask"))
        c.outputStream.use { it.write(JSONObject(how.getJSONObject("body").toString()).put("videoId", id).toString().toByteArray()) }
        // only a plain no is YouTube's own: -1 and a half answer are a connection that was cut
        val code = c.responseCode; if (code != 200) { c.errorStream?.use { it.readBytes() }; if (code in 400..499) throw CoreError("YouTube answered $code"); throw java.io.IOException("YouTube answered $code") }
        return try { JSONObject(c.inputStream.use { it.readBytes() }.decodeToString()) } catch (e: org.json.JSONException) { throw java.io.IOException("not a whole answer") }
    }

    var checking by mutableStateOf(""); private set
    private var check: Job? = null
    fun stopPictures() { check?.cancel(); checking = "" }
    /** Asks YouTube for the channels' pictures: slowly, stoppable, never the same twice. */
    fun pictures() {
        if (check?.isActive == true) return
        check = m.scope.launch {
            val known = data.meta("avatarChecks") as? JSONObject ?: JSONObject(); var found = 0; var n = 0
            try {
                val all = data.ask("toCheck", json("pics" to known)).optJSONArray("channels").words(); if (all.isEmpty()) { m.say("Every channel has its picture"); return@launch }
                for (part in all.chunked(8)) {
                    checking = "Pictures: %,d of %,d channels".format(n, all.size)
                    for ((id, a) in coroutineScope { part.map { id -> async(Dispatchers.IO) { id to picture(id) } }.awaitAll() }) { known.put(id, a); if (a.isNotEmpty()) found++ }
                    n += part.size; data.keep("avatarChecks", known); delay(1500)
                }
                m.say("Found ${many(found, "picture")}")
            } catch (e: CoreError) { m.say(e.message.orEmpty()) } catch (e: java.io.IOException) { m.say("YouTube could not be reached; it goes on from here next time.") } finally {
                checking = ""; tried { data.ask("heal", json("shorts" to (data.meta("shortChecks") ?: JSONObject()), "pics" to known)); data.changed() }
            }
        }
    }
    private fun ask(url: String, follow: Boolean, method: String): HttpURLConnection = (URL(url).openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = follow; requestMethod = method; connectTimeout = 8000; readTimeout = 10_000; setRequestProperty("Accept-Language", "en")
        setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36")
        if (responseCode == 429 || responseCode >= 500) throw CoreError("YouTube answered $responseCode. Try again later; it goes on from here.")
    }
    private fun picture(id: String): String = ask("${Tube.BASE}/channel/$id", true, "GET").run {
        try {
            if ("consent" in url.host) throw CoreError("YouTube asked for consent first."); if (responseCode != 200) return ""
            val r = inputStream.reader(); val buf = CharArray(16_384); var tail = ""; var n = 0 // the picture is about 900 KB into the page
            while (n < 3_000_000) { val got = r.read(buf); if (got < 0) break; n += got; tail += String(buf, 0, got); OG.find(tail)?.let { return it.groupValues[1].replace("&amp;", "&").replace(Regex("=s\\d{3,4}-"), "=s176-") }; tail = tail.takeLast(2000) }
            ""
        } finally { disconnect() }
    }
    private companion object { const val PAUSE = 3_600_000L; const val SOON = 2000L; val OG = Regex("<meta[^>]+property=[\"']og:image[\"'][^>]+content=[\"'](https://yt3\\.(?:ggpht|googleusercontent)\\.com/[^\"']+)[\"']", RegexOption.IGNORE_CASE) }
}
