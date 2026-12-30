package app.turboviewer

import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import turbonzl.kit.LOOKS
import turbonzl.kit.Look
import turbonzl.kit.Palette
import turbonzl.kit.hex
import turbonzl.kit.readPalettes

enum class Tab(val label: String, val icon: Int) {
    HOME("Home", R.drawable.ic_l_house), SHORTS("Shorts", R.drawable.ic_l_square_play), YOU("You", R.drawable.ic_l_circle_user_round), STATS("Stats", R.drawable.ic_l_chart_column), SETTINGS("Settings", R.drawable.ic_l_settings)
}

/** A screen opened on top of a tab. */
sealed class Page(val title: String) {
    /** One of YouTube's lists, in our cards. `feed`: the name its cards come back under. */
    class Listing(title: String, val path: String, val feed: String, val channelId: String = "", pic: String = "") : Page(title) {
        var cards by mutableStateOf<List<Card>?>(null)
        var more by mutableStateOf(false)
        var busy by mutableStateOf(true)
        var late by mutableStateOf(false)
        /** A channel's own page says who it is: opened by a link, nothing else is known. */
        var said by mutableStateOf<JSONObject?>(null)
        val pic = pic
    }
    class Bell : Page("Notifications")
    /** A screen the core describes. */
    class Told(val name: String, val id: String, title: String) : Page(title)
}

/** The three places of the Twitch side. */
enum class TwTab(val label: String, val icon: Int) { LIVE("Live", R.drawable.ic_l_radio), SITE("Twitch", R.drawable.ic_l_tv), SETTINGS("Settings", R.drawable.ic_l_settings) }

class Notice(val message: String, val undo: (() -> Unit)? = null)

/** Everything the screens show and do. Lives as long as the window. */
class Model(val act: MainActivity, val data: Data, val scope: CoroutineScope) : TubeEvents {
    lateinit var tube: Tube
    val history = History(this)
    val links = Links(this)
    val updates = Updates(this)
    val twitch = TwitchLive(this)
    /** The screens the core describes; `settingsAt` rises when a setting was changed somewhere else. */
    val described = Described(this)
    var settingsAt by mutableIntStateOf(0); private set

    // ---- where we are ----
    var tab by mutableStateOf(Tab.HOME); private set
    val stack = mutableStateListOf<Page>()
    val page: Page? get() = if (tab == Tab.SHORTS) null else stack.lastOrNull()
    /** Where the Shorts were opened from, and so where they are left to. */
    private var from = Tab.HOME
    /** Opened from a list or a link, not from the dock: there is something to go back to. */
    var shortsOver by mutableStateOf(false); private set
    var place by mutableStateOf(Place.NONE); private set
    var mini by mutableStateOf(false); private set
    var full by mutableStateOf(false); private set
    /** The corner player's corner (Tube.corner). */
    var corner by mutableIntStateOf(3); private set
    var pip by mutableStateOf(false)
    var notice by mutableStateOf<Notice?>(null); private set
    /** Rises when a tab is pressed while it is open: its list goes back to the top. */
    var toTop by mutableStateOf(0)
    private var noticeAt = 0

    fun say(text: String, undo: (() -> Unit)? = null) { notice = Notice(text, undo); val n = ++noticeAt; scope.launch { delay(if (undo == null) 3500 else 6000); if (n == noticeAt) notice = null } }
    fun hush() { notice = null }
    /** How far the video page is folded into its corner (Tube.fold); read where things are drawn, so that a finger moves them without composing anything anew. */
    var fold by mutableFloatStateOf(1f); private set
    /** There is a video page on screen, or on its way. */
    var open by mutableStateOf(false); private set
    private fun folding() { val o = tube.place == Place.WATCH || (tube.mini && tube.fold < 1f); if (o != open) open = o }
    override fun folded(f: Float) { fold = f; folding() }

