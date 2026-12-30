package app.turboviewer

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Outline
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewOutlineProvider
import android.view.Choreographer
import android.view.animation.PathInterpolator
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.webkit.ScriptHandler
import androidx.webkit.UserAgentMetadata
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.ByteArrayInputStream
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import org.json.JSONArray
import org.json.JSONObject

/** Where YouTube's own page is needed on screen. NONE: every screen is ours and covers it. */
enum class Place { NONE, WATCH, SHORTS, SIGNIN }

/** What YouTube's pages tell the app. Always on the screen's thread. */
interface TubeEvents {
    fun feed(page: String, json: String)
    fun watch(json: String)
    fun watchInfo(json: String)
    fun comments(json: String, short: Boolean)
    fun short(json: String)
    fun actDone(json: String)
    fun record(json: String)
    fun quality(level: String)
    /** The page's own player stopped being the thing on screen (YouTube went elsewhere by itself). */
    fun videoLeft()
    fun shortsLeft()
    /** YouTube moved to a page we have our own screen for. */
    fun own(path: String)
    fun signedIn()
    fun miniTapped(what: String)
    /** The little player was put in another corner, or a drag from a corner opened the video again. */
    fun cornerMoved()
    /** How far the video page is folded into its corner: 0 is the page, 1 the little player; below 0 it is pulled up a little. */
    fun folded(f: Float)
    fun shortsGlow(json: String)
    fun external(url: String)
    /** Whose page the list in the background is of: its name, its picture and whether it is followed. */
    fun channel(json: String)
}

/**
 * YouTube's desktop site, hidden: it signs in, plays and sends the lists; every screen is TurboViewer's own (owner, 24 Dec). Three pages so that nothing
 * disturbs anything: [main] holds Home and the video, [shorts] the Shorts, [feed] whatever list a screen asks for while a video plays.
 *
 * Only a video is ever seen of them, through the gap our screen leaves, in the corner player or in picture in picture. What is shown and where follows from
 * [place], [mini], [full] and [pip] alone: change them and [arrange] does the rest.
 */
@SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility")
class Tube(private val act: ComponentActivity, private val data: Data, private val root: FrameLayout, private val on: TubeEvents) {
    private val ui = Handler(Looper.getMainLooper())
    val main = WebView(act)
    val shorts = WebView(act)
    val feed = WebView(act)
    /** The box the main page sits in. While it is small or on its way, touches are not YouTube's. */
    private val host = object : FrameLayout(act) { override fun dispatchTouchEvent(e: MotionEvent) = place == Place.SIGNIN && super.dispatchTouchEvent(e) }
    /** What the Shorts page is seen through: it stays where it is while the Shorts go by under it. */
    private val pane = FrameLayout(act)
    private val paths = HashMap<WebView, String>()
    private val urls = HashMap<WebView, String>()
    private val density get() = act.resources.displayMetrics.density

    var place = Place.NONE; private set
    var mini = false; private set
    /** A video that gave way to the Shorts, where it was, and whether it played: the core says what becomes of it when they are left. */
    private var parked = false; private var was = "none"; private var played = false
    /** The corner the little player sits in: 0 and 1 at the top, 2 and 3 at the bottom, odd ones on the right. */
    var corner = Prefs.sp(act).getInt("corner", 3).coerceIn(0, 3); private set
    var full = false; private set
    var pip = false; private set
    var playing = false; private set
    /** The size of the video in each page, 0 until it is known: a Short's must not be taken for the next video's. */
    private val sizes = HashMap<WebView, IntArray>()
    private val size get() = sizes[if (place == Place.SHORTS) shorts else main]
    val videoW get() = size?.get(0) ?: 0
    val videoH get() = size?.get(1) ?: 0
    /** Room the screen keeps: the clock at the top, and at the bottom the bar the corner player sits above. In pixels. */
    var top = 0; set(v) { if (field != v) { field = v; arrange() } }
    var bottom = 0; set(v) { if (field != v) { field = v; arrange() } }
    /** How tall our video screen lays the player, in pixels. */
    var high = 0; set(v) { if (field != v) { field = v; if (fold < 1f) put() } }
    private var homeSeen = false
    private var signingIn = false
    private var preloading = false
    private var readyAt = 0L
    private var alone: Boolean? = null
    private var phoneAgent = ""
    private var phoneMeta: UserAgentMetadata? = null
    private val handlers = ArrayList<ScriptHandler>()

