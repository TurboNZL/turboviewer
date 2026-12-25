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
    /** The little player was put in another corner. */
    fun cornerMoved()
    fun external(url: String)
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
    private val host = FrameLayout(act)
    private val paths = HashMap<WebView, String>()
    private val urls = HashMap<WebView, String>()
    private val density get() = act.resources.displayMetrics.density

    var place = Place.NONE; private set
    var mini = false; private set
    /** A video that gave way to the Shorts: it is back in its corner, paused, when they are left. */
    private var parked = false
    /** The corner the little player sits in: 0 and 1 at the top, 2 and 3 at the bottom, odd ones on the right. */
    var corner = Prefs.sp(act).getInt("corner", 3).coerceIn(0, 3); private set
    var full = false; private set
    var pip = false; private set
    var playing = false; private set
    var videoW = 0; private set
    var videoH = 0; private set
    /** Room the screen keeps: the clock at the top, and at the bottom the bar the corner player sits above. In pixels. */
    var top = 0; set(v) { if (field != v) { field = v; arrange() } }
    var bottom = 0; set(v) { if (field != v) { field = v; arrange() } }
    /** Whether the page has the search bar at its top, which the corner player stays clear of. */
    var barred = true; set(v) { if (field != v) { field = v; arrange(animate = mini && corner < 2) } }
    private var homeSeen = false
    private var signingIn = false
    private var preloading = false
    private var readyAt = 0L
    private var alone: Boolean? = null
    private var stepping = 0
    private var phoneAgent = ""
    private var phoneMeta: UserAgentMetadata? = null
    private val handlers = ArrayList<ScriptHandler>()

    init {
        root.addView(feed, FrameLayout.LayoutParams(-1, -1))
        shorts.visibility = View.GONE
        root.addView(shorts, FrameLayout.LayoutParams(-1, -1))
        host.addView(main, FrameLayout.LayoutParams(-1, -1))
        root.addView(host, FrameLayout.LayoutParams(-1, -1))
        host.outlineAmbientShadowColor = Color.TRANSPARENT; host.outlineSpotShadowColor = Color.TRANSPARENT
        for (v in listOf(main, shorts, feed)) v.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        feed.translationZ = -2f; shorts.translationZ = -1f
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
        place = Place.WATCH; parked = false; mini = false; full = false
        go(main, path); arrange()
    }

    /** "/shorts" carries on with the Short that was there. They come in from the right when `side` is 1, from the left when it is -1. */
    fun openShorts(path: String, side: Int = 0) {
        if (main.isShown) pause(main)
        if (place != Place.SHORTS) parked = mini || place == Place.WATCH
        preloading = false; shorts.js("window.__tvPreload=false")
        place = Place.SHORTS; mini = false; full = false
        stepping = 0; shorts.animate().cancel(); shorts.translationY = 0f; shorts.alpha = 1f
        arrange()
        if (side != 0) { shorts.translationX = side * root.width / 5f; shorts.animate().translationX(0f).setDuration(260).setInterpolator(PathInterpolator(.2f, .8f, .2f, 1f)).start() } else shorts.translationX = 0f
        if (path == "/shorts" && path(shorts).startsWith("/shorts")) shorts.js("window.__tvHold=false;window.__tvShortsCmd&&__tvShortsCmd('{\"a\":\"play\"}')")
        else go(shorts, path)
        shorts.js("window.dispatchEvent(new Event('resize'))")
        ui.removeCallbacks(shortsSeen); ui.postDelayed(shortsSeen, 4000)
    }

    /** Back to our own screens. A playing video goes to the corner when `keep`, else it stops. */
    fun leave(keep: Boolean) {
        if (place == Place.SHORTS) { leaveShorts(); mini = parked; parked = false; endSignIn(); arrange(); return }
        else if (place == Place.WATCH) { if (keep) { mini = true } else { pause(main); mini = false } }
        endSignIn(); place = Place.NONE; full = false
        arrange(animate = mini)
    }
    fun expand() { if (mini) { mini = false; place = Place.WATCH; arrange() } }
    fun closeMini() { if (!mini && !parked) return; mini = false; parked = false; pause(main); main.js("window.__tvGo?__tvGo('/'):location.assign('/')"); arrange() }
    fun fullScreen(wide: Boolean) { if (full != wide) { full = wide; settle(); main.js("window.__tvFull&&__tvFull($wide)"); arrange() } }

    /** Nothing in the hidden Shorts page may play until it is shown again (native.js stops any play while `__tvPreload` is on). */
    private fun leaveShorts() { if (place == Place.SHORTS) { pause(shorts); shorts.js("window.__tvHold=true;window.__tvPreload=true"); place = Place.NONE; playing = false } }
    fun pause(v: WebView) = v.js("(function(){var any=false;window.__tvPlayPauseAt=Date.now();document.querySelectorAll('video').forEach(function(v){if(!v.paused){v.pause();any=true;}});if(any)window.__tvHold=true;})()")
    fun pauseAll() { pause(main); pause(shorts) }

    fun watchCmd(o: JSONObject) = main.js("window.__tvWatchCmd&&__tvWatchCmd(${o.toString().q()})")
    fun shortsCmd(o: JSONObject) {
        when (o.optString("a")) { "next" -> step(1); "prev" -> step(-1) }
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
        leaveShorts(); pause(main); mini = false; parked = false; full = false; place = Place.SIGNIN; signingIn = true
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

    /** The corner player: {left, top, width, height} and how much the page is scaled. */
    private fun corner(w: Int, h: Int): IntArray {
        val b = Policy.miniBox(w, h, (12 * density).roundToInt())
        return intArrayOf(if (corner % 2 == 1) w - b[2] - b[4] else b[4], if (corner >= 2) h - bottom - b[3] - b[4] else top + ((if (barred) BAR else 0) * density).roundToInt() + b[4], b[2], b[3], b[0], b[1])
    }

    private var moving: android.animation.ValueAnimator? = null
    fun arrange(animate: Boolean = false) {
        val w = root.width; val h = root.height
        if (w <= 0 || h <= 0) return
        val small = pip && place != Place.SHORTS
        // the main page
        main.visibility = if (place == Place.WATCH || place == Place.SIGNIN || mini || !homeSeen) View.VISIBLE else View.INVISIBLE // YouTube holds back Home for a page that was never visible
        val inCorner = mini && !pip
        if (!inCorner) { moving?.cancel(); moving = null; main.setOnTouchListener(null); host.clipToOutline = false; host.outlineProvider = null; host.removeView(cornerKeys) }
        when {
            small -> { host.at(0, 0, w, h); fit(main, w, h) }
            full -> { host.at(0, 0, w, h); main.zoom(1f); main.at(0, 0, w, h) }
            inCorner -> toCorner(w, h, animate)
            place == Place.SIGNIN -> { val bar = top + (56 * density).roundToInt(); host.at(0, bar, w, h - bar); main.zoom(1f); main.at(0, 0, w, h - bar) }
            // always as tall as an upright phone: YouTube takes a wide page for "full screen, please"
            else -> { host.at(0, top, w, max(1, h - top)); main.zoom(1f); main.at(0, 0, w, max(h - top, (w * 1.1f).roundToInt())) }
        }
        // YouTube's own words and buttons are never read out, except while signing in
        main.importantForAccessibility = if (place == Place.SIGNIN) View.IMPORTANT_FOR_ACCESSIBILITY_YES else View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        host.translationZ = if (inCorner || place == Place.SIGNIN) OVER else 0f
        // the Shorts page
        shorts.visibility = if (place == Place.SHORTS || preloading) View.VISIBLE else View.GONE
        shorts.translationZ = if (place == Place.SHORTS) 1f else -1f
        if (pip && place == Place.SHORTS) fit(shorts, w, h) else { shorts.zoom(1f); shorts.at(0, if (place == Place.SHORTS) top else 0, w, max(1, h - top - bottom)) } // above the dock, which stays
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

    private var going = intArrayOf()
    private fun toCorner(w: Int, h: Int, animate: Boolean) {
        val c = corner(w, h)
        if (moving?.isRunning == true && going.contentEquals(c)) return // already on its way there
        going = c
        val from = floatArrayOf(host.left + host.translationX + host.width * (1 - host.scaleX) / 2f, host.top + host.translationY + host.pivotY * (1 - host.scaleY), host.width * host.scaleX)
        settle()
        main.at(0, 0, c[4], c[5])
        main.setOnTouchListener { _, _ -> true }
        val r = 14 * density
        host.outlineProvider = object : ViewOutlineProvider() { override fun getOutline(v: View, o: Outline) = o.setRoundRect(0, 0, v.width, v.height, r) }
        host.clipToOutline = true
        if (cornerKeys.parent == null) host.addView(cornerKeys, FrameLayout.LayoutParams(-1, -1))
        fun put(x: Float, y: Float, wide: Float) { host.at(x.roundToInt(), y.roundToInt(), wide.roundToInt(), (wide * 9 / 16).roundToInt()); main.zoom(wide / c[4]) }
        moving?.cancel(); moving = null
        if (!animate || from[2] <= 0) { put(c[0].toFloat(), c[1].toFloat(), c[2].toFloat()); return }
        moving = android.animation.ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 280; interpolator = PathInterpolator(.2f, .8f, .2f, 1f)
            addUpdateListener { val f = it.animatedValue as Float; put(from[0] + (c[0] - from[0]) * f, from[1] + (c[1] - from[1]) * f, from[2] + (c[2] - from[2]) * f) }
            start()
        }
    }

    /** The corner's buttons, a view of its own over the video (ui/Corner.kt). */
    val cornerKeys: FrameLayout = object : FrameLayout(act) {
        private var x0 = 0f; private var y0 = 0f; private var dragging = false; private var speed: VelocityTracker? = null
        // the player moves under the finger, so only the place on the screen counts
        private fun track(e: MotionEvent) { val s = MotionEvent.obtain(e); s.setLocation(e.rawX, e.rawY); (speed ?: VelocityTracker.obtain().also { speed = it }).addMovement(s); s.recycle() }
        override fun onInterceptTouchEvent(e: MotionEvent): Boolean {
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { x0 = e.rawX; y0 = e.rawY; dragging = false; speed?.clear(); track(e) }
                MotionEvent.ACTION_MOVE -> { track(e); val slop = ViewConfiguration.get(act).scaledTouchSlop; if (abs(e.rawX - x0) > slop || abs(e.rawY - y0) > slop) { dragging = true; x0 = e.rawX; y0 = e.rawY; moving?.cancel(); moving = null } }
            }
            return dragging
        }
        @SuppressLint("ClickableViewAccessibility")
        override fun onTouchEvent(e: MotionEvent): Boolean {
            if (!dragging) return super.onTouchEvent(e)
            track(e)
            when (e.actionMasked) {
                MotionEvent.ACTION_MOVE -> { host.translationX = e.rawX - x0; host.translationY = e.rawY - y0 }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> { dragging = false; val s = speed; speed = null; s?.computeCurrentVelocity(1000); dropped(s?.xVelocity ?: 0f, s?.yVelocity ?: 0f); s?.recycle() }
            }
            return true
        }
    }
    /** Let go: it goes to the corner it was thrown at. */
    private fun dropped(vx: Float, vy: Float) {
        val x = host.left + host.translationX + host.width / 2f + vx * 0.12f; val y = host.top + host.translationY + host.height / 2f + vy * 0.12f
        corner = (if (x > root.width / 2f) 1 else 0) + (if (y > (root.height + top - bottom) / 2f) 2 else 0)
        Prefs.sp(act).edit().putInt("corner", corner).apply()
        arrange(animate = true); on.cornerMoved()
    }

    /** The finger moving the video on the watch screen: y in pixels from where it sits, scale round the middle of the video. */
    fun moveVideo(y: Float, scale: Float, middle: Float, settleIn: Long = 0) {
        if (place != Place.WATCH || full || pip) return
        host.animate().cancel(); host.pivotX = host.width / 2f; host.pivotY = middle
        if (settleIn > 0) host.animate().translationY(y).scaleX(scale).scaleY(scale).setDuration(settleIn).setInterpolator(PathInterpolator(.2f, .7f, .3f, 1f)).start()
        else { host.translationY = y; host.scaleX = scale; host.scaleY = scale }
    }

    /** The finger moving the Short: it goes along with our screen. */
    fun moveShort(y: Float, back: Long = 0) {
        if (stepping != 0) return
        shorts.animate().cancel(); shorts.translationX = 0f
        if (back > 0) shorts.animate().translationY(y).setDuration(back).start() else shorts.translationY = y
    }
    private fun step(dir: Int) { stepping = dir; shorts.animate().cancel(); shorts.animate().translationY(-dir * shorts.height.toFloat()).setDuration(200).start(); ui.postDelayed(::stepped, 1100) }
    private fun stepped() {
        val dir = stepping; if (dir == 0) return
        stepping = 0; shorts.animate().cancel(); shorts.translationY = dir * shorts.height * 0.3f
        shorts.animate().translationY(0f).setDuration(240).start()
    }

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
        @JavascriptInterface fun shorts(json: String?) = ui(json, 8000) { 
            if (owner !== shorts) return@ui
            if (preloading && readyAt == 0L && JSONObject(it).optDouble("d", 0.0) > 0) { readyAt = SystemClock.elapsedRealtime(); Log.event("shorts-ready", "true") }
            if (showing || preloading) on.short(it)
        }
        @JavascriptInterface fun actDone(json: String?) = ui(json, 2_000_000, on::actDone)
        @JavascriptInterface fun mini(what: String?) = ui(what, 12) { if (showing) on.miniTapped(it) }
        @JavascriptInterface fun playback(now: Boolean, w: Int, h: Int) { ui.post { if (showing) { playing = now; videoW = w; videoH = h; (act as? MainActivity)?.pipChanged() } } }
        @JavascriptInterface fun nav(path: String?) = ui(path, 200) { p ->
            if (!p.startsWith("/")) return@ui
            if (owner === main && signingIn) { if (Policy.pageKind(BASE + p) != "signin" && Policy.pageKind(urls[main]) == "signin") signInDone(); return@ui }
            val was = paths[owner].orEmpty(); paths[owner] = p
            when {
                owner === shorts -> when {
                    p == "/" || p.isEmpty() -> if (shorts.canGoBack()) shorts.goBack() else { urls[shorts] = ""; if (place == Place.SHORTS) on.shortsLeft() }
                    p.startsWith("/shorts") && was.startsWith("/shorts") -> stepped()
                }
                owner === main && was.startsWith("/watch") && !p.startsWith("/watch") && (mini || parked || place == Place.WATCH) -> {
                    Log.event("yt-page", Policy.pageKind(BASE + p).q())
                    if (Policy.pageKind(BASE + p) == "list" && place == Place.WATCH) on.own(p) else on.videoLeft()
                }
            }
        }
    }

    companion object { const val BASE = "https://www.youtube.com"; const val HOME = "$BASE/"; private const val OVER = 40f; /** the search bar, which the corner player stays clear of (dp) */ const val BAR = 62; /** where our own screens are */ const val SCREENS = 20f }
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