    // ---- Twitch, which only its own icon, an alert or a Twitch line of the history opens ----
    var twitching by mutableStateOf(false); private set
    var twTab by mutableStateOf(TwTab.LIVE)
    /** What Twitch's own site was last sent to; it stays open behind the other two. */
    var twSite by mutableStateOf(""); private set
    fun openTwitch() { if (full) fullScreen(false); tube.aside = true; twitching = true }
    fun openTwitch(path: String) { openTwitch(); twSite = "https://m.twitch.tv/$path"; twTab = TwTab.SITE }
    fun leaveTwitch() { if (twitching) { twitching = false; twTab = TwTab.LIVE; twSite = ""; twitch.start(); tube.aside = false } }

    /** What lies in the panel under the video: "comments", "about" or nothing. */
    var panel by mutableStateOf(""); private set
    /** The same key again puts it away. */
    fun show(what: String) { panel = if (panel == what) "" else what }

    private fun sync() { if (tube.place == Place.NONE || tube.full) panel = ""; folding(); place = tube.place; mini = tube.mini; full = tube.full; corner = tube.corner; act.barsChanged() }
    override fun cornerMoved() = sync()

    fun visit(t: Tab) {
        leaveTwitch()
        if (t == Tab.SHORTS) { if (place != Place.SHORTS) { stack.clear(); openShorts("/shorts", false) }; return }
        val again = t == tab && page == null && place == Place.NONE
        leaveVideo()
        stack.clear(); tab = t
        if (again) { toTop++; if (t == Tab.HOME) refreshHome() }
    }
    fun open(p: Page) { leaveTwitch(); leaveVideo(); stack.add(p); if (p is Page.Listing) load(p) }
    /** A playing video goes to the corner, the Shorts stop. */
    private fun leaveVideo(keep: Boolean = true) { if (place != Place.NONE) { val shorts = place == Place.SHORTS; tube.leave(keep && watching.id.isNotEmpty(), !keep); panel = ""; offShorts(); sync(); if (shorts) act.keepAwake(false) } }
    private fun offShorts() { if (tab == Tab.SHORTS) tab = from }

    /** Back: true when there was something to go back from. */
    fun back(): Boolean {
        when {
            twitching -> if (twTab != TwTab.LIVE) twTab = TwTab.LIVE else return false
            panel.isNotEmpty() -> panel = ""
            place == Place.WATCH && full -> fullScreen(false)
            place == Place.WATCH -> leaveVideo()
            place != Place.NONE -> leaveVideo(false)
            page != null -> stack.removeAt(stack.lastIndex)
            tab != Tab.HOME -> tab = Tab.HOME
            else -> return false
        }
        return true
    }
    val canBack get() = place != Place.NONE || page != null || tab != Tab.HOME

