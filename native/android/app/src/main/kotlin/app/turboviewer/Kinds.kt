// Written by native/core/tests/screens.rs (WRITE=1 cargo test -p tv-core --test screens). Do not edit.
@file:Suppress("EnumEntryName")
package app.turboviewer

enum class PartKind { text, switch, choices, swatches, slider, number, buttons, field, line, shelf, links, numbers, bars, heat, meter, code, busy, blank, lookSample, textSample, own }
enum class Tone { plain, quiet, title, big, figure, strong, warn, bad }
enum class Spread { chips, line, tiles, pill }
enum class Lettering { default, smallcaps, mono }
enum class Edge { none, shadow, outline }
enum class Icon { plus, trash2, check, chartColumn, clock, eyeOff, filter, heart, history, link2, listVideo, rss, shield, tv, userRound }
enum class SetKind { card, bare, lines, grid }
enum class Typing { words, title, number, address, secret, code }
enum class Deed { keep, switch, say, change, clear, update, chooseFile, saveBackup, unlock, lookUp, stopLookUp, visit, play, list, channel, twitch, screen, scan, showCode, hideCode, answer, findDevices, askDevice, sync }
enum class Mark { none, good, warn, bad, accent }
class Words(private val j: org.json.JSONObject) {
    val back: String = j.getString("back")
    val cancel: String = j.getString("cancel")
    val close: String = j.getString("close")
    val undo: String = j.getString("undo")
    val clear: String = j.getString("clear")
    val menu: String = j.getString("menu")
    val loading: String = j.getString("loading")
    fun less(of: String): String = j.getString("less").replace("{}", of)
    fun more(of: String): String = j.getString("more").replace("{}", of)
    val ticked: String = j.getString("ticked")
    val notTicked: String = j.getString("not_ticked")
    val chosen: String = j.getString("chosen")
    val on: String = j.getString("on")
    val off: String = j.getString("off")
    fun stepFinished(of: String): String = j.getString("step_finished").replace("{}", of)
    fun change(of: String): String = j.getString("change").replace("{}", of)
    fun upTo(of: String): String = j.getString("up_to").replace("{}", of)
    fun most(of: String): String = j.getString("most").replace("{}", of)
    val welcome: String = j.getString("welcome")
    val line: String = j.getString("line")
    val scan: String = j.getString("scan")
    val typeCode: String = j.getString("type_code")
    val findCode: String = j.getString("find_code")
    val code: String = j.getString("code")
    val useCode: String = j.getString("use_code")
    val other: String = j.getString("other")
    val looking: String = j.getString("looking")
    val connecting: String = j.getString("connecting")
    val found: String = j.getString("found")
    val done: String = j.getString("done")
    fun ready(of: String): String = j.getString("ready").replace("{}", of)
    val failed: String = j.getString("failed")
    val details: String = j.getString("details")
    val copy: String = j.getString("copy")
    val how: List<String> = j.getJSONArray("how").let { a -> List(a.length()) { a.getString(it) } }
}
