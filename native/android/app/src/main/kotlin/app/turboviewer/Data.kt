package app.turboviewer

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.time.Instant
import java.time.ZoneId
import java.util.concurrent.Executors
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener

/** Words for the person, from the core. */
class CoreError(message: String) : Exception(message)

/** The history: SQLite keeps it (NativeStore, the same tables as the web app's), the Rust core knows the rules. One thread, so nothing overtakes anything. */
class Data(context: Context) {
    val store = NativeStore(context.applicationContext)
    private val line = Executors.newSingleThreadExecutor { Thread(it, "TurboViewer history") }.asCoroutineDispatcher()

    /** Rises whenever the history changed, for the screens that show it. */
    var version by mutableIntStateOf(0); private set
    var ready by mutableStateOf(false); private set
    var count by mutableIntStateOf(0); private set
    /** Watches in the database that could not be read (shown, never deleted). */
    var unread by mutableIntStateOf(0); private set

    suspend fun open() {
        val r = withContext(line) { call("load", JSONObject().put("watches", JSONArray(store.allJson())).put("imports", meta("imports") as? JSONArray ?: JSONArray()).put("tz", offsets())) }
        count = r.optInt("count"); unread = r.optInt("unread")
        ready = true; version++
        val healed = ask("heal", JSONObject().put("shorts", meta("shortChecks") ?: JSONObject()).put("pics", meta("avatarChecks") ?: JSONObject()))
        if (healed.optJSONArray("changed").let { it != null && it.length() > 0 }) version++
    }

    /** Asks the core, and writes down whatever it changed. */
    suspend fun ask(name: String, args: JSONObject = JSONObject()): JSONObject = withContext(line) {
        val r = call(name, args)
        r.optJSONArray("changed")?.let { if (it.length() > 0) store.putAll(it.toString()) }
        r.optJSONArray("removed")?.let { if (it.length() > 0) store.remove(it.toString()) }
        r.optJSONArray("imports")?.let { store.setMeta("imports", it.toString()) }
        r
    }

    /** Call on the screen's thread after an `ask` that changed something. */
    fun changed() { version++ }

    /** One watch from YouTube's page: every few seconds while it plays. False when it is not one. */
    suspend fun record(json: String): Boolean = withContext(line) {
        if (!store.putOne(json)) return@withContext false
        call("put", JSONObject().put("watch", JSONObject(json))); true
    }

    suspend fun clear() { withContext(line) { store.clear(); call("clear", JSONObject()); store.setMeta("imports", "[]") }; version++ }

    private fun call(name: String, args: JSONObject): JSONObject {
        if (!args.has("now")) args.put("now", System.currentTimeMillis())
        val r = JSONObject(Rust.core(name, args.toString()))
        r.optString("error").takeIf { it.isNotEmpty() }?.let { throw CoreError(it) }
        return r
    }

    /** A setting as the web app wrote it: any JSON value, null when never set. */
    fun meta(key: String): Any? = store.getMeta(key).takeIf { it.isNotEmpty() }?.let { runCatching { JSONTokener(it).nextValue() }.getOrNull() }?.takeIf { it != JSONObject.NULL }
    fun flag(key: String, otherwise: Boolean): Boolean = meta(key) as? Boolean ?: otherwise
    fun words(key: String, otherwise: String = ""): String = (meta(key) as? String)?.trim()?.ifEmpty { null } ?: otherwise
    fun keep(key: String, value: Any) = store.setMeta(key, when (value) { is String -> JSONObject.quote(value); else -> value.toString() })

    companion object {
        /** The clock changes from 2005 (YouTube's first year) to a few years ahead, so the core knows the local hour of any moment without a time zone database. */
        fun offsets(zone: ZoneId = ZoneId.systemDefault(), now: Instant = Instant.now()): JSONArray {
            val rules = zone.rules
            var at = Instant.parse("2005-01-01T00:00:00Z")
            val end = now.plusSeconds(5L * 366 * 86400)
            val out = JSONArray().put(JSONArray().put(0).put(rules.getOffset(at).totalSeconds * 1000L))
            while (true) {
                val t = rules.nextTransition(at) ?: break
                if (t.instant > end) break
                out.put(JSONArray().put(t.instant.toEpochMilli()).put(t.offsetAfter.totalSeconds * 1000L)); at = t.instant
            }
            return out
        }
    }
}