    /** Any youtube.com path or address: our own screen for it, else the phone's browser. */
    fun openPath(link: String, title: String = "") {
        val path = Policy.appPath(if (link.startsWith("/")) Tube.BASE + link else link)
        if (path == null) { external(link); return }
        val p = path.substringBefore('?').trimEnd('/')
        when {
            p == "/watch" || p.startsWith("/live/") -> openVideo(path)
            p.startsWith("/shorts") -> openShorts(path)
            p == "/playlist" -> open(Page.Listing(title.ifEmpty { "Playlist" }, path, "playlist"))
            p == "/results" -> search(Uri.parse(Tube.BASE + path).getQueryParameter("search_query").orEmpty())
            p == "/feed/subscriptions" -> open(Page.Listing("Subscriptions", path, "subscriptions"))
            p == "/feed/history" -> open(Page.Listing("YouTube’s history", path, "history"))
            p == "/feed/playlists" -> open(Page.Listing("Playlists", path, "playlists"))
            p.isEmpty() -> visit(Tab.HOME)
            p.startsWith("/@") || p.startsWith("/channel/") || p.startsWith("/c/") || p.startsWith("/user/") -> openChannel(p, title)
            else -> external(Tube.BASE + path)
        }
    }
    fun openChannel(path: String, name: String, pic: String = "") {
        val base = Regex("^/(@[^/]+|channel/[^/]+|c/[^/]+|user/[^/]+)").find(path)?.value ?: return
        open(Page.Listing(name.ifEmpty { base.removePrefix("/").removePrefix("channel/") }, "$base/videos", "channel", base.substringAfter("/channel/", ""), pic))
    }
    fun search(q: String) { if (q.isNotBlank()) open(Page.Listing(q.trim(), "/results?search_query=" + Uri.encode(q.trim()), "search")) }
    override fun external(url: String) { runCatching { act.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.onFailure { say("No app here can open that link.") } }
    fun share(link: String) { act.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, link), null)) }
    fun open(card: Card) = when (card.kind) { "short" -> { shown = card; openShorts(card.path) }; "playlist" -> open(Page.Listing(card.title, card.path, "playlist")); else -> { shown = card; openVideo(card.path) } }

    // ---- the video ----
    /** What was tapped, so its picture and title are there before the video is. */
    var shown by mutableStateOf<Card?>(null)
    var watching by mutableStateOf(Playing()); private set
    var about by mutableStateOf<About?>(null); private set
    var related by mutableStateOf<List<Card>>(emptyList()); private set
    var thread by mutableStateOf(Talk()); private set
    /** The video being opened; the player says little about it for a second or two. */
    var opening by mutableStateOf(""); private set
    val queue = mutableStateListOf<Card>()

    fun openVideo(path: String) {
        val id = Uri.parse(path).getQueryParameter("v") ?: path.substringAfterLast('/')
        if (shown?.id != id) shown = related.firstOrNull { it.id == id }
        if (watching.id != id) { opening = id; watching = Playing(); about = null; related = emptyList(); thread = Talk(id) }
        panel = ""; leaveTwitch(); offShorts(); tube.openVideo(path); sync()
    }
    fun expand() { tube.expand(); sync() }
    fun closeMini() { tube.closeMini(); watching = Playing(); opening = ""; sync() }
    fun toCorner() { leaveVideo(); }
    fun fullScreen(on: Boolean) { if (place == Place.WATCH) { tube.fullScreen(on); sync() } }
    fun cmd(a: String, vararg p: Pair<String, Any?>) = tube.watchCmd(json("a" to a, *p))
    fun toggle() { watching = watching.copy(paused = !watching.paused); cmd("toggle") }
    fun seek(t: Double) { watching = watching.copy(t = t); cmd("seek", "t" to t) }
    fun moreRelated() { cmd("upmore") }
    fun next() { val c = if (queue.isNotEmpty()) queue.removeAt(0) else related.firstOrNull { !it.short && it.kind != "playlist" }; if (c != null) open(c) }

    override fun watch(json: String) {
        val o = JSONObject(json); if (!o.optBoolean("on")) return
        if (opening.isNotEmpty() && o.optBoolean("old")) return // the address is the new video's, the player still has the last one: the picture of the new one stays over it
        val p = Playing.of(o); val ended = p.ended && !watching.ended && watching.id == p.id
        if (p.id != watching.id && p.id.isNotEmpty()) { if (about?.id != p.id) about = null; if (thread.id != p.id) thread = Talk(p.id) }
        watching = p
        if (p.id == opening && (p.t > 0 || p.d > 0 || p.err.isNotEmpty())) opening = ""
        if (ended && queue.isNotEmpty()) next()
        act.keepAwake(!p.paused && !p.ended)
    }
    override fun watchInfo(json: String) { val a = About.of(JSONObject(json)).keeping(about); if (a.id == watching.id || a.id == opening || watching.id.isEmpty()) about = a }
    /** The page draws a channel's picture anew now and then, and has none for a moment. */
    private fun About.keeping(old: About?) = if (avatar.isEmpty() && old?.id == id) copy(avatar = old.avatar) else this
    override fun videoLeft() { tube.closeMini(); if (place == Place.WATCH) tube.leave(false); watching = Playing(); sync() }
    /** YouTube went to one of its own pages under a video; one we have no screen for is not worth the phone's browser. */
    override fun own(path: String) { if (OURS.containsMatchIn(path)) openPath(path) else { Log.event("yt-page-unknown", "true"); videoLeft() } }
    override fun miniTapped(what: String) { when (what) { "down" -> toCorner(); "expand" -> expand(); "close" -> closeMini() } }

    private val OURS = Regex("^/(playlist|results|feed/(subscriptions|history|playlists)|@|channel/|c/|user/|shorts|watch|live/)")

    // ---- Shorts ----
    var short by mutableStateOf<Short?>(null); private set
    var shortThread by mutableStateOf(Talk()); private set
    fun openShorts(path: String, over: Boolean = true) {
        leaveTwitch(); panel = ""
        // the one that waited or was left carries on: it is not shown as paused for the moment it takes to start
        short = if (path != "/shorts") null else short?.copy(paused = false)
        if (tab != Tab.SHORTS) { from = tab; shortsOver = over }
        tube.openShorts(path, if (place == Place.NONE) (if (tab < Tab.SHORTS) 1 else if (tab > Tab.SHORTS) -1 else 0) else 0, opening.isNotEmpty() || (watching.id.isNotEmpty() && !watching.paused && !watching.ended)); tab = Tab.SHORTS; sync()
    }
    fun shortsCmd(a: String, vararg p: Pair<String, Any?>) = tube.shortsCmd(json("a" to a, *p))
    override fun short(json: String) { val o = JSONObject(json); if (o.optBoolean("on") && o.text("id").isNotEmpty()) { val s = Short.of(o).let { it.copy(about = it.about.keeping(short?.about)) }; if (s.about.id != short?.about?.id) shortThread = Talk(s.about.id); short = s; if (place == Place.SHORTS) act.keepAwake(!s.paused) } }
    var glow by mutableStateOf<Glow?>(null); private set
    /** What is drawn round the Shorts. */
    val light = app.turboviewer.ui.Light()
    override fun shortsGlow(json: String) { runCatching {
        val o = JSONObject(json); val b = android.util.Base64.decode(o.text("pic").substringAfter("base64,"), android.util.Base64.DEFAULT); val at = o.optJSONArray("at") ?: return
        val g = Glow(o.text("id"), android.graphics.BitmapFactory.decodeByteArray(b, 0, b.size), List(4) { at.optDouble(it, 0.0).toFloat() }); glow = g; light.learn(g.id, g.pic)
    } }
    override fun shortsLeft() { leaveVideo(false) }

    // ---- comments ----
    override fun comments(json: String, short: Boolean) {
        val o = JSONObject(json); val done = o.optJSONObject("done")
        if (done != null) { acts.remove(done.optInt("n"))?.invoke(done); return }
        if (short) shortThread = shortThread.with(o) else thread = thread.with(o)
    }
    fun loadComments(short: Boolean, token: String = "", rk: String = "") {
        if (rk.isEmpty()) { if (short) shortThread = shortThread.copy(busy = true) else thread = thread.copy(busy = true) }
        else { val t = if (short) shortThread else thread; val n = t.copy(replies = t.replies + (rk to (t.replies[rk] ?: Talk(rk)).copy(busy = true))); if (short) shortThread = n else thread = n }
        val p = arrayOf("token" to token.ifEmpty { null }, "rk" to rk.ifEmpty { null })
        if (short) shortsCmd("comments", *p) else cmd("comments", *p)
    }
    /** Like, dislike, reply to or write a comment, by YouTube's own button in its hidden page. */
    fun commentAct(what: String, cid: String, text: String = "", done: (Boolean) -> Unit) {
        val n = ++asked; acts[n] = { r -> if (!r.optBoolean("ok")) say(why(r.text("why"))); done(r.optBoolean("ok")) }
        cmd("cact", "act" to what, "cid" to cid, "text" to text, "n" to n)
        scope.launch { delay(30_000); acts.remove(n)?.invoke(json("ok" to false, "why" to "late")) }
    }

    // ---- lists ----
    var home by mutableStateOf<List<Card>>(emptyList()); private set
    var homeBusy by mutableStateOf(true); private set
    var homeLate by mutableStateOf(false); private set
    private var homeFresh = false
    fun refreshHome() { homeFresh = true; homeBusy = true; homeLate = false; tube.homeAgain(); homeWait() }
    fun moreHome() { if (!homeBusy && home.isNotEmpty()) { homeBusy = true; tube.homeMore(); homeWait() } }
    private fun homeWait() { scope.launch { delay(20_000); if (homeBusy) { homeBusy = false; homeLate = home.isEmpty() } } }
    fun forget(c: Card) { home = home - c }

    fun load(p: Page.Listing) { p.busy = true; p.late = false; loaded = p; tube.list(p.path); scope.launch { delay(20_000); if (p.busy) { p.busy = false; p.late = p.cards == null } } }
    private var loaded: Page.Listing? = null
    fun more(p: Page.Listing) { if (p.busy || !p.more) return; if (loaded === p) { p.busy = true; tube.listMore(); scope.launch { delay(15_000); p.busy = false } } else load(p) }

    override fun feed(page: String, json: String) {
        val o = JSONObject(json); val cards = Card.all(o.optJSONArray("cards")).filter { it.id !in hidden }; val more = o.optBoolean("more")
        when (page) {
            "home" -> {
                val old = if (homeFresh) emptyList() else home
                if (cards.isEmpty() && old.isNotEmpty()) { homeBusy = false; return }
                home = (old + cards).distinctBy { it.id }; homeFresh = false; homeBusy = false; homeLate = false
                if (home.isEmpty()) homeLate = true
            }
            "watch" -> related = cards.filter { it.id != watching.id && it.id != opening }
            else -> stack.filterIsInstance<Page.Listing>().lastOrNull { it.feed == page && it === loaded }?.let { p -> p.cards = (p.cards.orEmpty() + cards).distinctBy { it.id }; p.more = more; p.busy = false; p.late = false }
        }
    }

    // ---- what YouTube does for us (yt-acts.ts) ----
    private var asked = 0
    private val acts = HashMap<Int, (JSONObject) -> Unit>()
    override fun actDone(json: String) { val o = JSONObject(json); acts.remove(o.optInt("n"))?.invoke(o) }
    fun yt(a: String, vararg p: Pair<String, Any?>, done: (JSONObject) -> Unit) {
        val n = ++asked; acts[n] = done
        tube.ytAct(json("a" to a, "n" to n, *p))
        scope.launch { delay(25_000); acts.remove(n)?.invoke(json("ok" to false, "why" to "late")) }
    }
    private fun why(w: String) = when { "signed" in w -> "Sign in to YouTube first: You > Accounts."; w == "late" -> "YouTube did not answer."; w.isEmpty() -> "That did not work."; else -> "YouTube refused: $w" }
    private val hidden = HashSet<String>()

    fun watchLater(c: Card) = yt("wl", "id" to c.id) { say(if (it.optBoolean("ok")) "Saved to Watch later" else why(it.text("why"))) }
    /** YouTube's own feedback for a card that has it; without one, a video gets a dislike, as before. */
    fun notInterested(c: Card) {
        val take = { hidden.add(c.id); forget(c); stack.filterIsInstance<Page.Listing>().forEach { l -> l.cards = l.cards?.filter { it.id != c.id } } }
        val done = { r: JSONObject -> if (r.optBoolean("ok")) { take(); say("YouTube will show fewer like this") } else say(why(r.text("why"))) }
        if (c.hide.isNotEmpty()) yt("fb", "token" to c.hide, done = done) else yt("dislike", "id" to c.id, done = done)
    }
    /** What was pressed here counts before what a page says, which may have been drawn earlier. */
    private val followed = mutableStateMapOf<String, Boolean>()
    fun follows(channelId: String, said: Boolean?): Boolean? = followed[channelId] ?: said
    fun follow(channelId: String, name: String, on: Boolean) {
        if (!signedIn) { say("Sign in to YouTube to subscribe"); return }
        val was = followed[channelId]; followed[channelId] = on
        yt("sub", "id" to channelId, "on" to on) { r ->
            if (!r.optBoolean("ok")) { if (was == null) followed.remove(channelId) else followed[channelId] = was; say(why(r.text("why"))) }
            else if (!on) say("Unsubscribed from $name") { follow(channelId, name, true) }
        }
    }
    override fun channel(json: String) {
        val o = JSONObject(json); val p = loaded?.takeIf { it.feed == "channel" } ?: return
        if (if (p.channelId.isNotEmpty()) p.channelId == o.text("id") else Uri.decode(o.text("path")).startsWith(Uri.decode(p.path).substringBefore("/videos"), true)) p.said = o
    }
    fun hideChannel(c: Card) = yt("fb", "token" to c.hideChannel) { r -> if (r.optBoolean("ok")) { home = home.filter { it.channelId != c.channelId || c.channelId.isEmpty() }; say("YouTube will not recommend ${c.channel}") } else say(why(r.text("why"))) }

    var notes by mutableStateOf<List<Note>?>(null); private set
    var notesWhy by mutableStateOf(""); private set
    fun loadNotes() = yt("notes") { r -> Log.event("notes", "{\"ok\":${r.optBoolean("ok")},\"n\":${r.optJSONArray("notes")?.length() ?: -1}}"); if (r.optBoolean("ok")) { notes = r.optJSONArray("notes").objects().map(Note::of); notesWhy = "" } else { notesWhy = why(r.text("why")); if (notes == null) notes = emptyList() } }
    fun readNote(n: Note) { if (n.read) return; notes = notes?.map { if (it === n) it.copy(read = true) else it }; if (n.seen.isNotEmpty()) yt("noteRead", "token" to n.seen) { r -> if (!r.optBoolean("ok")) { say(why(r.text("why"))); notes = notes?.map { if (it.seen == n.seen) it.copy(read = false) else it } } } }
    /** Notifications put away. YouTube knows no archive, so it is ours, kept on this phone: the newest 500, by what they lead to and say. */
    var archived by mutableStateOf((data.meta("notesArchived") as? org.json.JSONArray)?.let { a -> (0 until a.length()).map { a.optString(it) }.toSet() } ?: emptySet()); private set
    private fun keepArchived(them: List<String>) { archived = them.toSet(); data.keep("notesArchived", org.json.JSONArray(them)) }
    fun archive(them: List<Note>) = keepArchived((them.map { it.mark } + archived).distinct().take(500))
    fun unarchive(n: Note) = keepArchived(archived.filter { it != n.mark })
    /** Notifications put away. YouTube knows no archive, so it is ours, kept on this phone: the newest 500, by what they lead to and say. */
    var archived by mutableStateOf((data.meta("notesArchived") as? org.json.JSONArray)?.let { a -> (0 until a.length()).map { a.optString(it) }.toSet() } ?: emptySet()); private set
    private fun keepArchived(them: List<String>) { archived = them.toSet(); data.keep("notesArchived", org.json.JSONArray(them)) }
    fun archive(them: List<Note>) = keepArchived((them.map { it.mark } + archived).distinct().take(500))
    fun unarchive(n: Note) = keepArchived(archived.filter { it != n.mark })
    fun removeNote(n: Note) { if (n.hide.isEmpty()) return; notes = notes?.filter { it !== n }; yt("fb", "token" to n.hide) { r -> if (!r.optBoolean("ok")) { say(why(r.text("why"))); loadNotes() } } }

    var signedIn by mutableStateOf(false)
    override fun signedIn() { sync(); watching = Playing(); opening = ""; short = null; shortThread = Talk(); notes = null; followed.clear(); if (page is Page.Listing) stack.clear(); signedIn = tube.signedIn; if (signedIn) say("Signed in to YouTube"); homeFresh = true; home = emptyList(); homeBusy = true; homeWait() }
    var signingIn by mutableStateOf(Tube.Who.SIGN_IN); private set
    fun signIn(who: Tube.Who) { offShorts(); signingIn = who; tube.signIn(who); sync() }

    // ---- recording ----
    private var toldAt = 0L
    override fun record(json: String) {
        if (data.flag("recordOff", false)) return
        scope.launch { if (data.record(json)) { val now = System.currentTimeMillis(); if (now - toldAt > 10_000) { toldAt = now; data.changed() } } }
    }

    // ---- settings ----
    val palettes: List<Palette> by lazy { readPalettes(act.assets.open("palettes.json").reader().readText()) }
    var style by mutableStateOf("liquid"); private set
    var palette by mutableStateOf(""); private set
    var follow by mutableStateOf(true); private set
    /** The phone itself is dark now. */
    var night by mutableStateOf(false)
    val settings = mutableStateMapOf<String, Boolean>()
    fun flag(key: String, otherwise: Boolean) = settings[key] ?: data.flag(key, otherwise)
    fun setFlag(key: String, on: Boolean) = keep(key, on)
    /** A setting the core wants written down, used from now on. */
    fun keep(key: String, value: Any) {
        data.keep(key, value)
        when (key) { "nativeLook" -> readLook(); "look" -> { readVideoLook(); tube.scripts() }; "device", "account" -> tube.scripts(); "pairedDevices" -> links.reread(); else -> if (value is Boolean) settings[key] = value }
    }
    /** The look and colours chosen in the web app that this one took the place of (its words: ui, theme). */
    private fun oldLook() {
        val old = data.meta("appearance") as? JSONObject ?: return
        val style = old.text("ui").takeIf { x -> LOOKS.any { it.id == x } } ?: "liquid"; val own = old.text("theme").takeIf { x -> palettes.any { it.id == x } }
        data.keep("nativeLook", json("style" to style, "palette" to own, "follow" to (own == null || old.optBoolean("follow"))))
    }
    fun readLook() { if (data.meta("nativeLook") == null) oldLook(); (data.meta("nativeLook") as? JSONObject)?.let { style = it.text("style").ifEmpty { "liquid" }; palette = it.text("palette"); follow = it.optBoolean("follow", palette.isEmpty()) } }

    /** The look of captions and the wanted quality, in the web app's words (core/look.ts). */
    var look by mutableStateOf(JSONObject()); private set
    fun look(tell: Boolean = true, change: JSONObject.() -> Unit) { look = JSONObject(look.toString()).apply(change); data.keep("look", look); tube.scripts(tell); settingsAt++ }
    fun readVideoLook() { look = data.meta("look") as? JSONObject ?: JSONObject() }
    override fun quality(level: String) = look { put("quality", level) }
    /** For the corner player, which stands outside our own screens. */
    var accent by mutableStateOf(androidx.compose.ui.graphics.Color.White); private set
    /** The colours, for the little of YouTube's own page that is ever seen (signing in, its messages). */
    fun wear(p: Palette, l: Look) {
        val t = json("bg" to p.bg.hex(), "surface" to p.surface.hex(), "raised" to p.raised.hex(), "fg" to p.fg.hex(), "muted" to p.muted.hex(), "accent" to p.accent.hex(), "accentFg" to p.accentInk.hex(), "line" to p.line.hex(), "dark" to p.dark)
        if (look.optJSONObject("theme")?.toString() != t.toString()) look(tell = false) { put("theme", t) } // a page that is playing is left alone
        act.bareColour(p); accent = p.accent
    }
}
