package app.turboviewer

import org.json.JSONArray
import org.json.JSONObject

fun JSONArray?.objects(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull(::optJSONObject)
fun JSONArray?.words(): List<String> = if (this == null) emptyList() else (0 until length()).map { optString(it) }
/** Android's own optString says "null" for a null. */
fun JSONObject.text(k: String): String = if (isNull(k)) "" else optString(k)
fun json(vararg p: Pair<String, Any?>) = JSONObject().apply { for ((k, v) in p) if (v != null) put(k, v) }

/** A video, Short, live stream or playlist in one of YouTube's lists. */
data class Card(val id: String, val kind: String, val title: String, val channel: String, val channelId: String, val length: String, val views: String, val age: String, val thumb: String, val avatar: String, val hide: String, val hideChannel: String) {
    val short get() = kind == "short"
    val path get() = when (kind) { "short" -> "/shorts/$id"; "playlist" -> "/playlist?list=$id"; else -> "/watch?v=$id" }
    val link get() = if (short) "https://www.youtube.com/shorts/$id" else if (kind == "playlist") "https://www.youtube.com$path" else "https://youtu.be/$id"
    companion object {
        private val ID = Regex("[\\w-]{5,64}")
        fun of(o: JSONObject): Card? = o.text("id").takeIf(ID::matches)?.let {
            Card(it, o.text("kind"), o.text("title"), o.text("channel"), o.text("channelId"), o.text("length"), o.text("views"), o.text("age"), o.text("thumb"), o.text("avatar"), o.text("ni"), o.text("nc"))
        }
        fun all(a: JSONArray?) = a.objects().mapNotNull(::of)
    }
}

/** What the player says, about three times a second. */
data class Playing(
    val id: String = "", val t: Double = 0.0, val d: Double = 0.0, val live: Boolean = false, val paused: Boolean = true, val ended: Boolean = false, val muted: Boolean = false, val vol: Int = 100,
    val rate: Double = 1.0, val q: String = "", val qs: List<String> = emptyList(), val cc: Boolean = false, val ad: Boolean = false, val err: String = "", val waiting: Boolean = false, val w: Int = 0, val h: Int = 0,
) {
    companion object {
        fun of(o: JSONObject) = Playing(o.text("id"), o.optDouble("t", 0.0), o.optDouble("d", 0.0), o.optBoolean("live"), o.optBoolean("paused"), o.optBoolean("ended"), o.optBoolean("muted"), o.optInt("vol", 100),
            o.optDouble("rate", 1.0), o.text("q"), o.optJSONArray("qs").words(), o.optBoolean("cc"), o.optBoolean("ad"), o.text("err"), o.optInt("rs", 4) < 3 && !o.optBoolean("paused"), o.optInt("w"), o.optInt("h"))
    }
}

data class About(val id: String, val title: String, val channel: String, val channelId: String, val avatar: String, val views: String, val likes: String, val date: String, val desc: String, val liked: Boolean, val disliked: Boolean, val canLike: Boolean, /** whether this channel is followed; null while the page does not say */ val sub: Boolean? = null) {
    companion object {
        fun of(o: JSONObject) = About(o.text("id"), o.text("title"), o.text("channel"), o.text("channelId"), o.text("avatar"), o.text("views"), o.text("likes"), o.text("date"), o.text("desc"), o.optBoolean("liked"), o.optBoolean("disliked"), o.optBoolean("canLike"), o.opt("sub") as? Boolean)
    }
}

data class Short(val about: About, val t: Double, val d: Double, val paused: Boolean, val muted: Boolean, val vol: Int, val waiting: Boolean, val comments: String, val canComment: Boolean, /** the ones YouTube has lined up */ val next: List<String>, /** and those seen before this one, the last one first */ val back: List<String>, val rate: Double, val q: String, val qs: List<String>, val cc: Boolean) {
    companion object { fun of(o: JSONObject) = Short(About.of(o), o.optDouble("t", 0.0), o.optDouble("d", 0.0), o.optBoolean("paused"), o.optBoolean("muted"), o.optInt("vol", 100), o.optBoolean("waiting"), o.text("comments"), o.optBoolean("canComment"), o.optJSONArray("next").words(), o.optJSONArray("back").words(), o.optDouble("rate", 1.0), o.text("q"), o.optJSONArray("qs").words(), o.optBoolean("cc")) }
}

data class Comment(val author: String, val text: String, val likes: String, val `when`: String, val avatar: String, val replies: String, val pinned: Boolean, val hearted: Boolean, val creator: Boolean, val rt: String, val cid: String, val liked: Boolean, val disliked: Boolean) {
    companion object { fun of(o: JSONObject) = Comment(o.text("author"), o.text("text"), o.text("likes"), o.text("when"), o.text("avatar"), o.text("replies").takeIf { it != "0" } ?: "", o.optBoolean("pinned"), o.optBoolean("hearted"), o.optBoolean("creator"), o.text("rt"), o.text("cid"), o.optBoolean("liked"), o.optBoolean("disliked")) }
}

/** The colours of a Short, as a tiny picture, and where its video lies in YouTube's page (left, top, width, height in dp). */
class Glow(val id: String, val pic: android.graphics.Bitmap, val at: List<Float>)

/** A video's comments as far as they are loaded; `replies` by the comment they belong to. */
data class Talk(val id: String = "", val state: String = "", val items: List<Comment> = emptyList(), val next: String = "", val count: String = "", val replies: Map<String, Talk> = emptyMap(), val busy: Boolean = false) {
    fun with(o: JSONObject): Talk {
        val got = o.optJSONArray("items").objects().map(Comment::of); val id = o.text("id"); val rk = o.text("rk")
        val base = if (id == this.id || id.isEmpty()) this else Talk(id)
        if (rk.isNotEmpty()) { val r = base.replies[rk] ?: Talk(); return base.copy(replies = base.replies + (rk to Talk(rk, o.text("state"), (r.items + got).distinctBy { it.cid.ifEmpty { it.author + it.text } }, if (o.text("state") == "failed") r.next else o.text("next")))) }
        val more = o.optBoolean("more")
        return base.copy(id = id, state = o.text("state"), items = if (more) (base.items + got).distinctBy { it.cid.ifEmpty { it.author + it.text } } else got, next = o.text("next"), count = o.text("count").substringBefore(' ').ifEmpty { base.count }, busy = false)
    }
}

data class Note(val text: String, val whenAgo: String, val path: String, val thumb: String, val avatar: String, val read: Boolean, val hide: String, val seen: String) {
    val mark get() = "$path\n$text"
    val mark get() = "$path\n$text"
    companion object { fun of(o: JSONObject) = Note(o.text("text"), o.text("when"), o.text("path"), o.text("thumb"), o.text("avatar"), o.optBoolean("read"), o.text("hide"), o.text("rd")) }
}

/** The filter of the Stats screens, in the core's words. */
data class Filter(val range: String = "all", val from: String = "", val to: String = "", val minMs: Int = 30_000, val kind: String = "all", val platform: String = "youtube", val source: String = "all", val dayPart: String = "any", val days: String = "all", val account: String = "all", val text: String = "") {
    fun json() = json("range" to range, "from" to from, "to" to to, "minMs" to minMs, "kind" to kind, "platform" to platform, "source" to source, "dayPart" to dayPart, "days" to days, "account" to account, "text" to text)
}

/** One line of a list of videos, channels or categories. */
data class Top(val key: String, val label: String, val sub: String, val plays: Int, val ms: Double, val videoId: String, val channelId: String, val pic: String) {
    companion object { fun all(a: JSONArray?) = a.objects().map { Top(it.text("key"), it.text("label"), it.text("sub"), it.optInt("plays"), it.optDouble("ms", 0.0), it.text("videoId"), it.text("channelId"), it.text("pic")) } }
}

fun clock(s: Double): String { val n = s.coerceIn(0.0, 360_000.0).toInt(); return if (n >= 3600) "%d:%02d:%02d".format(n / 3600, n / 60 % 60, n % 60) else "%d:%02d".format(n / 60, n % 60) }
/** "3 h 12 min", "45 min", "20 s" */
fun span(ms: Double): String { val m = (ms / 60_000).toInt(); return when { m >= 60 -> "%,d h".format(m / 60) + if (m < 6000 && m % 60 > 0) " ${m % 60} min" else ""; m > 0 -> "$m min"; else -> "${(ms / 1000).toInt()} s" } }
fun many(n: Int, one: String, more: String = one + "s") = "%,d ".format(n) + if (n == 1) one else more