    init {
        root.addView(feed, FrameLayout.LayoutParams(-1, -1))
        shorts.visibility = View.GONE
        pane.addView(shorts, FrameLayout.LayoutParams(-1, -1))
        root.addView(pane, FrameLayout.LayoutParams(-1, -1)); pane.outlineProvider = null
        host.addView(main, FrameLayout.LayoutParams(-1, -1))
        root.addView(host, FrameLayout.LayoutParams(-1, -1))
        // the Shorts and the list page lie behind everything: whatever our screen uncovers while it moves is black, never one of them
        root.addView(View(act).apply { setBackgroundColor(Color.BLACK); translationZ = -0.5f; outlineProvider = null }, FrameLayout.LayoutParams(-1, -1))
        host.outlineAmbientShadowColor = Color.TRANSPARENT; host.outlineSpotShadowColor = Color.TRANSPARENT
        for (v in listOf(main, shorts, feed)) v.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        feed.translationZ = -2f; pane.translationZ = -1f
        for (v in listOf(main, shorts, feed)) setUp(v)
        feed.settings.mediaPlaybackRequiresUserGesture = true
        scripts()
        root.addOnLayoutChangeListener { _, l, t, r, b, l0, t0, r0, b0 -> if (r - l != r0 - l0 || b - t != b0 - t0) ui.post(::arrange) }
        AdBlock.ready = Runnable { ui.post { if (AdBlock.enabled(act)) AdBlock.hidingScript(main.url ?: "")?.let(main::js) } }
        main.loadUrl(HOME)
        // the Shorts wait ready behind everything, paused, so the first one is there at once: as soon as Home is in, or after three seconds
        preload(3000)
    }
    private fun bare(v: WebView) = urls[v].isNullOrEmpty() || urls[v]!!.startsWith("about:")
    private fun preload(after: Long) = ui.postDelayed({ if (place != Place.SHORTS && bare(shorts) && !act.isDestroyed) { preloading = true; readyAt = 0; arrange(); shorts.visibility = View.VISIBLE; shorts.loadUrl("$BASE/shorts"); Log.event("shorts-preload", "true") } }, after)

    // ---- asking for things ----

    private fun path(v: WebView): String = paths[v]?.ifEmpty { null } ?: Uri.parse(urls[v] ?: "").path ?: ""
    private fun go(v: WebView, path: String) {
        v.js("window.__tvHold=false")
        if (bare(v)) v.loadUrl(BASE + path)
        else v.js("window.__tvGo?__tvGo(${path.q()}):location.assign(${path.q()})")
    }

    fun openVideo(path: String) {
        leaveShorts(); endSignIn()
        if (place != Place.WATCH) fresh = true // our screen brings the picture of it along
        place = Place.WATCH; parked = false; mini = false; full = false
        go(main, path); arrange(); foldTo(0f)
    }

    /** "/shorts" carries on with the Short that was there. They come in from the right when `side` is 1, from the left when it is -1. `playing`: a video is playing that they take the place of. */
    fun openShorts(path: String, side: Int = 0, playing: Boolean = false) {
        if (main.isShown) pause(main)
        if (place != Place.SHORTS) { was = if (place == Place.WATCH) "page" else if (mini) "corner" else "none"; parked = was != "none"; played = playing }
        preloading = false; shorts.js("window.__tvPreload=false")
        place = Place.SHORTS; mini = false; full = false; foldNow(1f)
        shorts.animate().cancel(); shorts.translationY = 0f; shorts.alpha = 1f
        arrange()
        if (side != 0) { shorts.translationX = side * root.width / 5f; shorts.animate().translationX(0f).setDuration(260).setInterpolator(PathInterpolator(.2f, .8f, .2f, 1f)).start() } else shorts.translationX = 0f
        if (path == "/shorts" && path(shorts).startsWith("/shorts")) shorts.js("window.__tvHold=false;window.__tvShortsCmd&&__tvShortsCmd('{\"a\":\"play\"}')")
        else go(shorts, path)
        shorts.js("window.dispatchEvent(new Event('resize'))")
        ui.removeCallbacks(shortsSeen); ui.postDelayed(shortsSeen, 4000)
    }

    /** Back to our own screens. A playing video goes to the corner when `keep`, else it stops. `back`: by going back, which from Shorts leads to the video they covered. */
    fun leave(keep: Boolean, back: Boolean = false) {
        if (place == Place.SHORTS) {
            leaveShorts(); endSignIn()
            val r = JSONObject(Rust.core("rule.afterShorts", json("was" to was, "playing" to played, "back" to back).toString()))
            parked = false; was = "none"; mini = r.optString("at") == "corner"
            if (r.optString("at") == "page") { place = Place.WATCH; fresh = false; foldNow(0f) } else foldNow(1f)
            arrange()
            // a page that was not on screen is let play only once it is again
            if (r.optBoolean("play")) { main.js("window.__tvHold=false"); ui.postDelayed({ if (place == Place.WATCH || mini) watchCmd(json("a" to "play")) }, 60) }
            return
        }
        else if (place == Place.WATCH) { if (keep) { mini = true } else { pause(main); mini = false } }
        val wide = full
        endSignIn(); place = Place.NONE; if (wide) { full = false; main.js("window.__tvFull&&__tvFull(false)") }
        if (mini && !wide) foldTo(1f) else foldNow(1f)
        arrange()
    }
    fun expand() { if (mini) { mini = false; fresh = false; place = Place.WATCH; arrange(); foldTo(0f) } }
    fun closeMini() { if (!mini && !parked) return; foldNow(1f); mini = false; parked = false; pause(main); main.js("window.__tvGo?__tvGo('/'):location.assign('/')"); arrange() }
    fun fullScreen(wide: Boolean) { if (full != wide) { full = wide; foldNow(0f); pull = 0f; settle(); main.js("window.__tvFull&&__tvFull($wide)"); arrange() } }

