package app.turboviewer

import android.net.Uri
import android.provider.OpenableColumns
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
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

class Bar(val label: String, val full: String, val value: Double)
class Insight(val title: String, val text: String, val value: String, val needs: String)
private fun JSONArray?.numbers(): List<Double> = if (this == null) emptyList() else (0 until length()).map { optDouble(it, 0.0) }
class Stats(o: JSONObject) {
    private val s = o.getJSONObject("stats")
    val byMs = o.optBoolean("byMs"); val active = o.optInt("active"); val total = o.optInt("total")
    val plays = s.optInt("plays"); val ms = s.optDouble("ms", 0.0); val exact = s.optInt("exactPlays"); val videos = s.optInt("distinctVideos"); val channels = s.optInt("distinctChannels")
    val days = s.optInt("daysActive"); val perDay = s.optDouble("avgMsPerDay", 0.0); val streak = s.optInt("currentStreak"); val longest = s.optJSONObject("longestStreak")?.optInt("days") ?: s.optInt("longestStreak")
    val topVideos = Top.all(s.optJSONArray("topVideos")); val topChannels = Top.all(s.optJSONArray("topChannels")); val topCategories = Top.all(s.optJSONArray("topCategories"))
    /** Time by hour of the day (when times are known), watches by weekday from Monday, and watches by weekday and hour. */
    val hours = s.optJSONArray("byHour").numbers(); val weekdays = s.optJSONArray("byWeekday").numbers()
    val week = s.optJSONArray("clock").let { a -> if (a == null) emptyList() else (0 until a.length()).map { a.optJSONArray(it).numbers() } }
    val months = s.optJSONArray("byMonth").objects().map { it.text("month") to if (byMs) it.optDouble("ms", 0.0) else it.optDouble("plays", 0.0) }
    val kinds = listOf("video" to "Videos", "short" to "Shorts", "live" to "Live").map { (k, name) -> name to (s.optJSONObject("kinds")?.optJSONObject(k)?.optInt("plays") ?: 0) }
    val sittings = s.optJSONObject("sessions")?.optInt("count") ?: 0; val longestSitting = s.optJSONObject("sessions")?.optDouble("longestMs", 0.0) ?: 0.0
    val thisDay = s.optJSONArray("onThisDay").objects().map { Triple(it.optInt("year"), it.optInt("plays"), it.text("top")) }
    val unit = o.optJSONObject("series")?.text("unit").orEmpty()
    val series = o.optJSONObject("series")?.optJSONArray("points").objects().map { Bar(it.text("label"), it.text("full"), it.optDouble("value", 0.0)) }
}
/** An imported file, or what this device recorded. */
class Group(o: JSONObject) { val id = o.text("id"); val name = o.text("name"); val kind = o.text("kind"); val count = o.optInt("count"); val hidden = o.optBoolean("hidden"); val account = o.text("account"); val at = o.optDouble("at", 0.0).toLong() }

/** What was watched: the numbers, the list, the files it came from. */
class History(private val m: Model) {
    private val data = m.data
    var filter by mutableStateOf(Filter())
    var stats by mutableStateOf<Stats?>(null); private set
    var insights by mutableStateOf<List<Insight>?>(null); private set
    var watches by mutableStateOf<List<Watch>>(emptyList()); private set
    var total by mutableStateOf(0); private set
    var recent by mutableStateOf<List<Watch>>(emptyList()); private set
    var today by mutableStateOf<Stats?>(null); private set
    var groups by mutableStateOf<List<Group>>(emptyList()); private set
    var accounts by mutableStateOf<List<String>>(emptyList()); private set
    /** What an import, restore or check is doing, in words; "" when nothing is. */
    var doing by mutableStateOf(""); private set
    var error by mutableStateOf("")

    private suspend fun <T> tried(f: suspend () -> T): T? = try { f() } catch (e: CoreError) { error = e.message.orEmpty(); null }

    suspend fun loadStats() { tried { stats = Stats(data.ask("stats", json("filter" to filter.json(), "top" to 100))) } }
    suspend fun loadInsights() { tried { insights = data.ask("insights", json("filter" to filter.json())).optJSONArray("insights").objects().map { Insight(it.text("title"), it.text("text"), it.text("value"), it.text("needs")) } } }
    suspend fun loadWatches(more: Boolean = false) = tried {
        val r = data.ask("history", json("filter" to filter.json(), "offset" to (if (more) watches.size else 0), "limit" to 100))
        val got = r.optJSONArray("watches").objects().mapNotNull { w -> w.optJSONObject("watch")?.let { Watch.of(it, w.text("day")) } }
        watches = if (more) (watches + got).distinctBy { it.id } else got; total = r.optInt("total")
    }
    suspend fun loadToday() {
        val f = Filter(platform = "all", minMs = 0)
        tried { recent = data.ask("history", json("filter" to f.json(), "limit" to 12)).optJSONArray("watches").objects().mapNotNull { w -> w.optJSONObject("watch")?.let { Watch.of(it, w.text("day")) } }.distinctBy { it.videoId } }
        val d = java.time.LocalDate.now().toString()
        tried { today = Stats(data.ask("stats", json("filter" to f.copy(range = "custom", from = d, to = d).json(), "top" to 3))) }
    }
    /** The watches of one channel, video or category, for its own screen. */
    suspend fun statsOf(text: String): Stats? = tried { Stats(data.ask("stats", json("filter" to filter.copy(text = text).json(), "top" to 30))) }
    suspend fun loadGroups() { tried { val r = data.ask("groups"); groups = r.optJSONArray("groups").objects().map(::Group); accounts = r.optJSONArray("accounts").objects().map { it.text("name") }.filter { it.isNotEmpty() } } }

