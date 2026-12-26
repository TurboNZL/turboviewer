package app.turboviewer

import android.os.Build
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** The person's other devices on the same network (core/link.ts has the rules on the wire; the core seals, opens and merges). */
class Links(private val m: Model) {
    private val data = m.data
    private val lan = LanSync()
    class Peer(val name: String, val address: String, val last: Long, val id: String, val key: String, val kind: String) { val linked get() = id.isNotEmpty() && key.isNotEmpty() }
    var peers by mutableStateOf<List<Peer>>(emptyList()); private set
    var busy by mutableStateOf(""); private set
    var error by mutableStateOf("")
    /** While this phone can be paired: its code and address, and who asks. */
    var code by mutableStateOf(""); private set
    var address by mutableStateOf(""); private set
    var asking by mutableStateOf<String?>(null); private set
    class Found(val name: String, val address: String)
    var found by mutableStateOf<List<Found>?>(null); private set
    private var key = ""; private var waiting: Job? = null

    private fun list(): JSONArray = data.meta("pairedDevices") as? JSONArray ?: JSONArray()
    private fun read() { peers = list().objects().map { Peer(it.text("name"), it.text("address"), it.optDouble("last", 0.0).toLong(), it.text("id"), it.text("key"), it.text("kind")) } }
    fun reread() { read(); listen() }
    private fun keep(a: JSONArray?) { if (a != null) { data.keep("pairedDevices", a); read(); listen() } }
    private suspend fun id(): String = data.words("linkId").ifEmpty { data.ask("deviceId").text("id").also { data.keep("linkId", it) } }
    private suspend fun self(key: String? = null) = json("id" to id(), "name" to data.words("device", Build.MODEL ?: "This phone"), "kind" to "phone", "address" to LanSync.address(), "key" to key)

    fun start() {
        read(); lan.name = Build.MODEL ?: "Phone"
        lan.linker = LanSync.Linker { body -> runBlocking { runCatching { val r = data.ask("answer", json("peers" to list(), "body" to body, "link" to self())); withContext(Dispatchers.Main) { keep(r.optJSONArray("peers")); if (r.text("reply").isNotEmpty()) data.changed() }; r.text("reply") }.getOrDefault("") } }
        listen()
    }
    private fun listen() { m.scope.launch { lan.keepOpen(if (peers.any { it.linked }) id() else "") } }
    fun stop() { lan.keepOpen(""); lan.stop() }

    /** This phone can be found and paired for ten minutes. */
    fun show() {
        m.scope.launch {
            error = ""; val c = data.ask("code"); code = c.text("code"); key = c.text("key")
            address = lan.start(data.ask("part", json("pass" to code, "since" to 0, "link" to self(key))).toString()).removePrefix("http://"); lan.setCode(code)
            if (address.isEmpty()) { error = "This phone is not on a Wi-Fi network."; code = ""; return@launch }
            waiting?.cancel(); waiting = launch {
                while (true) {
                    delay(700); asking = lan.asking()
                    val got = lan.take() ?: continue
                    done { take(got, code, "", key) }; hide(); break
                }
            }
        }
    }
    fun hide() { waiting?.cancel(); waiting = null; code = ""; asking = null; lan.stop() }
    fun answer(yes: Boolean) { lan.answer(yes); asking = null }

    private suspend fun done(f: suspend () -> String) { try { m.say(f()) } catch (e: CoreError) { error = e.message.orEmpty() } ; busy = "" }
    private suspend fun take(sealed: String, pass: String, at: String, key: String?): String {
        val r = data.ask("takePart", json("text" to sealed, "pass" to pass))
        keep(data.ask("remember", json("peers" to list(), "link" to r.opt("link"), "name" to "", "address" to at, "key" to key)).optJSONArray("peers")); data.changed()
        return "Synced: ${many(r.optInt("added"), "new watch", "new watches")}"
    }

    /** What a computer's QR code says: turboviewer://sync?h=&p=&c= */
    fun scanned(text: String): Boolean { val p = Policy.parsePairing(text) ?: return false; pair(p[0], p[1].toInt(), p[2]); return true }
    private fun pair(host: String, port: Int, code: String) {
        if (busy.isNotEmpty()) return
        m.scope.launch {
            busy = "Pairing"; error = ""
            done {
                val theirs = call(host, port, "GET", PATH) ?: throw CoreError("The other device did not answer. Are both on the same Wi-Fi?")
                val said = take(theirs, code, "$host:$port", null)
                val mine = data.ask("part", json("pass" to code, "since" to 0, "link" to self())).toString()
                call(host, port, "POST", PATH, mine) ?: throw CoreError("Its history is here, but it did not take this phone's.")
                said
            }
        }
    }
    fun search() { m.scope.launch { busy = "Looking for devices"; error = ""; found = withContext(Dispatchers.IO) { JSONArray(LanClient.find() ?: "[]") }.objects().map { Found(it.text("name"), it.text("address")) }; busy = "" } }
    /** Asks a device that shows its pairing screen; the person says yes there. */
    fun ask(at: String) {
        if (busy.isNotEmpty()) return
        m.scope.launch {
            busy = "Asking. Say yes on the other device."; error = ""
            val a = data.ask("address", json("text" to at)).text("address").removePrefix("http://")
            if (a.isEmpty()) { error = "That is not an address on your home network."; busy = ""; return@launch }
            val host = a.substringBefore(':'); val port = a.substringAfter(':', "8765").toIntOrNull() ?: 8765
            if (call(host, port, "POST", "$PATH/ask", json("device" to data.words("device", Build.MODEL ?: "A phone")).toString()) == null) { error = "It did not answer. Open its pairing screen and try again."; busy = ""; return@launch }
            repeat(90) {
                delay(1000)
                val r = call(host, port, "GET", "$PATH/ask")?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return@repeat
                if (r.text("state") == "yes") { busy = ""; pair(host, port, r.text("code")); return@launch }
                if (r.text("state") == "no") { error = "The other device said no."; busy = ""; return@launch }
            }
            error = "Nobody answered on the other device."; busy = ""
        }
    }
    /** Another device answers at once. A computer without its helper cannot be called: it is told when it next asks, within a minute. */
    fun sync(p: Peer) {
        if (busy.isNotEmpty()) return
        m.scope.launch {
            busy = "Syncing with ${p.name}"; error = ""
            done {
                val a = p.address.removePrefix("http://"); val host = a.substringBefore(':'); val port = a.substringAfter(':', "8765").toIntOrNull() ?: 8765
                val r = if (host.isEmpty()) null else call(host, port, "POST", "$PATH/link", json("from" to id(), "sealed" to data.ask("part", json("pass" to p.key, "since" to 0, "link" to self()))).toString())
                val sealed = r?.let { runCatching { JSONObject(it).getJSONObject("sealed").toString() }.getOrNull() }
                if (sealed != null) take(sealed, p.key, p.address, p.key)
                else if (p.kind != "phone") { lan.want(p.id); "${p.name} takes it within a minute, if TurboViewer is open there" }
                else throw CoreError("${p.name} is not there. Open TurboViewer on it, on the same Wi-Fi.")
            }
        }
    }
    private suspend fun call(host: String, port: Int, method: String, path: String, body: String? = null): String? = withContext(Dispatchers.IO) { LanClient.request(host, port, method, path, body, false) }?.ifEmpty { null }
    private companion object { const val PATH = "/turboviewer-sync" }
}