    /** Nothing in the hidden Shorts page may play until it is shown again (native.js stops any play while `__tvPreload` is on). */
    private fun leaveShorts() { if (place == Place.SHORTS) { pause(shorts); shorts.js("window.__tvHold=true;window.__tvPreload=true"); place = Place.NONE; playing = false } }
    fun pause(v: WebView) = v.js("(function(){var any=false;window.__tvPlayPauseAt=Date.now();document.querySelectorAll('video').forEach(function(v){if(!v.paused){v.pause();any=true;}});if(any)window.__tvHold=true;})()")
    fun pauseAll() { pause(main); pause(shorts) }

    fun watchCmd(o: JSONObject) = main.js("window.__tvWatchCmd&&__tvWatchCmd(${o.toString().q()})")
    fun shortsCmd(o: JSONObject) {
        android.util.Log.i("TurboViewer", "shorts: ${o.optString("a")}")
        shorts.js("window.__tvShortsCmd&&__tvShortsCmd(${o.toString().q()})")
    }
    /** The buttons of picture in picture. */
    fun pipCmd(what: String) {
        val v = if (place == Place.SHORTS) shorts else main
        when (what) { "prev" -> v.js("window.__tvShortsStep&&__tvShortsStep(-1)"); "next" -> v.js("window.__tvShortsStep&&__tvShortsStep(1)"); else -> v.js("window.__tvPlayPause&&__tvPlayPause()") }
    }
    /** Something signed that YouTube's page does for us (yt-acts.ts, which checks it). */
    fun ytAct(o: JSONObject, tries: Int = 0) {
        val v = if (urls[main].orEmpty().startsWith(BASE)) main else feed
        if (v === feed && !urls[feed].orEmpty().startsWith(BASE)) load(HOME)
        // a page that is still loading knows neither us nor its own keys yet: the ask waits for it
        v.evaluateJavascript("(function(){try{if(!window.__tvStarted||!window.ytcfg||!ytcfg.get('INNERTUBE_CONTEXT'))return 0}catch(e){return 0}document.dispatchEvent(new CustomEvent('tv-act',{detail:${o.toString().q()}}));return 1})()") { got ->
            if (got != "1") { if (tries < 30 && !act.isDestroyed) ui.postDelayed({ ytAct(o, tries + 1) }, 500) else Log.event("act-page-not-ready", o.optString("a").q()) }
        }
    }

    // ---- lists ----

    private val feedIdle = Runnable { urls[feed] = ""; feed.loadUrl("about:blank") } // a desktop page holds about 100 MB
    private fun load(url: String) { ui.removeCallbacks(feedIdle); ui.postDelayed(feedIdle, 10 * 60_000L); feed.loadUrl(url) }
    /** One of YouTube's lists; its cards come back as [TubeEvents.feed]. */
    fun list(path: String) = load(BASE + path)
    fun listMore() = feed.js("window.__tvFeedMore&&window.__tvFeedMore()")
    private val homeIsMain get() = place == Place.NONE && !mini && path(main).let { it == "/" || it.isEmpty() }
    fun homeMore() { if (homeIsMain) main.js("window.__tvFeedMore&&window.__tvFeedMore()") else if (urls[feed].orEmpty() == HOME) listMore() else load(HOME) }
    fun homeAgain() { if (place == Place.NONE && !mini) main.loadUrl(HOME) else load(HOME) }

    // ---- signing in ----

    enum class Who { SIGN_IN, ACCOUNT, /** a brand account, or another channel of the same account: YouTube's own page for it */ CHANNEL }
    fun signIn(who: Who) {
        leaveShorts(); pause(main); mini = false; parked = false; full = false; foldNow(1f); place = Place.SIGNIN; signingIn = true
        agent(main, who == Who.CHANNEL) // Google's sign-in is known to work as the phone's browser
        main.loadUrl(if (who == Who.CHANNEL) "$BASE/channel_switcher" else "https://accounts.google.com/${if (who == Who.ACCOUNT) "AccountChooser" else "ServiceLogin"}?service=youtube&continue=" + Uri.encode("https://m.youtube.com/"))
        arrange()
    }
    /** Someone else may be watching now: every page starts anew. */
    private fun signInDone() {
        signingIn = false; agent(main, true); place = Place.NONE
        for (v in listOf(shorts, feed)) { urls[v] = ""; paths[v] = ""; v.loadUrl("about:blank") }
        ui.post { main.loadUrl(HOME); arrange(); on.signedIn() }
        preload(5000)
    }
    private fun endSignIn() { if (signingIn) { signingIn = false; agent(main, true); main.loadUrl(HOME) } }
    val signedIn: Boolean get() = CookieManager.getInstance().getCookie(BASE).orEmpty().let { "SAPISID=" in it || "__Secure-3PAPISID=" in it }

    fun ads(blocked: Boolean) { AdBlock.setEnabled(act, blocked); if (blocked) AdBlock.ensure(act.applicationContext); main.reload(); shorts.reload() }

    // ---- where everything is ----

    fun enterPip(now: Boolean) {
        pip = now
        val v = if (place == Place.SHORTS) shorts else main
        v.js("window.__tvPip&&__tvPip($now)")
        settle(); arrange()
    }