    private fun change(what: String, name: String, args: JSONObject, then: (JSONObject) -> Unit = {}) { m.scope.launch { doing = what; error = ""; tried { val r = data.ask(name, args); data.changed(); loadGroups(); then(r) }; doing = "" } }
    fun hide(g: Group) = change("Changing", "hideImport", json("id" to g.id, "hidden" to !g.hidden))
    fun removeFile(g: Group) = change("Removing", "removeImport", json("id" to g.id)) { m.say("Removed ${g.name}") }
    fun assign(g: Group, to: String) = change("Changing", "assign", json("group" to g.id, "to" to to))
    fun remove(w: Watch) = m.scope.launch { tried { data.ask("remove", json("ids" to JSONArray().put(w.id))); data.store.remove(JSONArray().put(w.id).toString()); watches = watches - w; total--; data.changed() } }
    fun clear() { m.scope.launch { doing = "Deleting"; data.clear(); loadGroups(); doing = ""; m.say("The history on this phone is deleted") } }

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
                data.changed(); loadGroups()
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
        val r = data.ask("restore", json("text" to text, "pass" to pass))
        if (r.optBoolean("needsPass")) { locked = text; return }
        locked = null; m.say("Added ${many(r.optInt("added"), "watch", "watches")} from the backup")
    }
    fun unlock(pass: String) { val t = locked ?: return; m.scope.launch { doing = "Opening the backup"; error = ""; tried { restore(t, pass); data.changed(); loadGroups() }; doing = "" } }
    fun backup(to: Uri, pass: String) {
        m.scope.launch {
            doing = "Writing the backup"; error = ""
            tried { val o = data.ask("backup", json("pass" to pass)); withContext(Dispatchers.IO) { m.act.contentResolver.openOutputStream(to, "wt")?.use { it.write(o.toString().toByteArray()) } ?: throw CoreError("The file could not be written.") }; m.say("The backup is saved") }
            doing = ""
        }
    }

    // ---- what YouTube knows and the file does not ----
    var checking by mutableStateOf(""); private set
    private var check: Job? = null
    fun stopCheck() { check?.cancel(); checking = "" }
    /** Asks YouTube which imported videos are Shorts, or for channels' pictures: slowly, stoppable, never the same twice. */
    fun check(shorts: Boolean) {
        if (check?.isActive == true) return
        check = m.scope.launch {
            val key = if (shorts) "shortChecks" else "avatarChecks"; val known = data.meta(key) as? JSONObject ?: JSONObject(); var found = 0; var n = 0
            try {
                val all = data.ask("toCheck", json("shorts" to (if (shorts) known else JSONObject()), "pics" to (if (shorts) JSONObject() else known))).optJSONArray(if (shorts) "shorts" else "channels").words()
                if (all.isEmpty()) { m.say("Nothing left to look up"); return@launch }
                val at = if (shorts) 24 else 8
                for (part in all.chunked(at)) {
                    checking = "Looked up %,d of %,d".format(n, all.size)
                    val got = coroutineScope { part.map { id -> async(Dispatchers.IO) { id to if (shorts) isShort(id) else picture(id) } }.awaitAll() }
                    for ((id, a) in got) { known.put(id, a); if (a == true || (a is String && a.isNotEmpty())) found++ }
                    n += part.size; data.keep(key, known)
                    delay(1500)
                }
                m.say(if (shorts) "Found ${many(found, "Short")}" else "Found ${many(found, "picture")}")
            } catch (e: CoreError) { m.say(e.message.orEmpty()) } catch (e: java.io.IOException) { m.say("YouTube could not be reached; it goes on from here next time.") } finally {
                checking = ""
                tried { data.ask("heal", json("shorts" to (data.meta("shortChecks") ?: JSONObject()), "pics" to (data.meta("avatarChecks") ?: JSONObject()))); data.changed() }
            }
        }
    }
    private fun ask(url: String, follow: Boolean, method: String): HttpURLConnection = (URL(url).openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = follow; requestMethod = method; connectTimeout = 8000; readTimeout = 10_000; setRequestProperty("Accept-Language", "en")
        setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36")
        if (responseCode == 429 || responseCode >= 500) throw CoreError("YouTube answered $responseCode. Try again later; it goes on from here.")
    }
    private fun isShort(id: String): Boolean = ask("${Tube.BASE}/shorts/$id", false, "HEAD").run { try { if (getHeaderField("Location").orEmpty().contains("consent")) throw CoreError("YouTube asked for consent first."); responseCode == 200 } finally { disconnect() } }
    private fun picture(id: String): String = ask("${Tube.BASE}/channel/$id", true, "GET").run {
        try {
            if ("consent" in url.host) throw CoreError("YouTube asked for consent first."); if (responseCode != 200) return ""
            val r = inputStream.reader(); val buf = CharArray(16_384); var tail = ""; var n = 0 // the picture is about 900 KB into the page
            while (n < 3_000_000) { val got = r.read(buf); if (got < 0) break; n += got; tail += String(buf, 0, got); OG.find(tail)?.let { return it.groupValues[1].replace("&amp;", "&").replace(Regex("=s\\d{3,4}-"), "=s176-") }; tail = tail.takeLast(2000) }
            ""
        } finally { disconnect() }
    }
    private companion object { val OG = Regex("<meta[^>]+property=[\"']og:image[\"'][^>]+content=[\"'](https://yt3\\.(?:ggpht|googleusercontent)\\.com/[^\"']+)[\"']", RegexOption.IGNORE_CASE) }
}