    private fun View.at(x: Int, y: Int, w: Int, h: Int) {
        val p = layoutParams as FrameLayout.LayoutParams
        if (p.width == w && p.height == h && p.leftMargin == x && p.topMargin == y) return
        layoutParams = FrameLayout.LayoutParams(w, h).apply { leftMargin = x; topMargin = y }
    }
    private fun View.zoom(k: Float) { pivotX = 0f; pivotY = 0f; scaleX = k; scaleY = k }
    private fun settle() { host.animate().cancel(); host.translationX = 0f; host.translationY = 0f; host.scaleX = 1f; host.scaleY = 1f }

    /** The corner player: left, top, width and height. */
    private fun corner(w: Int, h: Int): FloatArray {
        val b = Policy.miniBox(w, h, (12 * density).roundToInt())
        return floatArrayOf((if (corner % 2 == 1) w - b[2] - b[4] else b[4]).toFloat(), (if (corner >= 2) h - bottom - b[3] - b[4] else top + (BAR * density).roundToInt() + b[4]).toFloat(), b[2].toFloat(), b[3].toFloat())
    }

    fun arrange() {
        val w = root.width; val h = root.height
        if (w <= 0 || h <= 0) return
        val small = pip && place != Place.SHORTS
        // the main page
        main.visibility = if (place == Place.WATCH || place == Place.SIGNIN || mini || !homeSeen) View.VISIBLE else View.INVISIBLE // YouTube holds back Home for a page that was never visible
        when {
            small -> { settle(); host.at(0, 0, w, h); fit(main, w, h) }
            full -> { settle(); host.at(0, 0, w, h); main.zoom(1f); main.at(0, 0, w, h); host.translationY = pull }
            place == Place.SIGNIN -> { settle(); val bar = top + (56 * density).roundToInt(); host.at(0, bar, w, h - bar); main.zoom(1f); main.at(0, 0, w, h - bar) }
            // always as tall as an upright phone: YouTube takes a wide page for "full screen, please". The same size in the corner, only drawn smaller (put)
            else -> { val tall = max(h - top, (w * 1.1f).roundToInt()); host.at(0, top, w, max(1, tall)); main.zoom(1f); main.at(0, 0, w, tall) }
        }
        // YouTube's own words and buttons are never read out, except while signing in
        main.importantForAccessibility = if (place == Place.SIGNIN) View.IMPORTANT_FOR_ACCESSIBILITY_YES else View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        put()
        // the Shorts page
        shorts.visibility = if (place == Place.SHORTS || preloading) View.VISIBLE else View.GONE
        pane.translationZ = if (place == Place.SHORTS) 1f else -1f
        if (pip && place == Place.SHORTS) { shorts.translationY = 0f; pane.at(0, 0, w, h); pane.zoom(1f); pane.translationY = 0f; fit(shorts, w, h) }
        else { val (y, high) = stand(w, h, top, bottom); pane.at(0, y, w, high); shorts.zoom(1f); shorts.at(0, 0, w, high); shrink(shrunk, lifted) }
        host.alpha = if (place == Place.SHORTS) 0f else 1f
        only()
    }

    /** Only the player of YouTube's page, at its top, while our screen (or the corner) shows the video. */
    private fun only() { val a = !pip && !full && (mini || parked || place == Place.WATCH); if (a != alone) { alone = a; main.js("window.__tvMini&&__tvMini($a)") } }

    /** Picture in picture: the page keeps the phone's width and an upright shape and is drawn small, or YouTube stops the video. */
    private fun fit(v: WebView, w: Int, h: Int) {
        val wide = max(w, act.windowManager.maximumWindowMetricsCompat(act)); val ar = h / w.toFloat()
        v.js("window.__tvPipAr&&__tvPipAr($ar)")
        v.at(0, 0, wide, max((wide * ar).roundToInt(), (wide * 1.1f).roundToInt())); v.zoom(w / wide.toFloat())
    }

    // ---- between the video page and its corner: one value, moved by the finger or by a spring ----

    /** 0: the video page, 1: the corner. */
    var fold = 1f; private set
    /** A video that is only just being opened is not there to be shown yet: our screen has its picture. */
    private var fresh = false
    /** The finger holds it. */
    private var held = false
    /** In full screen, how far the video is pulled down; in the corner, how far the player is dragged about. */
    private var pull = 0f; private var dx = 0f; private var dy = 0f
    /** The other side of the app is open: nothing of YouTube's shows. */
    var aside = false; set(v) { if (field != v) { field = v; if (v) pauseAll(); put() } }
    private val spring = Springy({ fold = it; put(); on.folded(it) }) { ui.removeCallbacks(lower); ui.postDelayed(lower, 60) }
    private val slide = Springy({ val k = it; dx = slideX * k; dy = slideY * k; put() }) {}
    private var slideX = 0f; private var slideY = 0f
    /** Our screen's pages have to be out of the gap before the video goes back under it. */
    private val lower = Runnable { fresh = false; put() }

    private val still get() = !android.animation.ValueAnimator.areAnimatorsEnabled()
    private fun foldNow(f: Float) { spring.stop(); slide.stop(); dx = 0f; dy = 0f; held = false; fold = f; put(); on.folded(f) }
    private fun foldTo(f: Float, speed: Float = 0f) { held = false; if (spring.running && spring.to == f && speed == 0f) return; if (still || f == fold) { foldNow(f); lower.run() } else spring.go(fold, f, speed) }

    /** Where the video and the page under it are for `f`: left, top, scale. Our screen is moved by the same numbers (ui/Watch.kt), so they never part. */
    fun folding(f: Float): FloatArray {
        val w = root.width; val c = corner(max(1, w), max(1, root.height))
        if (f <= 0f) return floatArrayOf(0f, top + f * travel() * 0.35f, 1f)
        return floatArrayOf(c[0] * f, top + (c[1] - top) * f, 1f + (c[2] / max(1, w) - 1f) * f)
    }
    /** How far the finger goes for the whole way. */
    private fun travel(): Float { val far = corner(max(1, root.width), max(1, root.height))[1] - top; return if (corner >= 2) max(1f, far) else root.height * 0.55f }

    private fun put() {
        val w = root.width; if (w <= 0) return
        val video = place == Place.WATCH || mini
        val small = mini && !pip && !aside && place != Place.SHORTS
        cornerKeys.visibility = if (small) View.VISIBLE else View.GONE
        if (pip || full || place == Place.SIGNIN || !video) { host.clipToOutline = false; host.outlineProvider = null; host.translationZ = if (place == Place.SIGNIN) OVER else 0f; if (full && !pip) host.translationY = pull; return }
        val up = !fresh && !aside && (fold > 0f || spring.running || held)
        val a = folding(fold); val k = a[2]
        host.pivotX = 0f; host.pivotY = 0f; host.scaleX = k; host.scaleY = k
        host.translationX = a[0] + dx; host.translationY = a[1] - top + dy
        host.translationZ = if (up) OVER else 0f
        val f = fold.coerceIn(0f, 1f); val c = corner(w, root.height)
        val tall = (if (high > 0) high else (w * 9 / 16)).let { it + (w * 9 / 16f - it) * f }; val round = CORNER * density * f / k
        host.clipToOutline = up
        host.outlineProvider = if (!up) null else object : ViewOutlineProvider() { override fun getOutline(v: View, o: Outline) = o.setRoundRect(0, 0, w, tall.roundToInt(), round) }
        if (small) {
            cornerKeys.at(0, 0, c[2].roundToInt(), c[3].roundToInt())
            cornerKeys.pivotX = 0f; cornerKeys.pivotY = 0f; val z = w * k / c[2]; cornerKeys.scaleX = z; cornerKeys.scaleY = z
            cornerKeys.translationX = host.translationX; cornerKeys.translationY = a[1] + dy
            cornerKeys.alpha = ((fold - 0.8f) * 5f).coerceIn(0f, 1f)
        }
    }

    /** The finger on the video page: `y` pixels down from where it was put on the video. */
    fun hold() { spring.stop(); ui.removeCallbacks(lower); fresh = false; held = true; from = fold }
    private var from = 0f
    fun drag(y: Float) {
        if (full) { pull = max(0f, y); put(); return }
        fold = (from + y / travel()).coerceIn(-1f, 1f); put(); on.folded(fold)
    }
    /** Let go at `speed` pixels a second. True when it goes to the corner. */
    fun let(speed: Float): Boolean {
        held = false
        if (full) { val out = pull > root.height * 0.2f || speed > 1400; if (!out) { pull = 0f; host.animate().translationY(0f).setDuration(180).start() }; return out }
        val to = if (speed > 900) 1f else if (speed < -900) 0f else if (fold > 0.3f) 1f else 0f
        foldTo(to, speed / travel()); return to == 1f
    }

    /** The corner's buttons, a view of its own over the video (ui/Corner.kt). */
    val cornerKeys: FrameLayout = object : FrameLayout(act) {
        private var x0 = 0f; private var y0 = 0f; private var dragging = false; private var speed: VelocityTracker? = null
        /** Caught on its way to the corner: the finger goes on folding it. */
        private var caught = false
        // the player moves under the finger, so only the place on the screen counts
        private fun track(e: MotionEvent) { val s = MotionEvent.obtain(e); s.setLocation(e.rawX, e.rawY); (speed ?: VelocityTracker.obtain().also { speed = it }).addMovement(s); s.recycle() }
        override fun onInterceptTouchEvent(e: MotionEvent): Boolean {
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { x0 = e.rawX; y0 = e.rawY; dragging = false; speed?.clear(); track(e); caught = spring.running && fold < 0.9f; if (caught) { hold(); dragging = true } }
                MotionEvent.ACTION_MOVE -> { track(e); val slop = ViewConfiguration.get(act).scaledTouchSlop; if (!dragging && (abs(e.rawX - x0) > slop || abs(e.rawY - y0) > slop)) { dragging = true; slide.stop(); x0 = e.rawX - dx; y0 = e.rawY - dy } }
            }
            return dragging
        }
        @SuppressLint("ClickableViewAccessibility")
        override fun onTouchEvent(e: MotionEvent): Boolean {
            if (!dragging) return super.onTouchEvent(e)
            track(e)
            when (e.actionMasked) {
                MotionEvent.ACTION_MOVE -> if (caught) this@Tube.drag(e.rawY - y0) else { dx = e.rawX - x0; dy = e.rawY - y0; put() }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    dragging = false; val s = speed; speed = null; s?.computeCurrentVelocity(1000); val vx = s?.xVelocity ?: 0f; val vy = s?.yVelocity ?: 0f; s?.recycle()
                    if (!caught) dropped(vx, vy) else if (!let(vy)) { mini = false; place = Place.WATCH; arrange(); on.cornerMoved() }
                }
            }
            return true
        }
    }
    init { cornerKeys.visibility = View.GONE; cornerKeys.translationZ = OVER + 1; cornerKeys.outlineProvider = null; root.addView(cornerKeys, FrameLayout.LayoutParams(1, 1)) }
    /** Let go: it goes to the corner it was thrown at. */
    private fun dropped(vx: Float, vy: Float) {
        val was = corner(root.width, root.height)
        val x = was[0] + dx + was[2] / 2f + vx * 0.12f; val y = was[1] + dy + was[3] / 2f + vy * 0.12f
        corner = (if (x > root.width / 2f) 1 else 0) + (if (y > (root.height + top - bottom) / 2f) 2 else 0)
        Prefs.sp(act).edit().putInt("corner", corner).apply()
        val now = corner(root.width, root.height)
        slideX = was[0] + dx - now[0]; slideY = was[1] + dy - now[1]; dx = slideX; dy = slideY
        if (still) { dx = 0f; dy = 0f; put() } else slide.go(1f, 0f, 0f)
        on.cornerMoved()
    }

    /** The finger, or what comes after it, moving the Short: it goes along with our screen. */
    private var shrunk = 1f; private var lifted = 0f
    /** The Short makes room for a panel: drawn `k` times as big, `y` pixels from its place. */
    fun shrink(k: Float, y: Float) { shrunk = k; lifted = y; if (pip) return; pane.pivotX = root.width / 2f; pane.pivotY = 0f; pane.scaleX = k; pane.scaleY = k; pane.translationY = y }
    fun moveShort(y: Float) { shorts.animate().cancel(); shorts.translationX = 0f; shorts.translationY = y }

    private val shortsSeen = Runnable {
        if (place != Place.SHORTS) return@Runnable
        shorts.evaluateJavascript("(function(){var v=document.querySelector('#shorts-player video'),q=v&&v.getVideoPlaybackQuality?v.getVideoPlaybackQuality():{},r=v?v.getBoundingClientRect():{};return {cls:document.documentElement.className,rs:v?v.readyState:-1,paused:v?v.paused:true,frames:q.totalVideoFrames,x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)}})()") { got -> Log.event("shorts-seen", got ?: "null") }
    }

    // ---- the pages themselves ----

    private fun agent(v: WebView, desk: Boolean) {
        val s = v.settings; val meta = WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA)
        if (phoneAgent.isEmpty()) { phoneAgent = Policy.browserUserAgent(s.userAgentString); if (meta) phoneMeta = WebSettingsCompat.getUserAgentMetadata(s) }
        s.userAgentString = if (desk) Policy.desktopUserAgent(phoneAgent) else phoneAgent
        phoneMeta?.let { WebSettingsCompat.setUserAgentMetadata(s, if (desk) UserAgentMetadata.Builder(it).setMobile(false).setPlatform("Linux").setPlatformVersion("").setModel("").build() else it) }
    }

    private fun setUp(v: WebView) {
        v.settings.apply {
            javaScriptEnabled = true; domStorageEnabled = true; mediaPlaybackRequiresUserGesture = false
            setSupportMultipleWindows(true); javaScriptCanOpenWindowsAutomatically = false
            allowFileAccess = false; allowContentAccess = false; mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        agent(v, true)
        CookieManager.getInstance().apply { setAcceptCookie(true); setAcceptThirdPartyCookies(v, true) }
        v.setBackgroundColor(Color.BLACK)
        v.isVerticalScrollBarEnabled = false
        v.addJavascriptInterface(Bridge(v), "TVBridge")
        v.webViewClient = Client()
        v.webChromeClient = object : WebChromeClient() {
            // a popup (sign-in uses them) is followed in the same page
            override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, result: android.os.Message): Boolean {
                val t = WebView(act)
                fun follow(url: String) { if (url != "about:blank") { if (!route(url)) main.loadUrl(url); ui.post { t.destroy() } } }
                t.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(w: WebView, r: WebResourceRequest): Boolean { follow(r.url.toString()); return true }
                    override fun onPageStarted(w: WebView, url: String, icon: Bitmap?) { w.stopLoading(); follow(url) }
                }
                (result.obj as WebView.WebViewTransport).webView = t; result.sendToTarget()
                return true
            }
            // until a video has a picture, a web view draws one of its own: a grey screen with a round black play button
            override fun getDefaultVideoPoster(): Bitmap = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.BLACK) }
            // the whole screen is ours to give (fullScreen)
            override fun onShowCustomView(view: View, callback: CustomViewCallback) = callback.onCustomViewHidden()
        }
    }

    /** What a link in YouTube's page does; true when the page must not follow it itself. */
    private fun route(link: String): Boolean {
        val u = Uri.parse(Policy.fromIntentUrl(link) ?: link)
        if (u.scheme != "http" && u.scheme != "https") return true // other apps' links are dropped
        if (Policy.allowedHost(u.host)) { if (link.startsWith("intent:")) ui.post { main.loadUrl(u.toString()) }; return link.startsWith("intent:") }
        ui.post { on.external(u.toString()) }; return true
    }

    private val nothing get() = WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
    @Volatile private var showingRaw = false

    private inner class Client : WebViewClient() {
        private var failures = 0
        override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = route(r.url.toString())
        override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
            val url = r.url.toString(); val accept = r.requestHeaders?.get("Accept")
            if (AdBlock.enabled(act) && AdBlock.shouldBlock(url, HOME, r.isForMainFrame, accept)) return nothing
            // its pictures and fonts are never seen, except on Google's sign-in
            return if (!r.isForMainFrame && !(showingRaw && v === main) && Policy.unusedOnCoveredPage(url, accept)) nothing else null
        }
        override fun onPageStarted(v: WebView, url: String?, icon: Bitmap?) {
            urls[v] = url ?: ""; paths[v] = ""
            if (v === main) {
                alone = null; showingRaw = Policy.pageKind(url) == "signin"
                if (signingIn && Policy.pageKind(url).let { it != "signin" && it.isNotEmpty() }) signInDone()
                only()
            }
            if (v === shorts && preloading) v.js("window.__tvPreload=true;window.__tvHold=true")
            if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) v.js(pageScript)
        }
        override fun onReceivedError(v: WebView, r: WebResourceRequest, e: WebResourceError) {
            if (!r.isForMainFrame || e.errorCode == ERROR_UNSUPPORTED_SCHEME) return
            val url = r.url.toString()
            v.js("document.documentElement.innerHTML='<body style=\"background:#000\"></body>'") // never the browser's own error page
            Log.event("page-failed", "${e.errorCode}")
            ui.postDelayed({ if (!act.isDestroyed && url == v.url) v.loadUrl(url) }, min(20_000L, 2000L shl min(4, failures++)))
        }
        override fun onPageFinished(v: WebView, url: String?) {
            if (v.title?.contains("YouTube") == true) failures = 0
            v.js("window.__tvOwnShorts&&__tvOwnShorts(true)")
            if (AdBlock.enabled(act)) AdBlock.hidingScript(url ?: "")?.let(v::js)
            if (v === main) { alone = null; only(); if (full) v.js("window.__tvFull&&__tvFull(true)") }
        }
    }

    private var pageScript = ""
    /** The scripts YouTube's pages get before their own. Again after a change of the look, the device's name or the profile; without `tell`, from the next page on. */
    fun scripts(tell: Boolean = true) {
        val look = (data.meta("look") as? JSONObject)?.toString() ?: "null"
        val vars = "window.__TV_DEVICE=${data.words("device", "This phone").q()};window.__TV_ACCOUNT=${data.words("account").q()};window.__TV_LOOK=$look;window.__TV_RECIPE=null;window.__TV_OWN_SHORTS=true;window.__TV_OWN_WATCH=true;window.__TV_APPEARANCE='';"
        // only in the page itself: a signed-in page keeps hidden frames of its own (accounts.youtube.com/RotateCookiesPage), which told the app that YouTube had gone there
        pageScript = "if(window===window.top){" + vars + "\n" + listOf("adblock", "meta", "native", "content-android").joinToString("\n") { act.assets.open("web/$it.js").reader().readText() } + "\n}"
        handlers.forEach { it.remove() }; handlers.clear()
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) for (v in listOf(main, shorts, feed)) handlers += WebViewCompat.addDocumentStartJavaScript(v, pageScript, setOf("https://*.youtube.com"))
        if (tell) for (v in listOf(main, shorts)) v.js("$vars;window.__tvLook&&__tvLook(window.__TV_LOOK)")
    }

    fun destroy() { ui.removeCallbacksAndMessages(null); for (v in listOf(main, shorts, feed)) v.destroy() }

    /** What YouTube's page may call. It can add a watch and describe what it shows; it can read nothing. */
    private inner class Bridge(private val owner: WebView) {
        private fun ui(json: String?, most: Int, f: (String) -> Unit) { if (json != null && json.length <= most) ui.post { f(json) } }
        private val showing get() = if (owner === main) place == Place.WATCH || mini else owner === shorts && place == Place.SHORTS

        @JavascriptInterface fun post(json: String?) = ui(json, 20_000, on::record)
        @JavascriptInterface fun event(json: String?) { if (json != null && json.length < 600) Log.raw(json) }
        @JavascriptInterface fun probe(json: String?) {}
        @JavascriptInterface fun setQuality(q: String?) { if (q != null && q.matches(Regex("auto|hd2160|hd1440|hd1080|hd720|large|medium|small|tiny"))) ui.post { on.quality(q) } }
        @JavascriptInterface fun feed(page: String?, json: String?) = ui(json, 1_000_000) {
            if (page == null || !page.matches(Regex("home|subscriptions|search|channel|watch|playlist|history|playlists"))) return@ui
            if (page == "home" && owner === main && !homeSeen) { homeSeen = true; arrange(); preload(400) }
            if (page != "watch" || owner === main) on.feed(page, it)
        }
        @JavascriptInterface fun watch(json: String?) = ui(json, 4000) { if (owner === main && showing) on.watch(it) }
        @JavascriptInterface fun watchInfo(json: String?) = ui(json, 20_000) { if (owner === main && showing) on.watchInfo(it) }
        @JavascriptInterface fun watchComments(json: String?) = ui(json, 400_000) { if (owner === main) on.comments(it, false) }
        @JavascriptInterface fun shortsComments(json: String?) = ui(json, 400_000) { if (owner === shorts) on.comments(it, true) }
        @JavascriptInterface fun shortsGlow(json: String?) = ui(json, 8000) { if (owner === shorts && (showing || preloading)) on.shortsGlow(it) }
        @JavascriptInterface fun shorts(json: String?) = ui(json, 8000) { 
            if (owner !== shorts) return@ui
            if (preloading && readyAt == 0L && JSONObject(it).optDouble("d", 0.0) > 0) { readyAt = SystemClock.elapsedRealtime(); Log.event("shorts-ready", "true") }
            if (showing || preloading) on.short(it)
        }
        @JavascriptInterface fun channel(json: String?) = ui(json, 2000) { if (owner === feed) on.channel(it) }
        @JavascriptInterface fun actDone(json: String?) = ui(json, 2_000_000, on::actDone)
        @JavascriptInterface fun mini(what: String?) = ui(what, 12) { if (showing) on.miniTapped(it) }
        @JavascriptInterface fun playback(now: Boolean, w: Int, h: Int) { ui.post { sizes[owner] = intArrayOf(w, h); if (showing) { playing = now; (act as? MainActivity)?.pipChanged() } } }
        @JavascriptInterface fun nav(path: String?) = ui(path, 200) { p ->
            if (!p.startsWith("/")) return@ui
            if (owner === main && signingIn) { if (Policy.pageKind(BASE + p) != "signin" && Policy.pageKind(urls[main]) == "signin") signInDone(); return@ui }
            val was = paths[owner].orEmpty(); paths[owner] = p
            when {
                owner === shorts -> if (p == "/" || p.isEmpty()) { if (shorts.canGoBack()) shorts.goBack() else { urls[shorts] = ""; if (place == Place.SHORTS) on.shortsLeft() } }
                owner === main && was.startsWith("/watch") && !p.startsWith("/watch") && (mini || parked || place == Place.WATCH) -> {
                    Log.event("yt-page", Policy.pageKind(BASE + p).q())
                    if (Policy.pageKind(BASE + p) == "list" && place == Place.WATCH) on.own(p) else on.videoLeft()
                }
            }
        }
    }

    companion object { const val BASE = "https://www.youtube.com"; const val HOME = "$BASE/"; private const val OVER = 40f; /** the search bar, which the corner player stays clear of (dp) */ const val BAR = 62; /** how round the corner player is (dp) */ const val CORNER = 14f; /** where our own screens are */ const val SCREENS = 20f
        /** Where a Short stands between the clock (`top`) and the dock (`low`): as tall as its width asks for, nearer the dock when there is room left. Its top and its height. */
        fun stand(w: Int, h: Int, top: Int, low: Int): IntArray { val room = max(1, h - top - low); val high = min(room, (w * 16f / 9).roundToInt()).coerceAtLeast(1); return intArrayOf(top + ((room - high) * 0.75f).roundToInt(), high) }
    }
}

/** A spring that starts from the finger's own speed and can be taken over at any moment. */
class Springy(private val set: (Float) -> Unit, private val done: () -> Unit) : Choreographer.FrameCallback {
    var running = false; private set
    var to = 0f; private set
    private var x = 0f; private var v = 0f; private var last = 0L
    fun go(from: Float, to: Float, speed: Float) { x = from; v = speed.coerceIn(-12f, 12f); this.to = to; last = 0; if (!running) { running = true; Choreographer.getInstance().postFrameCallback(this) } }
    fun stop() { if (running) { running = false; Choreographer.getInstance().removeFrameCallback(this) } }
    override fun doFrame(now: Long) {
        if (!running) return
        var left = if (last == 0L) 1 / 60f else ((now - last) / 1e9f).coerceIn(0f, 0.05f); last = now
        while (left > 0f) { val dt = min(left, 0.004f); v += (STIFF * (to - x) - DAMP * v) * dt; x += v * dt; left -= dt }
        if (abs(x - to) < 0.0008f && abs(v) < 0.02f) { running = false; x = to; set(x); done() } else { Choreographer.getInstance().postFrameCallback(this); set(x) }
    }
    private companion object { const val STIFF = 420f; const val DAMP = 35f /* 0.85 of what stops it dead */ }
}

fun WebView.js(code: String) = evaluateJavascript(code, null)
fun String.q(): String = JSONObject.quote(this)
private fun android.view.WindowManager.maximumWindowMetricsCompat(act: ComponentActivity): Int = if (android.os.Build.VERSION.SDK_INT >= 30) maximumWindowMetrics.bounds.let { min(it.width(), it.height()) } else act.resources.displayMetrics.widthPixels

/** The last things that happened, for a report the person sends: names, numbers and states, never what was watched. */
object Log {
    private val events = ArrayDeque<String>(); private val began = SystemClock.elapsedRealtime()
    @Synchronized fun raw(json: String) { if (events.size >= 80) events.removeFirst(); events.addLast(json); android.util.Log.i("TurboViewer", json) }
    fun event(name: String, value: String) = raw("{\"e\":\"$name\",\"at\":${SystemClock.elapsedRealtime() - began},\"v\":$value}")
    @Synchronized fun all(): JSONArray = JSONArray(events.mapNotNull { runCatching { JSONObject(it) }.getOrNull() })
}
