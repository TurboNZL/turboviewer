package app.turboviewer;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.app.RemoteAction;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.res.Configuration;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

/**
 * TurboViewer for Android: YouTube in a WebView (the mobile site, signed in as usual), with the filter-list ad blocking from TurboBox and
 * the same recorder script the browser extension uses, and the stats page (the extension's page, from the app's assets) one tap away.
 *
 * Two WebViews on purpose. YouTube's page must not be able to reach the history (it only gets {@code TVBridge.post}, which can add a
 * watch), and the stats page loads only our own files and gets {@code TVNative}, which reads and writes the history.
 * The history is in {@link NativeStore}; the web half is built by scripts/build.mjs into assets/web.
 */
public class MainActivity extends Activity {
    /** (24 Dec, owner: "do a players and all move to desktop now") The hidden YouTube pages are its desktop site, unless Settings says the phone's. */
    private volatile boolean deskSite = true;

    private String base() { return deskSite ? "https://www.youtube.com" : "https://m.youtube.com"; }

    private String home() { return base() + "/"; }
    private static final String STATS_URL = "https://appassets.androidplatform.net/assets/web/stats.html";
    private static final String DOCK_URL = "https://appassets.androidplatform.net/assets/web/dock.html";
    private static final String WATCH_URL = "https://appassets.androidplatform.net/assets/web/watch-ui.html";
    private static final String SHORTS_URL = "https://appassets.androidplatform.net/assets/web/shorts-ui.html";
    private static final int REQ_FILE = 1, REQ_SAVE = 2;
    /** Dock colours: the engine theme chosen in Settings (look.theme), or these until the settings page has told the app. */
    private int accent = 0xFFFF4FB8, dim = 0xFF9A9AA8, barBg = 0xFF15151A, pageBg = 0xFF0B0B0E;

    private NativeStore store;
    private final LanSync lanSync = new LanSync();
    private WebView yt, stats;
    /** Two YouTube views so a long video and Shorts persist independently (owner: going into Shorts and out again lost the video): `ytMain` is Home, videos and every
     *  other page; `ytShorts` only ever shows Shorts. `yt` is whichever one is in use, so all the code that talks to "the YouTube view" talks to the right one. */
    private WebView ytMain, ytShorts;
    /** (2026-12-14) YouTube's Home behind our Home while a video lives in ytMain (on screen or in the corner): Load more and Refresh use it, so the video is never touched. */
    private WebView ytFeed;
    private String urlMain = "", pathMain = "", urlShorts = "", pathShorts = "", urlFeed = "";
    /** Holds the YouTube view; in the corner player it is the small clipped, rounded window that shows the video strip. */
    private FrameLayout ytHost;
    /** True while the video plays in the themed corner player above our own screens (swipe down on the player, or Home tapped during a video). */
    private boolean mini;
    /** TurboViewer's own full screen on a video (owner: full screen never worked; a page's request for it is refused unless a touch on that page started it). */
    private boolean ownFull;

    /** The video's window back in its place after a swipe moved it (StatsBridge.videoMove). */
    private void resetVideoMove() {
        ytHost.animate().cancel();
        ytHost.setTranslationY(0f);
        ytHost.setScaleX(1f);
        ytHost.setScaleY(1f);
    }

    private android.view.OrientationEventListener rotation;
    private boolean wasSideways;

    /** (24 Dec, owner: "when in fullscreen rotating your screen should exit out of fullscreen") Full screen from the button or a swipe holds the screen in
     *  landscape, so Android says nothing when the phone is turned upright: the sensor does. It counts once the phone has been held sideways. */
    private void watchRotation(boolean on) {
        if (rotation != null) { rotation.disable(); rotation = null; }
        wasSideways = false;
        if (!on) return;
        rotation = new android.view.OrientationEventListener(this) {
            @Override
            public void onOrientationChanged(int deg) {
                if (deg == ORIENTATION_UNKNOWN) return; // lying flat
                if (Policy.sideways(deg)) wasSideways = true;
                else if (wasSideways && Policy.upright(deg)) ui.post(() -> { if (ownFull) setOwnFull(false, false); });
            }
        };
        if (rotation.canDetectOrientation()) rotation.enable();
    }

    /** (25 Dec, owner: "the navbar and status bar have blocked part of the fullscreen space since the beginning") Hiding the bars is not enough: the page must
     *  also be allowed to use their room, and the strip beside the camera, or Android keeps both empty. */
    private void wholeScreen(boolean on) {
        android.view.Window win = getWindow();
        if (Build.VERSION.SDK_INT >= 28) {
            android.view.WindowManager.LayoutParams a = win.getAttributes();
            a.layoutInDisplayCutoutMode = !on ? android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
                    : Build.VERSION.SDK_INT >= 30 ? android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                    : android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            win.setAttributes(a);
        }
        win.getDecorView().setSystemUiVisibility(!on ? View.SYSTEM_UI_FLAG_VISIBLE
                : View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    private void setOwnFull(boolean on, boolean lock) {
        if (on == ownFull) return;
        ownFull = on;
        resetVideoMove();
        watchRotation(on && lock);
        applyLift(); // the player-only layout gives way to full screen's (and comes back after it)
        if (on) {
            if (lock) setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            wholeScreen(true);
            dockBox.setVisibility(View.GONE);
            yt.setTranslationY(0f);
        } else {
            setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            wholeScreen(false);
            applyDockTheme();
            if (!inPip) dockBox.setVisibility(View.VISIBLE);
        }
        yt.evaluateJavascript("window.__tvFull&&__tvFull(" + on + ")", null);
        toWatch("window.__tvWatchMode&&__tvWatchMode('" + (on ? "fs" : "full") + "')");
        addEvent("{\"e\":\"own-full\",\"on\":" + on + ",\"lock\":" + lock + "}");
    }
    private FrameLayout content, fullscreen;
    private LinearLayout bar;
    /** The dock drawn by the engine (dock.html in a small WebView); `bar` (native buttons) is the fallback when it is switched off or does not load. */
    private WebView dockWeb;
    /** The app's own Shorts screen (shorts-ui.html), laid over the YouTube view while a Short shows. */
    private WebView shortsWeb;
    private boolean shortsReady;
    /** TurboViewer's own video player screen (watch-ui.html in a see-through WebView over the video), fed by the YouTube page (watch-page.ts). */
    private WebView watchWeb;
    private boolean watchReady, watchOn, watchPaused;
    /** (2026-12-16, the phone rebuild) the player / Shorts screen inside the stats page (app-android.ts) has said it is ready: then the overlay WebViews
     *  (watchWeb, shortsWeb, kept only as the fallback) stay hidden, the stats page is drawn see-through over the YouTube view, and the YouTube view shows only its video. */
    private volatile boolean statsWatch, statsShorts;
    private String docMode = "";

    /** A call for the player screen: into the main YouTube view when the screen lives in its document, else into the overlay page. */
    private void toWatch(String js) {
        if (statsWatch) stats.evaluateJavascript(js, null);
        else if (watchWeb != null && watchReady) watchWeb.evaluateJavascript(js, null);
    }

    private void toShorts(String js) {
        if (statsShorts) stats.evaluateJavascript(js, null);
        else if (shortsWeb != null && shortsReady) shortsWeb.evaluateJavascript(js, null);
    }

    private boolean watchUp() {
        return watchReady || statsWatch;
    }

    private boolean shortsUp() {
        return shortsReady || statsShorts;
    }

    /** The appearance the settings page chose, for the screens inside YouTube's document. */
    private void docTheme() {
        // (2026-12-16) the screens live in the stats page and wear its own engine look: nothing to hand on
    }

    /** The screen in the stats page said it is ready (app-android.ts). */
    private void onDocReady(WebView owner, String kind) {
        if (kind.equals("watch") && !statsWatch) {
            statsWatch = true;
            docMode = "";
            toWatch("window.__tvDockPad&&__tvDockPad(" + dockPadCss + ")");
            toWatch("window.__tvWatchFlags&&__tvWatchFlags(" + JSONObject.quote("{\"thumbs\":" + !"false".equals(store.getMeta("thumbs").trim()) + ",\"pics\":" + !"false".equals(store.getMeta("channelPics").trim()) + "}") + ")");
            String rel = feeds.get("watch");
            if (rel != null) toWatch("window.__tvWatchRelated&&__tvWatchRelated(" + JSONObject.quote(rel) + ")");
            docTheme();
            mark("watchDoc");
            updateWatchUi();
        } else if (kind.equals("shorts") && !statsShorts) {
            statsShorts = true;
            toShorts("window.__tvDockPad&&__tvDockPad(" + dockPadCss + ")");
            docTheme();
            evalBoth("window.__tvOwnShorts&&__tvOwnShorts(" + ownShortsOn() + ")");
            mark("shortsDoc");
            updateShortsUi();
        }
    }
    /** Where the video sits in the YouTube view, in CSS px (reported by the page), and the app's own screen is laid exactly over it. */
    private int watchTop, watchHeight;
    /** The id of a video being opened: our player screen covers YouTube's page from the tap until that video's data arrives (so YouTube's own watch page never shows). */
    private String watchLoadingId = "";
    private LinearLayout dockBox;
    private boolean dockReady;
    /** Liquid Glass floats its bar: the pages run under the dock instead of stopping above it. */
    private boolean dockOverlay;
    /** How much of the pages' bottom the floating dock covers, CSS px (0 = none). */
    private volatile int dockPadCss;
    private String dockScreen = "";
    private final android.os.Handler ui = new android.os.Handler(android.os.Looper.getMainLooper());
    private Button tabHome, tabShorts, tabYou, tabStats, tabSettings;
    /** Which of the app's own screens shows while the YouTube view is hidden: "home", "you", "stats" or "settings" ("" when YouTube shows). */
    private String appScreen = "";
    /** The feed lists YouTube's page collected (feed-collect.ts), by page, as JSON for our own Home; never stored. */
    private final java.util.Map<String, String> feeds = new java.util.concurrent.ConcurrentHashMap<>();
    /** A video was opened from our own Home: going back to YouTube's Home goes back to ours. */
    private boolean fromOwnHome;
    private boolean statsLoaded, showingStats, inPip;
    private volatile boolean playing;
    private volatile int videoW, videoH;
    private static final String ACTION_PLAYPAUSE = "app.turboviewer.PLAYPAUSE";
    private static final String ACTION_PREV = "app.turboviewer.PREV", ACTION_NEXT = "app.turboviewer.NEXT";
    /** Bluetooth audio or headphones disconnected: Android announces "audio becoming noisy" (the sound is about to move to the speaker). A video or Short that is playing is paused
     *  at once and held (the Shorts script does not start it again by itself); the person's own play button resumes it. */
    private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (!android.media.AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) return;
            addEvent("{\"e\":\"audio-noisy\",\"playing\":" + playing + "}");
            yt.evaluateJavascript("(function(){var any=false;window.__tvPlayPauseAt=Date.now();document.querySelectorAll('video').forEach(function(v){if(!v.paused){v.pause();any=true;}});if(any)window.__tvHold=true;return any;})()", null);
            toShorts("window.__tvPlayPauseAt=Date.now()");
        }
    };

    private final BroadcastReceiver pipReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            String a = i.getAction() == null ? "" : i.getAction();
            // previous/next scroll the Shorts list by one (native.js __tvShortsStep); play/pause toggles the Short or video on screen
            if (a.equals(ACTION_PREV)) yt.evaluateJavascript("window.__tvShortsStep&&__tvShortsStep(-1)", null);
            else if (a.equals(ACTION_NEXT)) yt.evaluateJavascript("window.__tvShortsStep&&__tvShortsStep(1)", null);
            else yt.evaluateJavascript("window.__tvPlayPause&&__tvPlayPause()", null);
        }
    };

    private IntentFilter pipFilter() {
        IntentFilter f = new IntentFilter(ACTION_PLAYPAUSE);
        f.addAction(ACTION_PREV);
        f.addAction(ACTION_NEXT);
        return f;
    }

    private RemoteAction pipAction(String action, int code, int icon, String label) {
        PendingIntent pi = PendingIntent.getBroadcast(this, code, new Intent(action).setPackage(getPackageName()), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new RemoteAction(Icon.createWithResource(this, icon), label, label, pi);
    }
    private View customView;
    private WebChromeClient.CustomViewCallback customCallback;
    private ValueCallback<Uri[]> fileCallback;
    private String pendingSaveText;
    private WebViewAssetLoader assets;
    private volatile String currentUrl = "";
    /** The path the page reports after YouTube's own (in-page) navigation, which never starts a new page load. */
    private volatile String currentPath = "";
    private long lastNotify;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        android.content.IntentFilter noisy = new android.content.IntentFilter(android.media.AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(noisyReceiver, noisy, Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(noisyReceiver, noisy);
        store = new NativeStore(this);
        AdBlock.ensure(getApplicationContext());
        assets = new WebViewAssetLoader.Builder().addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();

        ytMain = new WebView(this);
        ytShorts = new WebView(this);
        ytFeed = new WebView(this);
        yt = ytMain;
        stats = new WebView(this) {
            /** While lifted (only the feedback toolbar is drawn, over the video or Shorts), a touch outside the toolbar's boxes goes to the views below. */
            private boolean passing = false;
            @Override
            public boolean dispatchTouchEvent(android.view.MotionEvent e) {
                if (!toolbarOnly) { passing = false; return super.dispatchTouchEvent(e); }
                int a = e.getActionMasked();
                if (a == android.view.MotionEvent.ACTION_DOWN) passing = !inLift(e.getX(), e.getY());
                boolean pass = passing;
                if (a == android.view.MotionEvent.ACTION_UP || a == android.view.MotionEvent.ACTION_CANCEL) passing = false;
                return pass ? false : super.dispatchTouchEvent(e);
            }
        };
        content = new FrameLayout(this);
        // drawn under everything (YouTube's pages only load their lists when laid out); never shown, never plays
        content.addView(ytFeed, new FrameLayout.LayoutParams(-1, -1));
        ytHost = new FrameLayout(this);
        ytHost.addView(ytMain, new FrameLayout.LayoutParams(-1, -1));
        content.addView(ytHost, new FrameLayout.LayoutParams(-1, -1));
        ytShorts.setVisibility(View.GONE);
        content.addView(ytShorts, new FrameLayout.LayoutParams(-1, -1));
        // In PiP the window is tiny; if YouTube's page shrank with it, YouTube stopped playing (owner, round 13). The page keeps the phone's width:
        // it is laid out at that width with the PiP window's shape and drawn scaled down, so YouTube never sees a tiny viewport.
        content.addOnLayoutChangeListener((lv, l1, t1, r1, b1, l0, t0, r0, b0) -> { if (r1 - l1 != r0 - l0 || b1 - t1 != b0 - t0) ui.post(this::fitPip); });
        shortsWeb = new WebView(this);
        shortsWeb.setVisibility(View.GONE);
        content.addView(shortsWeb, new FrameLayout.LayoutParams(-1, -1));
        watchWeb = new WebView(this);
        watchWeb.setVisibility(View.GONE);
        content.addView(watchWeb, new FrameLayout.LayoutParams(-1, -1));
        content.addView(stats, new FrameLayout.LayoutParams(-1, -1));

        bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        tabHome = tab("Home", v -> {
            if (!ownHome()) goYoutube("/");
            // a video is playing: Home shrinks it into the corner player and shows Home above/around it (owner, round 15)
            else if (!showingStats && !mini && currentPath.startsWith("/watch")) enterMini();
            // tapping Home on our own Home loads YouTube's suggestions again (there is no Refresh button: TurboMusic-style pages have no header)
            else if (showingStats && appScreen.equals("home")) stats.evaluateJavascript("window.__tvFeedReload&&window.__tvFeedReload()", null);
            else showHome(!mini);
        });
        tabShorts = tab("Shorts", v -> {
            shortsTapAt = android.os.SystemClock.elapsedRealtime();
            goYoutube("/shorts");
        });
        // You is the app's own page (subscriptions, history, playlists, your numbers); Stats and Settings are separate screens
        tabYou = tab("You", v -> showScreen("you", "you"));
        // The app's own page: settings (appearance, captions, ad blocking, updates) and the stats, so the dock calls it Settings.
        tabStats = tab("Stats", v -> showScreen("stats", "stats"));
        tabSettings = tab("Settings", v -> showSettings());
        for (Button t : new Button[]{tabHome, tabShorts, tabYou, tabStats, tabSettings}) {
            t.setTextSize(13);
            t.setPadding(0, 0, 0, 0);
            bar.addView(t, new LinearLayout.LayoutParams(0, dp(52), 1));
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));
        dockBox = new LinearLayout(this);
        dockBox.setOrientation(LinearLayout.VERTICAL);
        dockBox.addView(bar, new LinearLayout.LayoutParams(-1, -2));
        dockWeb = new WebView(this);
        dockBox.addView(dockWeb, new LinearLayout.LayoutParams(-1, dp(64)));
        root.addView(dockBox, new LinearLayout.LayoutParams(-1, -2));
        fullscreen = new FrameLayout(this);
        fullscreen.setBackgroundColor(0xFF000000);
        fullscreen.setVisibility(View.GONE);
        FrameLayout frame = new FrameLayout(this);
        frame.addView(root, new FrameLayout.LayoutParams(-1, -1));
        frame.addView(fullscreen, new FrameLayout.LayoutParams(-1, -1));
        setContentView(frame);
        applyDockTheme();

        mark("onCreate");
        restoreEvents();
        setupYoutube();
        setupStats();
        setupDock();
        setupShorts();
        setupWatch();
        show(false);
        AdBlock.ready = () -> runOnUiThread(() -> {
            mark("filtersReady");
            String hide = AdBlock.enabled(this) ? AdBlock.hidingScript(currentUrl) : null;
            if (hide != null) yt.evaluateJavascript(hide, null);
        });

        lanSync.name = android.os.Build.MODEL == null ? "Phone" : android.os.Build.MODEL;
        lanSync.linker = this::linkAnswer;
        Uri start = getIntent() == null ? null : getIntent().getData();
        if (start != null && "turboviewer".equals(start.getScheme())) { yt.loadUrl(home()); handlePairing(start); return; }
        String link = start == null ? null : Policy.appPath(start.toString());
        boolean deep = link != null;
        // a link that opens the app goes straight to our own screen for it (24 Dec); YouTube's Home loads behind unless the main view plays the video
        if (!deep || !Policy.pageKind("https://m.youtube.com" + link).equals("watch")) yt.loadUrl(home());
        // a cold start opens TurboViewer's own Home, not YouTube's page behind it (owner, round 13)
        // YouTube must load VISIBLE once: a WebView hidden from the start counts as a hidden page, and YouTube then holds back the Home data our list
        // is built from (2026.12.22 opened with nothing loading). It stays visible under the stats page until the Home cards arrive.
        if (!deep && ownHome()) { statsStartTab = "home"; showHome(false); }
        String entry = entryOf(getIntent()); // (round 23) TurboViewer's own entry opens Settings, the Twitch entry its screen
        if (!deep && (entry.equals("settings") || entry.equals("twitch"))) { statsStartTab = entry.equals("settings") ? "app" : null; openEntry(entry); }
        String alertTw = twitchAlertPath(getIntent()); // a go-live notification opens that channel in the Twitch view
        if (!deep && alertTw != null) showTwitch(alertTw);
        if (deep) { loadStatsOnce(); openLink(link); } // the player screen lives in the stats page
        // The stats page is only needed when it is opened (or a little after the first page is up), so it does not compete with YouTube at start.
        yt.postDelayed(this::loadStatsOnce, 6000);
        // the Shorts tab loads with the app (owner: no wait when Shorts is tapped a moment after start)
        yt.postDelayed(this::preloadShorts, 4000);
    }

    private boolean shortsPreloading;

    /** Loads YouTube's Shorts page in the Shorts view at start, paused and silent, so the Shorts tab shows a Short at once. The view is drawn BEHIND every
     *  other view (Z -1): a hidden WebView counts as a hidden page and YouTube then holds back what it loads. */
    private void preloadShorts() {
        if (!urlShorts.isEmpty() || yt == ytShorts || !ownShortsOn()) return;
        shortsPreloading = true;
        ytShorts.setTranslationZ(-1f);
        ytShorts.setVisibility(View.VISIBLE);
        ytShorts.loadUrl(base() + "/shorts");
        mark("shortsPreload");
    }

    /** The preview switch in Settings: Home is our own list of YouTube's Home feed. */
    /** True from a cold start on our Home until YouTube's Home data has arrived (YouTube stays visible underneath meanwhile). */
    private boolean warmHome = false;
    /** The tab the stats page opens on when it is first loaded (null: its own default), so a cold start on Home never shows another screen first. */
    private String statsStartTab = null;

    private void endWarmHome() {
        if (!warmHome) return;
        warmHome = false;
        if (showingStats && appScreen.equals("home")) yt.setVisibility(View.INVISIBLE);
    }

    private boolean ownHome() {
        return !"false".equals(store.getMeta("ownHome").trim()); // on unless switched off (owner, round 13: it works well now)
    }

    /** Our own Home: the web page draws the cards, YouTube's Home stays loaded behind it (invisible, but laid out, so it can load more). */
    private void showHome(boolean navigate) {
        fromOwnHome = false;
        showScreen("home", "home");
        if (!mini) yt.setVisibility(View.INVISIBLE);
        String cur = Uri.parse(currentUrl).getPath();
        // coming back from Shorts or a video keeps the list we have: YouTube's Home is loaded again only when there is none (or for Load more)
        if (navigate && !mini && !feeds.containsKey("home") && (cur == null || !cur.equals("/"))) yt.evaluateJavascript("window.__tvGo?__tvGo('/'):location.assign('/')", null);
    }

    private void loadStatsOnce() {
        if (statsLoaded) return;
        statsLoaded = true;
        mark("statsPageLoadStarted");
        stats.loadUrl(statsStartTab == null ? STATS_URL : STATS_URL + "?tab=" + statsStartTab);
    }

    /** Runs a script in both YouTube views (settings the pages share). */
    private void evalBoth(String js) {
        ytMain.evaluateJavascript(js, null);
        ytShorts.evaluateJavascript(js, null);
    }

    /** From now on "the YouTube view" is the main one (Home, videos). A Short that was playing is paused and kept. */
    private void useMainView() {
        if (yt == ytMain) return;
        pauseYoutube();
        ytShorts.setVisibility(View.GONE);
        yt = ytMain;
        currentUrl = urlMain;
        currentPath = pathMain;
        ui.post(this::updateShortsUi);
    }

    /** From now on it is the Shorts one. The main view keeps its page: a long video is paused where it was and comes back through the corner player. */
    private void useShortsView() {
        if (yt == ytShorts) return;
        if (shortsPreloading) { // the Short loaded at start is the one that shows (it waited paused)
            shortsPreloading = false;
            ytShorts.setTranslationZ(0f);
            ytShorts.evaluateJavascript("window.__tvPreload=false", null);
        }
        if (mini) exitMini();
        pauseYoutube();
        // (2026-12-15, owner: long video > Shorts > Home > expand the corner player > Shorts showed the long video above the Short) the corner player had
        // brought the main view's host to the front, above the Shorts view; the main view is hidden while the Shorts show and the Shorts view goes back on top
        ytMain.setVisibility(View.INVISIBLE);
        ytShorts.bringToFront();
        shortsWeb.bringToFront();
        watchWeb.bringToFront();
        stats.bringToFront();
        yt = ytShorts;
        // whatever a step, a drag or picture in picture left on the view, and the size it waited at behind the others
        shortsStepDir = 0;
        ytShorts.animate().cancel();
        ytShorts.setTranslationY(0f);
        ytShorts.setTranslationZ(0f);
        ytShorts.setAlpha(1f);
        ytShorts.evaluateJavascript("window.dispatchEvent(new Event('resize'))", null);
        ui.removeCallbacks(shortsSeen);
        ui.postDelayed(shortsSeen, 4000);
        currentUrl = urlShorts;
        currentPath = pathShorts;
        ui.post(this::updateWatchUi); // (round 23) the long video's screen stayed on top of the Shorts (owner's screenshot: both screens live at once)
    }

    /** For the report, if a Short is black again: what the view and the video in it were doing a few seconds after it opened (numbers and states only). */
    private final Runnable shortsSeen = () -> {
        if (yt != ytShorts || showingStats) return;
        final String view = "\"alpha\":" + ytShorts.getAlpha() + ",\"ty\":" + ytShorts.getTranslationY() + ",\"z\":" + ytShorts.getZ() + ",\"w\":" + ytShorts.getWidth() + ",\"h\":" + ytShorts.getHeight()
                + ",\"hw\":" + ytShorts.isHardwareAccelerated() + ",\"kind\":\"" + viewKind() + "\",\"screen\":\"" + screenKind() + "\"";
        ytShorts.evaluateJavascript("(function(){var v=document.querySelector('#shorts-player video'),q=v&&v.getVideoPlaybackQuality?v.getVideoPlaybackQuality():{},r=v?v.getBoundingClientRect():{};"
                + "return {cls:document.documentElement.className,rs:v?v.readyState:-1,paused:v?v.paused:true,t:v?Math.round(v.currentTime):-1,frames:q.totalVideoFrames,dropped:q.droppedVideoFrames,vw:v?v.videoWidth:0,vh:v?v.videoHeight:0,x:Math.round(r.left),y:Math.round(r.top),bw:Math.round(r.width),bh:Math.round(r.height)}})()",
                got -> addEvent("{\"e\":\"shorts-seen\"," + view + ",\"page\":" + (got == null || got.length() > 700 ? "null" : got) + "}"));
    };

    private void goYoutube(String path) {
        if (path.startsWith("/shorts")) {
            useShortsView();
            // a Short from Home: our Shorts screen shows its loading state (the Short's picture) while YouTube's view moves to it underneath
            java.util.regex.Matcher sm = java.util.regex.Pattern.compile("^/shorts/([\\w-]{6,20})").matcher(path);
            if (sm.find() && shortsUp()) toShorts("window.__tvShortsLoading&&__tvShortsLoading('" + sm.group(1) + "')");
            if (urlShorts.isEmpty()) { // the Shorts view has not been used yet: load it
                yt.evaluateJavascript("window.__tvHold=false", null);
                show(false);
                yt.loadUrl(base() + path);
                return;
            }
        } else {
            useMainView();
        }
        yt.evaluateJavascript("window.__tvHold=false", null);
        // (round 22) a card opened from our Home while YouTube's view sat on its Home: show(false) used to send us back to our Home, so the video played
        // unseen ("nothing happened on screen, but I could hear the video"), and the You screen's History link reloaded Home
        openingYoutube = !path.equals("/");
        try { show(false); } finally { openingYoutube = false; }
        if (viewKind().equals("signin") && yt == ytMain) { // left Google's sign-in open: its page knows none of our moves
            signingIn = false;
            siteAgent(ytMain, deskSite);
            yt.loadUrl(base() + path);
            return;
        }
        if (currentUrl.isEmpty()) { // nothing loaded yet (the app was opened by a link): there is no page to ask
            yt.loadUrl(base() + path);
            return;
        }
        String cur = Uri.parse(currentUrl).getPath();
        // Shorts again while a Short is showing: stay on it (going to /shorts again would load a different first Short)
        if (path.equals("/shorts") && cur != null && cur.startsWith("/shorts")) {
            shortsTapAt = 0;
            yt.evaluateJavascript("window.__tvShortsCmd&&__tvShortsCmd('{\"a\":\"play\"}')", null); // the Short that was paused when you left carries on
            return;
        }
        if (path.equals(cur == null ? "" : cur) && yt.getScrollY() > 0) {
            yt.scrollTo(0, 0);
            return;
        }
        yt.evaluateJavascript("window.__tvGo?__tvGo(" + JSONObject.quote(path) + "):location.assign(" + JSONObject.quote(path) + ")", null);
    }

    /** The stats page may still be loading when a pairing link opens the app: wait (up to ~20 s) for its pairing function. */
    private void pairWhenReady(String js, int tries) {
        stats.evaluateJavascript("typeof window.__tvPair", v -> {
            if (v != null && v.contains("function")) stats.evaluateJavascript(js, null);
            else if (tries > 0) stats.postDelayed(() -> pairWhenReady(js, tries - 1), 1000);
        });
    }

    /** A pairing link (the QR code a computer shows) opened the app: show the stats view and let its page do the sync. */
    private boolean handlePairing(Uri u) {
        String[] p = u == null ? null : Policy.parsePairing(u.toString());
        if (p == null) return false;
        show(true);
        pairWhenReady("window.__tvPair(" + JSONObject.quote(p[0]) + "," + p[1] + "," + JSONObject.quote(p[2]) + ")", 20);
        return true;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent != null && handlePairing(intent.getData())) return;
        String alertTw = twitchAlertPath(intent);
        if (alertTw != null) { showTwitch(alertTw); return; }
        String entry = entryOf(intent);
        if (intent != null && intent.getData() == null && !entry.isEmpty()) { openEntry(entry); return; }
        Uri u = intent == null ? null : intent.getData();
        String link = u == null ? null : Policy.appPath(u.toString());
        if (link != null) openLink(link);
    }

    /** A youtube.com path from outside (a tapped link): a video and a Short on their screens, anything else as our own list. */
    private void openLink(String path) {
        String k = Policy.pageKind("https://m.youtube.com" + path);
        if (k.equals("watch") || k.equals("shorts")) {
            appScreen = "";
            if (mini) exitMini();
            beginWatchLoading(path);
            goYoutube(path);
        } else if (k.equals("list")) openOwn(path);
        else showHome(false);
    }

    /** A YouTube page that is not a video as TurboViewer's own (stats.ts __tvOpenPath: a channel, results, a playlist, subscriptions). */
    private void openOwn(String path) {
        showScreen("you", "you");
        ownWhenReady("window.__tvOpenPath(" + JSONObject.quote(path) + ")", 20);
    }

    private void ownWhenReady(String js, int tries) {
        stats.evaluateJavascript("typeof window.__tvOpenPath", v -> {
            if (v != null && v.contains("function")) stats.evaluateJavascript(js, null);
            else if (tries > 0) stats.postDelayed(() -> ownWhenReady(js, tries - 1), 500);
        });
    }

    // ---------------------------------------------------------------- YouTube

    /**
     * Home's Load more / Refresh while a video lives in the main view (owner 2026-12-14: "make the video play in its own preloaded backend view separate
     * from the home tab so that both can stay stable and usable"): the background view loads YouTube's Home (its fresh list replaces ours) and then
     * scrolls its list for more, exactly as the main view did; the video is never touched.
     */
    private void refreshCoverFlags() { flagsHome = ownHome(); flagsWatch = ownPlayerOn(); flagsShorts = ownShortsOn(); }

    private void feedFromBackground(boolean reload) {
        String cur = Uri.parse(urlFeed.isEmpty() ? "about:blank" : urlFeed).getPath();
        boolean onHome = urlFeed.startsWith(base()) && (cur == null || cur.isEmpty() || cur.equals("/"));
        if (reload || !onHome) { feeds.remove("home"); feedLoad(home()); }
        else ytFeed.evaluateJavascript("window.__tvFeedMore&&window.__tvFeedMore()", null);
        addEvent("{\"e\":\"feed-background\",\"reload\":" + (reload || !onHome) + "}");
    }

    /**
     * (2026-12-14, owner: "it's still loading in a lot of stuff that we simply don't use") a YouTube page that one of our own screens covers completely:
     * the background Home, the Shorts view under our Shorts screen, the main view on Home or a video under our own screens. On those, YouTube's
     * pictures and fonts are never seen (our screens draw their own), so they are not loaded. Every other YouTube page (channels, search) keeps them.
     */
    private volatile boolean flagsHome = true, flagsWatch = true, flagsShorts = true;
    private boolean docUi(WebView v) {
        return false; // (2026-12-16) the screens are in our own page again: YouTube's page under them is covered, only its video shows
    }

    private boolean coveredPage(WebView v) {
        if (v == ytFeed) return true;
        if (v == ytShorts) return flagsShorts;
        if (v != ytMain) return false;
        String p = pathMain;
        if (p.isEmpty()) { String u = Uri.parse(urlMain).getPath(); p = u == null ? "" : u; }
        return (p.equals("/") && flagsHome) || (p.startsWith("/watch") && flagsWatch);
    }

    private void setupYoutube() {
        deskSite = !"false".equals(store.getMeta("deskSite").trim());
        setupYtView(ytMain);
        setupYtView(ytShorts);
        setupYtView(ytFeed);
        ytFeed.getSettings().setMediaPlaybackRequiresUserGesture(true);
        installScripts();
    }

    private String phoneAgent;
    private androidx.webkit.UserAgentMetadata phoneMeta;

    /** What a YouTube view says it is: a computer (YouTube then sends its desktop site) or the phone's browser. */
    private void siteAgent(WebView v, boolean desk) {
        WebSettings s = v.getSettings();
        boolean meta = WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA);
        if (phoneAgent == null) {
            phoneAgent = Policy.browserUserAgent(s.getUserAgentString());
            if (meta) phoneMeta = androidx.webkit.WebSettingsCompat.getUserAgentMetadata(s);
        }
        s.setUserAgentString(desk ? Policy.desktopUserAgent(phoneAgent) : phoneAgent);
        if (meta && phoneMeta != null) androidx.webkit.WebSettingsCompat.setUserAgentMetadata(s, !desk ? phoneMeta : new androidx.webkit.UserAgentMetadata.Builder(phoneMeta).setMobile(false).setPlatform("Linux").setPlatformVersion("").setModel("").build());
    }

    /** Google's sign-in is open in the main view, as the phone's browser (the way it is known to work); YouTube's desktop site comes back after it. */
    private boolean signingIn;

    private void signedInAgain(String url) {
        if (!signingIn || Policy.pageKind(url).equals("signin") || Policy.pageKind(url).isEmpty()) return;
        signingIn = false;
        siteAgent(ytMain, deskSite);
        ui.post(() -> ytMain.loadUrl(home()));
    }

    /** The other site from now on: every hidden page starts over. */
    private void setDeskSite(boolean on) {
        if (on == deskSite) return;
        deskSite = on;
        if (mini) exitMini();
        for (WebView v : new WebView[]{ytMain, ytShorts, ytFeed}) siteAgent(v, on);
        feeds.clear();
        urlShorts = "";
        pathShorts = "";
        ytShorts.loadUrl("about:blank");
        ytFeed.loadUrl("about:blank");
        ytMain.loadUrl(home());
    }

    /** The background view's page goes when it has not been asked for a while: a desktop page holds about 100 MB. */
    private final Runnable feedIdle = () -> { urlFeed = ""; ytFeed.loadUrl("about:blank"); };

    private void feedLoad(String url) {
        ui.removeCallbacks(feedIdle);
        ui.postDelayed(feedIdle, 10 * 60 * 1000);
        ytFeed.loadUrl(url);
    }

    private void setupYtView(final WebView yv) {
        WebSettings s = yv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // Google refuses to sign in inside an embedded WebView and recognises one by "; wv)" in the user agent; present as the browser it is.
        siteAgent(yv, deskSite);
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(yv, true);
        yv.addJavascriptInterface(new RecorderBridge(yv), "TVBridge");
        yv.setBackgroundColor(0xFF000000); // a page that has not drawn yet is black behind our screens, never white

        yv.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return routeYoutubeLink(r.getUrl().toString());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                String accept = r.getRequestHeaders() == null ? null : r.getRequestHeaders().get("Accept");
                if (AdBlock.enabled(MainActivity.this) && AdBlock.shouldBlock(r.getUrl().toString(), currentUrl, r.isForMainFrame(), accept)) {
                    return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
                }
                // with our screens inside YouTube's document, their own pictures (Up next, the channel) come from this view: pictures are not blocked then
                if (!r.isForMainFrame() && Policy.unusedOnCoveredPage(r.getUrl().toString(), accept) && coveredPage(v) && !(docUi(v) && Policy.isPicture(r.getUrl().toString()))) {
                    return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
                }
                return null;
            }

            @Override
            public void onPageStarted(WebView v, String url, Bitmap icon) {
                String nu = url == null ? "" : url;
                if (v == ytMain) signedInAgain(nu);
                if (v == ytFeed) { urlFeed = nu; }
                else if (v == ytMain) {
                    urlMain = nu;
                    pathMain = "";
                    soloSent = false; // a new document: the player-only layout is asked for again
                } else {
                    urlShorts = nu;
                    pathShorts = "";
                    // loaded at start and not shown yet: YouTube must not start the Short (native.js pauses any play while this is set)
                    if (shortsPreloading) v.evaluateJavascript("window.__tvPreload=true;window.__tvHold=true", null);
                }
                if (v == yt) {
                    currentUrl = nu;
                    currentPath = "";
                    coverYoutube(); // a page still loading was drawn raw until it told us its path
                }
                if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) v.evaluateJavascript(pageScripts, null);
            }

            /** (25 Dec, seen on an emulator that had no internet yet) opened with no connection, the browser's own "Webpage not available" page showed through our
             *  screens and stayed for good: it is blanked, and the page asked for again until it comes. */
            private int failures;

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, android.webkit.WebResourceError e) {
                if (!r.isForMainFrame() || e.getErrorCode() == ERROR_UNSUPPORTED_SCHEME) return;
                final String url = r.getUrl().toString();
                v.evaluateJavascript("document.documentElement.innerHTML='<body style=\"background:#000\"></body>'", null);
                addEvent("{\"e\":\"page-failed\",\"code\":" + e.getErrorCode() + ",\"n\":" + failures + "}");
                ui.postDelayed(() -> { if (!isDestroyed() && url.equals(v.getUrl())) v.loadUrl(url); }, Math.min(20_000, 2000L << Math.min(4, failures++)));
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (v.getProgress() == 100 && v.getTitle() != null && v.getTitle().contains("YouTube")) failures = 0;
                mark("firstPageFinished");
                v.evaluateJavascript("window.__tvOwnShorts&&__tvOwnShorts(" + (ownShortsOn() && shortsUp()) + ")", null);
                String hide = AdBlock.enabled(MainActivity.this) ? AdBlock.hidingScript(url) : null;
                if (hide != null) v.evaluateJavascript(hide, null);
            }
        });

        yv.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, android.os.Message resultMsg) {
                // A popup (sign-in prompts use them): follow it in this view when it is ours, never open a second window.
                WebView t = new WebView(MainActivity.this);
                t.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                        popupTo(r.getUrl().toString());
                        v.destroy();
                        return true;
                    }

                    @Override
                    public void onPageStarted(WebView v, String url, Bitmap icon) {
                        if (url != null && !url.equals("about:blank")) {
                            popupTo(url);
                            v.stopLoading();
                            v.destroy();
                        }
                    }
                });
                ((WebView.WebViewTransport) resultMsg.obj).setWebView(t);
                resultMsg.sendToTarget();
                return true;
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customView = view;
                customCallback = callback;
                fullscreen.addView(view, new FrameLayout.LayoutParams(-1, -1));
                fullscreen.animate().cancel();
                fullscreen.setAlpha(0f);
                fullscreen.setVisibility(View.VISIBLE);
                fullscreen.animate().alpha(1f).setDuration(200).start(); // going into full screen fades in (owner: no animation)
                wholeScreen(true);
            }

            @Override
            public void onHideCustomView() {
                if (customView == null) return;
                final View gone = customView;
                customView = null;
                android.webkit.WebChromeClient.CustomViewCallback cb = customCallback;
                customCallback = null;
                wholeScreen(false);
                applyDockTheme();
                fullscreen.animate().cancel();
                fullscreen.animate().alpha(0f).setDuration(160).withEndAction(() -> { // and out
                    fullscreen.removeView(gone);
                    fullscreen.setVisibility(View.GONE);
                    fullscreen.setAlpha(1f);
                    if (cb != null) cb.onCustomViewHidden();
                }).start();
            }
        });
    }

    private String pageScripts = "";

    /** The scripts YouTube's page gets before its own: the ad-blocking half and the recorder, with the device name in front. */
    private androidx.webkit.ScriptHandler scriptHandler, scriptHandlerShorts, scriptHandlerFeed;

    private String metaString(String key, String fallback) {
        try {
            String m = store.getMeta(key);
            if (!m.isEmpty()) {
                Object v = new JSONTokener(m).nextValue();
                if (v instanceof String && !((String) v).trim().isEmpty()) return ((String) v).trim();
            }
        } catch (Exception e) {
            // keep the default
        }
        return fallback;
    }

    /** The look settings the stats page saved (captions, page theme), as a JSON object the page script can use; an object or nothing. */
    /** The look, device name or account changed: the dock colours, the page scripts and YouTube's open page all follow. */
    private void pushLook() {
        applyDockTheme();
        installScripts();
        String acct = metaString("account", "");
        evalBoth("window.__TV_LOOK=" + lookJson() + ";window.__tvLook&&__tvLook(window.__TV_LOOK);window.__TV_ACCOUNT=" + JSONObject.quote(acct) + ";window.__TV_DEVICE=" + JSONObject.quote(metaString("device", "This phone")) + ";");
    }

    /** The diagnostics recipe the settings page fetched (a JSON object, see diagnostics/recipe.json), or "null". It is data for the page script, never code. */
    private String recipeJson() {
        try {
            String r = Prefs.sp(this).getString("recipe", "");
            if (!r.isEmpty() && new JSONTokener(r).nextValue() instanceof JSONObject) return r;
        } catch (Exception e) {
            // none
        }
        return "null";
    }

    private String lookJson() {
        try {
            String m = store.getMeta("look");
            if (!m.isEmpty() && new JSONTokener(m).nextValue() instanceof JSONObject) return m;
        } catch (Exception e) {
            // none
        }
        return "null";
    }

    private void installScripts() {
        String device = metaString("device", "This phone");
        String account = metaString("account", "");
        if (scriptHandler != null) {
            scriptHandler.remove();
            scriptHandler = null;
        }
        if (scriptHandlerShorts != null) {
            scriptHandlerShorts.remove();
            scriptHandlerShorts = null;
        }
        if (scriptHandlerFeed != null) {
            scriptHandlerFeed.remove();
            scriptHandlerFeed = null;
        }
        refreshCoverFlags();
        pageScripts = "window.__TV_DEVICE=" + JSONObject.quote(device) + ";window.__TV_ACCOUNT=" + JSONObject.quote(account) + ";window.__TV_LOOK=" + lookJson() + ";window.__TV_RECIPE=" + recipeJson() + ";window.__TV_OWN_SHORTS=" + (ownShortsOn()) + ";window.__TV_OWN_WATCH=" + (ownPlayerOn()) + ";window.__TV_APPEARANCE=" + JSONObject.quote(store.getMeta("appearance")) + ";\n" + asset("web/adblock.js") + "\n" + asset("web/meta.js") + "\n" + asset("web/native.js") + "\n" + asset("web/content-android.js");
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            // YouTube's own hidden frames (RotateCookiesPage, blank ones) get none of this: their address was taken for the page's, which sent a playing video back to Home
            String topOnly = "if(window===window.top){" + pageScripts + "\n}";
            scriptHandler = WebViewCompat.addDocumentStartJavaScript(ytMain, topOnly, Collections.singleton("https://*.youtube.com"));
            scriptHandlerShorts = WebViewCompat.addDocumentStartJavaScript(ytShorts, topOnly, Collections.singleton("https://*.youtube.com"));
            // (24 Dec) the background view never got them, so nothing read the Home it loaded: Load more during a video could not work
            scriptHandlerFeed = WebViewCompat.addDocumentStartJavaScript(ytFeed, topOnly, Collections.singleton("https://*.youtube.com"));
        }
    }

    /** What YouTube's page may call: add one watch record. It cannot read the history. */
    // ---------------------------------------------------------------- Picture in picture

    private boolean pipAllowed() {
        return Build.VERSION.SDK_INT >= 26 && getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    private PictureInPictureParams pipParams() {
        int[] r = Policy.pipRatio(videoW, videoH);
        PictureInPictureParams.Builder b = new PictureInPictureParams.Builder().setAspectRatio(new android.util.Rational(r[0], r[1]));
        RemoteAction play = pipAction(ACTION_PLAYPAUSE, 1, playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, playing ? "Pause" : "Play");
        // on a Short, previous and next Short beside play/pause (owner, round 10); Android shows up to three actions
        boolean shorts = currentPath.isEmpty() ? Policy.isShortsUrl(currentUrl) : currentPath.startsWith("/shorts");
        b.setActions(shorts ? java.util.Arrays.asList(pipAction(ACTION_PREV, 2, android.R.drawable.ic_media_previous, "Previous Short"), play, pipAction(ACTION_NEXT, 3, android.R.drawable.ic_media_next, "Next Short")) : Collections.singletonList(play));
        if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(playing && (!showingStats || mini) && Prefs.sp(this).getBoolean("pipAuto", true));
        return b.build();
    }

    private void refreshPip() {
        ui.post(this::updateShortsUi);
        ui.post(this::updateWatchUi);
        if (pipAllowed()) setPictureInPictureParams(pipParams());
    }

    private void enterPip() {
        if (!pipAllowed() || (showingStats && !mini)) return;
        try {
            enterPictureInPictureMode(pipParams());
        } catch (RuntimeException e) {
            logNav("pip-failed", "app:" + e.getClass().getSimpleName());
        }
    }

    // ---------------------------------------------------------------- TurboViewer's own video player screen

    /** The player controls are TurboViewer's own unless the person switched them off (the web settings page saves look.ownPlayer). */
    private boolean ownPlayerOn() {
        try {
            String m = store.getMeta("look");
            if (m.isEmpty()) return true; JSONObject o = new JSONObject(m); return !o.optBoolean("playerChosen", false) || o.optBoolean("ownPlayer", true); // only the switch itself counts (round 21, same as normalizeLook)
        } catch (Exception e) {
            return true;
        }
    }

    private void setupWatch() {
        if (!ownPlayerOn()) return;
        WebSettings s = watchWeb.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        watchWeb.setBackgroundColor(android.graphics.Color.TRANSPARENT);
        watchWeb.setVerticalScrollBarEnabled(false);
        watchWeb.setOverScrollMode(View.OVER_SCROLL_NEVER);
        watchWeb.addJavascriptInterface(new WatchBridge(), "TVWatch");
        watchWeb.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return assets.shouldInterceptRequest(r.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, android.webkit.WebResourceError e) {
                if (r.isForMainFrame()) watchGiveUp();
            }
        });
        watchWeb.loadUrl(WATCH_URL);
        // not drawn after a few seconds: the page draws its own controls again (player-skin.ts)
        ui.postDelayed(() -> {
            if (!watchReady) watchGiveUp();
        }, 6000);
    }

    private int watchRetries;

    /** What YouTube's view is on right now (Policy.pageKind): also while a page is still loading, when it has not told us its path yet. */
    private String viewKind() {
        String k = Policy.pageKind(currentUrl);
        return k.equals("signin") || k.isEmpty() || currentPath.isEmpty() ? k : Policy.pageKind("https://m.youtube.com" + currentPath);
    }

    /** (24 Dec, owner: "stop mobile auto redirects to the m.youtube.com page ... it isn't actually functional as a fallback") A YouTube page that must not be
     *  shown: everything but Google's sign-in and a video or a Short, and those two only under our own screens (or with YouTube's chosen in Settings). */
    private boolean neverShown(String kind) {
        return kind.equals("list") || ((kind.equals("home") || kind.isEmpty()) && ownHome());
    }

    /** While YouTube's page is one we never show, or TurboViewer's player or Shorts screen is not ready on it, its view is not drawn (the app's background shows). */
    private void coverYoutube() {
        if (yt == null) return;
        String k = viewKind();
        boolean cover = !showingStats && !mini && !inPip
                && (neverShown(k) || (k.equals("shorts") && ownShortsOn() && !shortsUp()) || (k.equals("watch") && ownPlayerOn() && !watchUp()));
        float a = cover ? 0f : 1f;
        if (yt.getAlpha() != a) yt.setAlpha(a);
        // the main view sits under the Shorts one: hidden with it while the Shorts view is covered, or YouTube's page shows from underneath instead
        float host = cover && yt == ytShorts ? 0f : 1f;
        if (ytHost.getAlpha() != host) ytHost.setAlpha(host);
        if (yt == ytShorts && ytMain.getAlpha() != 1f) ytMain.setAlpha(1f);
    }

    /** Our player page did not load: try again, for good (owner: never YouTube's own page in its place). */
    private void watchGiveUp() {
        if (statsWatch) return; // the screen in our own page is up: the overlay page is not needed
        watchRetries++;
        watchReady = false;
        ui.postDelayed(() -> { watchWeb.loadUrl(WATCH_URL); ui.postDelayed(() -> { if (!watchReady) watchGiveUp(); }, 6000); }, watchRetries > 4 ? 8000 : 500);
        mark("watchUiRetry");
        coverYoutube();
    }

    /** Opening a /watch address: cover YouTube's own page at once with our screen's loading state. */
    private void beginWatchLoading(String path) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("^/watch\\?v=([\\w-]{6,20})").matcher(path);
        if (!m.find() || !watchUp() || !ownPlayerOn()) return;
        final String id = m.group(1);
        watchLoadingId = id;
        watchOn = false;
        toWatch("window.__tvWatchLoading&&__tvWatchLoading(" + JSONObject.quote(id) + ")");
        updateWatchUi();
        ui.postDelayed(() -> {
            if (id.equals(watchLoadingId)) {
                watchLoadingId = "";
                updateWatchUi();
            }
        }, 9000);
    }

    private void onWatchState(String json) {
        try {
            JSONObject o = new JSONObject(json);
            watchOn = o.optBoolean("on", false);
            watchPaused = o.optBoolean("paused", watchPaused);
            if (!watchLoadingId.isEmpty() && watchOn && watchLoadingId.equals(o.optString("id"))) watchLoadingId = "";
            if (watchOn) {
                watchTop = o.optInt("top", 0);
                watchHeight = o.optInt("h", 0);
            }
        } catch (Exception e) {
            return;
        }
        toWatch("window.__tvWatchState&&__tvWatchState(" + JSONObject.quote(json) + ")");
        updateWatchUi();
    }

    /** Lays the screen over the video (or over the corner player) and shows it only where it belongs. */
    private void updateWatchUi() {
        if (watchWeb == null || miniAnimating) return;
        if (statsWatch) {
            // the screen is part of YouTube's page: nothing to lay over it, no page to move up; it only needs to know its mode
            if (watchWeb.getVisibility() != View.GONE) watchWeb.setVisibility(View.GONE);
            String m = mini ? "mini" : ownFull ? "fs" : "full";
            if (!m.equals(docMode)) { docMode = m; toWatch("window.__tvWatchMode&&__tvWatchMode('" + m + "')"); }
            if (mini) refreshMiniUi();
            boolean onVideo = ownPlayerOn() && !inPip && (currentPath.startsWith("/watch") || !watchLoadingId.isEmpty()) && (mini || (yt == ytMain && !showingStats && yt.getVisibility() == View.VISIBLE));
            if (!onVideo && ownFull) setOwnFull(false, false);
            if (yt.getTranslationY() != 0f && !mini) yt.setTranslationY(0f);
            coverYoutube();
            applyLift();
            return;
        }
        boolean loading = !watchLoadingId.isEmpty();
        boolean show = watchReady && ownPlayerOn() && !inPip && (currentPath.startsWith("/watch") || loading) && (mini || (yt == ytMain && !showingStats && yt.getVisibility() == View.VISIBLE));
        if (show) {
            FrameLayout.LayoutParams lp;
            float d = getResources().getDisplayMetrics().density;
            if (mini) {
                FrameLayout.LayoutParams hp = (FrameLayout.LayoutParams) ytHost.getLayoutParams();
                lp = new FrameLayout.LayoutParams(hp.width, hp.height, Gravity.BOTTOM | Gravity.END);
                lp.setMargins(0, 0, hp.rightMargin, hp.bottomMargin);
            } else {
                // the whole screen: the video region where YouTube's video is, our own page above and below it (watch-ui.ts)
                lp = new FrameLayout.LayoutParams(-1, -1, Gravity.TOP);
            }
            FrameLayout.LayoutParams cur = (FrameLayout.LayoutParams) watchWeb.getLayoutParams();
            if (cur.width != lp.width || cur.height != lp.height || cur.topMargin != lp.topMargin || cur.rightMargin != lp.rightMargin || cur.bottomMargin != lp.bottomMargin || cur.gravity != lp.gravity) watchWeb.setLayoutParams(lp);
            watchWeb.evaluateJavascript("window.__tvWatchMode&&__tvWatchMode('" + (mini ? "mini" : ownFull ? "fs" : "full") + "')", null);
            if (mini) {
                watchWeb.setOutlineProvider(ytHost.getOutlineProvider());
                watchWeb.setClipToOutline(true);
                watchWeb.setElevation(0f); // order comes from bringToFront; an elevated see-through view showed its own shadow over the video
            } else {
                watchWeb.setClipToOutline(false);
                watchWeb.setElevation(0f);
            }
            watchWeb.bringToFront();
        }
        int want = show ? View.VISIBLE : View.GONE;
        if (watchWeb.getVisibility() != want) watchWeb.setVisibility(want);
        coverYoutube();
        // YouTube keeps its own top bar's height above the video; our screen starts the video at the very top, so the page is moved up by that much (owner: a gap where the bar was)
        if (!show && ownFull) setOwnFull(false, false);
        float ty = show && !mini && watchOn && !ownFull ? -watchTop * getResources().getDisplayMetrics().density : 0f;
        if (yt.getTranslationY() != ty) yt.setTranslationY(ty);
    }

    /** The player screen's commands that belong to the app (full screen, the corner player, a Short from Up next). True when handled here (or not readable). */
    private boolean watchAppCmd(String json) {
        try {
            JSONObject o = new JSONObject(json);
            String a = o.optString("a");
            if (a.equals("full")) { setOwnFull(!ownFull, true); return true; }
            String op = o.optString("path");
            if (a.equals("open") && op.matches("^/shorts/[\\w-]{6,20}$")) { // a Short in Up next opens in the Shorts screen, not in the video's view (owner: it glitched out)
                if (ownFull) setOwnFull(false, false);
                appScreen = "";
                goYoutube(op);
                return true;
            }
            if (a.equals("open") && op.length() <= 300 && Policy.pageKind("https://m.youtube.com" + op).equals("list")) { // the channel, a search: our own list, the video goes on in the corner
                if (ownFull) setOwnFull(false, false);
                openOwn(op);
                return true;
            }
            if (a.equals("mini") || a.equals("expand") || a.equals("close")) {
                if (ownFull) setOwnFull(false, false);
                miniCommand(a.equals("mini") ? "down" : a);
                return true;
            }
            return false;
        } catch (Exception e) {
            return true;
        }
    }

    /** Android's share sheet with the video's address (the id is checked; nothing else from the page goes in). */
    private void shareVideo(String id) {
        if (id == null || !id.matches("[\\w-]{6,20}")) return;
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "https://www.youtube.com/watch?v=" + id);
        try {
            startActivity(Intent.createChooser(send, null));
        } catch (Exception e) {
            logNav("share-failed", "app:" + e.getClass().getSimpleName());
        }
    }

    private final class WatchBridge {
        @JavascriptInterface
        public void cmd(String json) {
            if (json == null || json.length() > 600) return;
            ui.post(() -> {
                if (!watchAppCmd(json)) yt.evaluateJavascript("window.__tvWatchCmd&&__tvWatchCmd(" + JSONObject.quote(json) + ")", null);
            });
        }

        @JavascriptInterface
        public void ready() {
            ui.post(() -> {
                watchReady = true;
                watchWeb.evaluateJavascript("window.__tvTheme&&__tvTheme()", null);
                watchWeb.evaluateJavascript("window.__tvDockPad&&__tvDockPad(" + dockPadCss + ")", null);
                watchWeb.evaluateJavascript("window.__tvWatchFlags&&__tvWatchFlags(" + JSONObject.quote("{\"thumbs\":" + !"false".equals(store.getMeta("thumbs").trim()) + ",\"pics\":" + !"false".equals(store.getMeta("channelPics").trim()) + "}") + ")", null);
                String rel = feeds.get("watch");
                if (rel != null) watchWeb.evaluateJavascript("window.__tvWatchRelated&&__tvWatchRelated(" + JSONObject.quote(rel) + ")", null);
                updateWatchUi();
                mark("watchUi");
            });
        }

        /** Android's share sheet with the video's address (the id is checked; nothing else from the page goes in). */
        @JavascriptInterface
        public void share(String id) {
            ui.post(() -> shareVideo(id));
        }

        @JavascriptInterface
        public String appearance() {
            return store.getMeta("appearance");
        }
    }

    // ---------------------------------------------------------------- The themed corner player (not Android's picture in picture)

    /** Shrinks the playing video into a small window in the corner and shows our own Home around it. The YouTube page keeps its whole portrait layout (it is only scaled and
     *  clipped to the video strip, like fitPip does for the PiP window), so YouTube never sees a small or landscape window and keeps playing. */
    private void enterMini() {
        if (!startMini()) return;
        showHome(false);
        animateToMini();
        refreshPip();
        addEvent("{\"e\":\"mini-enter\"}");
    }

    /** The corner player starts (without choosing the screen around it): true when a video is on screen to shrink. Any dock tab pressed during a video does this first,
     *  so the video keeps playing in the corner instead of disappearing (owner: "I click home again and the video is just gone"). */
    private boolean startMini() {
        if (mini || showingStats || !currentPath.startsWith("/watch")) return false;
        mini = true;
        yt.evaluateJavascript("window.__tvMini&&__tvMini(true)", null);
        return true;
    }

    /** Pauses whatever is playing in the YouTube view and holds it (the Shorts script does not start it again by itself). */
    private void pauseYoutube() {
        yt.evaluateJavascript("(function(){var any=false;window.__tvPlayPauseAt=Date.now();document.querySelectorAll('video').forEach(function(v){if(!v.paused){v.pause();any=true;}});if(any)window.__tvHold=true;})()", null);
    }

    /** Next or previous Short: the video slides out a little as the step starts and slides in when the new Short is there (there was no motion at all). */
    private int shortsStepDir = 0;

    private void shortsStepStart(int dir) {
        shortsStepDir = dir;
        float h = yt.getHeight();
        yt.animate().cancel();
        // (17 Dec) the video goes on out the way the finger moved it (shortsDrag), the next Short comes in from the other side in shortsStepEnd
        yt.animate().translationY(-dir * h).setDuration(200).start();
        ui.postDelayed(this::shortsStepEnd, 1100); // never leave it out of view if the step did not happen
    }

    private void shortsStepEnd() {
        if (shortsStepDir == 0) return;
        int dir = shortsStepDir;
        shortsStepDir = 0;
        float h = yt.getHeight();
        yt.animate().cancel();
        yt.setTranslationY(dir * h * 0.3f);
        yt.animate().translationY(0f).alpha(1f).setDuration(240).start();
    }

    /** The video shrinks from the full video area into the corner window (the swipe down used to jump there with no motion). */
    private boolean miniAnimating;
    private android.animation.ValueAnimator miniAnim;

    /** The corner player: {page width, page height, width, height, edge gap}. (24 Dec, owner: "cuts the bottom in landscape") YouTube's page behind it always keeps
     *  the phone's upright shape: laid out as wide as a sideways phone, its 16:9 strip was taller than the screen and lost its lower part. */
    private int[] miniBox() {
        return Policy.miniBox(content.getWidth(), content.getHeight(), dp(12));
    }

    private void animateToMini() {
        final int pw = content.getWidth(), ph = content.getHeight();
        if (pw <= 0 || ph <= 0) {
            layoutMini();
            updateWatchUi();
            return;
        }
        final int[] box = miniBox();
        final int gw = box[0], mw = box[2], mh = box[3], m = box[4];
        // it starts from where the video is now, a swipe down included (videoMove)
        final float k0 = ytHost.getScaleX();
        final int w0 = Math.round((pw > ph ? ph * 16f / 9f : pw) * k0), h0 = Math.round(w0 * 9f / 16f), left0 = (pw - w0) / 2;
        final int top0 = Math.max(0, Math.round(ytHost.getTranslationY() + ytHost.getPivotY() * (1f - k0)));
        resetVideoMove();
        final int endLeft = pw - mw - m, endTop = ph - mh - m;
        yt.setTranslationY(0f);
        yt.setPivotX(0f);
        yt.setPivotY(0f);
        FrameLayout.LayoutParams page = (FrameLayout.LayoutParams) yt.getLayoutParams();
        if (page.width != gw || page.height != box[1]) yt.setLayoutParams(new FrameLayout.LayoutParams(gw, box[1]));
        yt.setOnTouchListener(watchReady || statsWatch ? (v, ev) -> true : null);
        final float r = dp(14);
        ytHost.setOutlineProvider(new android.view.ViewOutlineProvider() {
            @Override
            public void getOutline(View v, android.graphics.Outline o) {
                o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), r);
            }
        });
        ytHost.setClipToOutline(true);
        ytHost.setElevation(0f); // no shadow: on a dark theme it drew a dark box around the corner player (owner, round 22)
        yt.setVisibility(View.VISIBLE);
        ytHost.bringToFront();
        if (statsWatch) {
            docMode = "mini";
            toWatch("window.__tvWatchMode&&__tvWatchMode('mini')");
            showMiniUi(true);
        } else if (watchWeb != null && watchReady) {
            watchWeb.evaluateJavascript("window.__tvWatchMode&&__tvWatchMode('mini')", null);
            watchWeb.setVisibility(View.VISIBLE);
            watchWeb.bringToFront();
        }
        miniAnimating = true;
        android.animation.ValueAnimator a = android.animation.ValueAnimator.ofFloat(0f, 1f);
        miniAnim = a;
        a.setDuration(260);
        a.setInterpolator(new android.view.animation.DecelerateInterpolator(1.6f));
        a.addUpdateListener(an -> {
            float f = (Float) an.getAnimatedValue();
            int w = Math.round(w0 + (mw - w0) * f), h = Math.round(h0 + (mh - h0) * f);
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(w, h, Gravity.TOP | Gravity.START);
            lp.leftMargin = Math.round(left0 + (endLeft - left0) * f);
            lp.topMargin = Math.round(top0 + (endTop - top0) * f);
            ytHost.setLayoutParams(lp);
            if (watchWeb != null && !statsWatch) watchWeb.setLayoutParams(new FrameLayout.LayoutParams(lp));
            float k = w / (float) gw;
            yt.setScaleX(k);
            yt.setScaleY(k);
        });
        a.addListener(new android.animation.AnimatorListenerAdapter() {
            @Override
            public void onAnimationEnd(android.animation.Animator an) {
                miniAnimating = false;
                if (mini) {
                    layoutMini();
                    updateWatchUi();
                }
            }
        });
        a.start();
    }

    private void layoutMini() {
        int pw = content.getWidth(), ph = content.getHeight();
        if (pw <= 0 || ph <= 0) { content.post(this::layoutMini); return; }
        int[] box = miniBox();
        int mw = box[2], m = box[4];
        float k = mw / (float) box[0];
        resetVideoMove();
        FrameLayout.LayoutParams hp = new FrameLayout.LayoutParams(mw, box[3], Gravity.BOTTOM | Gravity.END);
        hp.setMargins(0, 0, m, m);
        if (ytHost.getLayoutParams().width != mw || ytHost.getLayoutParams().height != hp.height) ytHost.setLayoutParams(hp);
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) yt.getLayoutParams();
        if (lp.width != box[0] || lp.height != box[1]) yt.setLayoutParams(new FrameLayout.LayoutParams(box[0], box[1]));
        yt.setPivotX(0f); yt.setPivotY(0f); yt.setScaleX(k); yt.setScaleY(k);
        // the corner window is not a scrolling page: touches are swallowed (our own screen over it handles taps), so dragging on it never scrolls the video page (owner: the miniplayer scrolled)
        yt.setOnTouchListener(watchReady || statsWatch ? (v, ev) -> true : null);
        final float r = dp(14);
        ytHost.setOutlineProvider(new android.view.ViewOutlineProvider() {
            @Override
            public void getOutline(View v, android.graphics.Outline o) {
                o.setRoundRect(0, 0, v.getWidth(), v.getHeight(), r);
            }
        });
        ytHost.setClipToOutline(true);
        ytHost.setElevation(0f); // no shadow (owner, rounds 22-23): a shadow behind a see-through view shows through it
        yt.setVisibility(View.VISIBLE);
        ytHost.bringToFront();
        if (statsWatch) showMiniUi(true);
    }

    // ---- (2026-12-16) the corner player's buttons: drawn by the app on the corner window itself (the player screen is in the stats page, under it)
    private FrameLayout miniUi;
    private android.widget.TextView miniPlay;

    private android.widget.TextView miniButton(String text, int gravity) {
        android.widget.TextView b = new android.widget.TextView(this);
        b.setText(text);
        b.setTextColor(0xFFFFFFFF);
        b.setTextSize(16f);
        b.setGravity(Gravity.CENTER);
        android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
        bg.setShape(android.graphics.drawable.GradientDrawable.OVAL);
        bg.setColor(0x99000000);
        b.setBackground(bg);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(dp(36), dp(36), gravity);
        lp.setMargins(dp(6), dp(6), dp(6), dp(6));
        b.setLayoutParams(lp);
        return b;
    }

    private void showMiniUi(boolean on) {
        if (!on) {
            if (miniUi != null && miniUi.getParent() != null) ((android.view.ViewGroup) miniUi.getParent()).removeView(miniUi);
            return;
        }
        if (miniUi == null) {
            miniUi = new FrameLayout(this);
            miniUi.setOnClickListener(v -> miniCommand("expand"));
            miniPlay = miniButton("\u275A\u275A", Gravity.TOP | Gravity.START);
            miniPlay.setOnClickListener(v -> { if (yt != null) yt.evaluateJavascript("window.__tvWatchCmd&&__tvWatchCmd('{\"a\":\"toggle\"}')", null); });
            android.widget.TextView close = miniButton("\u2715", Gravity.TOP | Gravity.END);
            close.setOnClickListener(v -> miniCommand("close"));
            miniUi.addView(miniPlay);
            miniUi.addView(close);
        }
        if (miniUi.getParent() != ytHost) {
            if (miniUi.getParent() != null) ((android.view.ViewGroup) miniUi.getParent()).removeView(miniUi);
            ytHost.addView(miniUi, new FrameLayout.LayoutParams(-1, -1));
        }
        miniUi.bringToFront();
        refreshMiniUi();
    }

    private void refreshMiniUi() {
        if (miniPlay != null) miniPlay.setText(watchPaused ? "\u25B6" : "\u275A\u275A");
    }

    private boolean pipFromMini;

    private void exitMini() {
        if (!mini) return;
        mini = false;
        if (miniAnim != null) miniAnim.cancel();
        yt.setOnTouchListener(null);
        showMiniUi(false);
        ui.post(this::applyLift); // the player-only layout stays when the video screen comes back, and goes otherwise
        ytHost.setOutlineProvider(null);
        ytHost.setClipToOutline(false);
        ytHost.setElevation(0f);
        ytHost.setLayoutParams(new FrameLayout.LayoutParams(-1, -1));
        yt.setScaleX(1f);
        yt.setScaleY(1f);
        yt.setLayoutParams(new FrameLayout.LayoutParams(-1, -1));
        ytShorts.bringToFront(); // the corner player had put the main view's host above the Shorts view (2026-12-15)
        shortsWeb.bringToFront(); // the YouTube view goes back under our own screens
        watchWeb.bringToFront();
        stats.bringToFront();
        ui.post(this::updateWatchUi);
        addEvent("{\"e\":\"mini-exit\"}");
    }

    /** The corner player's own buttons (called by the page): swipe down, tap to expand, close. */
    private void miniCommand(String cmd) {
        if ("down".equals(cmd)) { if (ownFull) setOwnFull(false, false); enterMini(); }
        else if ("expand".equals(cmd)) { if (mini) show(false); }
        else if ("close".equals(cmd) && mini) {
            yt.evaluateJavascript("document.querySelectorAll('video').forEach(function(v){v.pause()});window.__tvGo?__tvGo('/'):location.assign('/')", null);
            exitMini();
            yt.setVisibility(View.INVISIBLE);
        }
    }

    /** Turning the phone sideways on the video screen goes full screen; turning it back leaves full screen (owner). */
    @Override
    public void onConfigurationChanged(Configuration cfg) {
        super.onConfigurationChanged(cfg);
        boolean land = cfg.orientation == Configuration.ORIENTATION_LANDSCAPE;
        boolean onVideo = (statsWatch ? currentPath.startsWith("/watch") && !showingStats : watchWeb != null && watchWeb.getVisibility() == View.VISIBLE) && !mini && !inPip && yt == ytMain;
        if (land && onVideo && customView == null && !ownFull) setOwnFull(true, false);
        else if (!land && ownFull) setOwnFull(false, false);
        else if (!land && customView != null) yt.evaluateJavascript("document.exitFullscreen&&document.exitFullscreen()", null);
        addEvent("{\"e\":\"rotate\",\"land\":" + land + ",\"video\":" + onVideo + "}");
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        addEvent("{\"e\":\"leave-hint\",\"playing\":" + playing + ",\"stats\":" + showingStats + "}");
        // Android 12+ enters by itself (auto-enter); older versions are asked here.
        if (Build.VERSION.SDK_INT < 31 && playing && (!showingStats || mini) && Prefs.sp(this).getBoolean("pipAuto", true)) enterPip();
    }

    /** Width of the page before PiP, in px (kept so the page is never laid out narrower than the phone). */
    private int pagePxW = 0;

    private void fitPip() {
        if (mini && !inPip) { layoutMini(); return; }
        int pw = content.getWidth(), ph = content.getHeight();
        if (!inPip || pw <= 0 || ph <= 0) {
            if (yt.getScaleX() != 1f || yt.getLayoutParams().width != -1) {
                yt.setScaleX(1f); yt.setScaleY(1f);
                yt.setLayoutParams(new FrameLayout.LayoutParams(-1, -1));
            }
            if (!inPip && pw > 0) pagePxW = pw;
            return;
        }
        int w = Math.max(pw, pagePxW > 0 ? pagePxW : pw), h = Math.max(1, Math.round(w * (ph / (float) pw)));
        // Round 15: the report showed a landscape video pausing ~160 ms after PiP starts, again after every resume, while portrait Shorts kept playing. The only
        // difference in the page was its shape: laid out wider than tall, mobile YouTube treats the window as "landscape, go full screen", which cannot work here.
        // So the page keeps a PORTRAIT layout (at least 10% taller than wide); the video is drawn as a landscape strip at its top (--tv-pip-ar, below) and the
        // window shows that strip (the WebView is scaled to the window's width and clipped).
        float ar = ph / (float) pw;
        if (h < Math.round(w * 1.1f)) h = Math.round(w * 1.1f);
        yt.evaluateJavascript("window.__tvPipAr&&__tvPipAr(" + ar + ")", null);
        float k = pw / (float) w;
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) yt.getLayoutParams();
        if (lp.width != w || lp.height != h) yt.setLayoutParams(new FrameLayout.LayoutParams(w, h));
        yt.setPivotX(0f); yt.setPivotY(0f); yt.setScaleX(k); yt.setScaleY(k);
        addEvent("{\"e\":\"pip-fit\",\"pw\":" + pw + ",\"ph\":" + ph + ",\"w\":" + w + ",\"h\":" + h + "}");
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPip, Configuration cfg) {
        super.onPictureInPictureModeChanged(isInPip, cfg);
        if (isInPip && content.getWidth() > 0 && pagePxW == 0) pagePxW = content.getWidth();
        inPip = isInPip;
        // round 24: Home pressed while the corner player plays goes to system PiP; the corner player gives the video back first and comes back after
        if (isInPip && mini) { pipFromMini = true; show(false); }
        else if (!isInPip && pipFromMini) { pipFromMini = false; ui.postDelayed(() -> { if (!mini && !inPip) enterMini(); }, 150); }
        fitPip();
        dockBox.setVisibility(isInPip || ownFull ? View.GONE : View.VISIBLE);
        updateShortsUi();
        updateWatchUi();
        yt.evaluateJavascript("window.__tvPip&&__tvPip(" + isInPip + ")", null);
        if (isInPip) {
            if (Build.VERSION.SDK_INT >= 33) registerReceiver(pipReceiver, pipFilter(), Context.RECEIVER_NOT_EXPORTED);
            else registerReceiver(pipReceiver, pipFilter());
        } else {
            try {
                unregisterReceiver(pipReceiver);
            } catch (IllegalArgumentException ignored) {
                // not registered
            }
        }
    }

    // ---------------------------------------------------------------- Diagnostics (only ever read by the stats page when the person sends a report)

    private final long startedAt = android.os.SystemClock.elapsedRealtime();
    private final java.util.LinkedHashMap<String, Long> timings = new java.util.LinkedHashMap<>();
    private volatile String lastProbe = "";

    private volatile long shortsTapAt;
    private final java.util.ArrayDeque<String> events = new java.util.ArrayDeque<>();

    private void addEvent(String json) {
        synchronized (events) {
            if (events.size() >= 60) events.removeFirst();
            events.addLast(json);
            // kept across restarts: a report sent after the app was reopened still has what happened before (round 13: the PiP events were lost)
            Prefs.sp(this).edit().putString("diagEvents", new org.json.JSONArray(events).toString()).apply();
        }
    }

    private void restoreEvents() {
        try {
            org.json.JSONArray a = new org.json.JSONArray(Prefs.sp(this).getString("diagEvents", "[]"));
            synchronized (events) {
                for (int i = Math.max(0, a.length() - 50); i < a.length(); i++) events.addLast(a.getString(i));
                events.addLast("{\"e\":\"app-restarted\"}");
            }
        } catch (org.json.JSONException ignored) {
            // nothing kept
        }
    }

    private synchronized void mark(String what) {
        if (!timings.containsKey(what)) timings.put(what, android.os.SystemClock.elapsedRealtime() - startedAt);
    }

    private synchronized String diagnosticsJson() {
        try {
            JSONObject o = new JSONObject();
            o.put("app", "TurboViewer");
            o.put("version", BuildConfig.VERSION_NAME);
            o.put("sdk", Build.VERSION.SDK_INT);
            try {
                android.content.pm.PackageInfo wv = WebView.getCurrentWebViewPackage();
                if (wv != null) o.put("webview", wv.versionName);
            } catch (RuntimeException ignored) {
                // unknown
            }
            android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
            o.put("screen", dm.widthPixels + "x" + dm.heightPixels + "@" + dm.density);
            JSONObject t = new JSONObject();
            for (java.util.Map.Entry<String, Long> e : timings.entrySet()) t.put(e.getKey(), e.getValue());
            o.put("timings", t);
            org.json.JSONArray nav = new org.json.JSONArray();
            synchronized (MainActivity.class) {
                for (String n : navLog) nav.put(n);
            }
            o.put("nav", nav);
            if (!lastProbe.isEmpty()) o.put("probes", new JSONObject(lastProbe));
            org.json.JSONArray ev = new org.json.JSONArray();
            synchronized (events) {
                for (String e : events) {
                    try {
                        ev.put(new JSONObject(e));
                    } catch (Exception ignored) {
                        // not an object: leave it out
                    }
                }
            }
            o.put("events", ev);
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    private final class RecorderBridge {
        private final WebView owner;

        RecorderBridge(WebView owner) {
            this.owner = owner;
        }

        /** The default quality chosen in YouTube's own player menu (quality-menu.ts): a known level only, kept in the look like the setting in Settings. */
        @JavascriptInterface
        public void setQuality(String q) {
            if (q == null || !q.matches("auto|hd2160|hd1440|hd1080|hd720|large|medium|small|tiny")) return;
            ui.post(() -> {
                try {
                    String lj = lookJson();
                    JSONObject look = lj.equals("null") ? new JSONObject() : new JSONObject(lj);
                    look.put("quality", q);
                    store.setMeta("look", look.toString());
                    pushLook();
                    if (statsLoaded) stats.evaluateJavascript("window.__tvReload&&__tvReload()", null);
                } catch (Exception e) {
                    // keep the old look
                }
            });
        }

        @JavascriptInterface
        public void probe(String json) {
            if (json != null && json.length() < 60000) lastProbe = json;
        }

        /** Something the page scripts did or saw (a Short that started muted, a refused play()), as a small JSON object. */
        @JavascriptInterface
        public void event(String json) {
            if (json != null && json.length() < 600) addEvent(json);
        }

        /** The title, channel, counts and description of the video on screen, and its comments, for the app's own video screen. */
        @JavascriptInterface
        public void watchInfo(String json) {
            if (json == null || json.length() > 20_000 || owner != yt) return;
            ui.post(() -> {
                toWatch("window.__tvWatchInfo&&__tvWatchInfo(" + JSONObject.quote(json) + ")");
            });
        }

        @JavascriptInterface
        public void watchComments(String json) {
            if (json == null || json.length() > 400_000 || owner != yt) return;
            ui.post(() -> {
                toWatch("window.__tvWatchComments&&__tvWatchComments(" + JSONObject.quote(json) + ")");
            });
        }

        /** The answer to a ytAct. */
        @JavascriptInterface
        public void actDone(String json) {
            if (json == null || json.length() > 2_000_000) return;
            ui.post(() -> stats.evaluateJavascript("window.__tvActDone&&__tvActDone(" + JSONObject.quote(json) + ")", null));
        }

        /** The video's state from the page (watch-page.ts), for the app's own player screen. */
        @JavascriptInterface
        public void watch(String json) {
            if (json == null || json.length() > 4000 || owner != yt) return;
            ui.post(() -> onWatchState(json));
        }

        /** The page's player asked for the corner player ("down" = swiped down, "expand", "close"). */
        @JavascriptInterface
        public void mini(String cmd) {
            if (cmd == null || cmd.length() > 12 || owner != yt) return;
            runOnUiThread(() -> miniCommand(cmd));
        }

        @JavascriptInterface
        public void playback(boolean isPlaying, int w, int h) {
            if (owner != yt) return;
            playing = isPlaying;
            if (isPlaying && shortsTapAt > 0 && currentUrl.contains("/shorts")) {
                long ms = android.os.SystemClock.elapsedRealtime() - shortsTapAt;
                shortsTapAt = 0;
                addEvent("{\"e\":\"shorts-tap-to-playing\",\"ms\":" + ms + "}");
            }
            videoW = w;
            videoH = h;
            runOnUiThread(MainActivity.this::refreshPip);
        }

        @JavascriptInterface
        public void nav(String path) {
            if (path == null || path.length() > 200 || !path.startsWith("/")) return; // "blank" is no page of YouTube's
            if (owner == ytFeed) return; // the background Home only feeds our Home's list
            if (owner == ytMain) pathMain = path;
            else pathShorts = path;
            // the Shorts view went to YouTube's own Home (a swipe past the first Short, or YouTube's own way out): never show that page (owner, round 22:
            // "switched me back to the (non TurboViewer) home tab without asking"). The Shorts view goes back to its Short, and the Shorts screen stays.
            if (owner == ytShorts && (path.equals("/") || path.isEmpty())) {
                runOnUiThread(() -> {
                    boolean back = ytShorts.canGoBack(), shown = yt == ytShorts;
                    if (back) ytShorts.goBack();
                    else { urlShorts = ""; if (shown) showHome(false); } // nothing to go back to: our Home, and the next Shorts tap loads Shorts again
                    addEvent("{\"e\":\"shorts-left\",\"back\":" + back + ",\"shown\":" + shown + "}");
                });
                return;
            }
            if (owner != yt) return;
            boolean wasShorts = currentPath.startsWith("/shorts");
            currentPath = path;
            runOnUiThread(() -> {
                highlight(path);
                // YouTube's own Home must never be what the person sees (owner): it goes to ours
                // nor any other page of its own (a channel, a list, whatever it moved to by itself): ours opens for it
                String k = viewKind();
                if (!showingStats && !mini && yt == ytMain && neverShown(k)) {
                    addEvent("{\"e\":\"yt-page\",\"kind\":\"" + k + "\"}");
                    String to = k.equals("list") ? Policy.appPath(yt.getUrl()) : null;
                    if (to == null) showHome(false); else openOwn(to);
                    return;
                }
                if (mini && !path.startsWith("/watch")) { // YouTube went to its own Home (its own mini player): never show that, close the corner player
                    yt.evaluateJavascript("document.querySelectorAll('video').forEach(function(v){v.pause()})", null);
                    exitMini();
                    yt.setVisibility(View.INVISIBLE);
                }
                if (wasShorts && path.startsWith("/shorts")) shortsStepEnd();
                if (wasShorts != path.startsWith("/shorts")) refreshPip(); // previous/next Short buttons come and go with Shorts
                updateShortsUi();
                updateWatchUi();
            });
            mark("firstNav");
        }

        /** The Short on screen (shorts-page.ts), for the app's own Shorts screen. */
        @JavascriptInterface
        public void shorts(String json) {
            if (json == null || json.length() > 8000 || owner != yt) return;
            ui.post(() -> {
                toShorts("window.__tvShortsState&&__tvShortsState(" + JSONObject.quote(json) + ")");
            });
        }

        /** A page of comments the YouTube side loaded for the app's Shorts screen. */
        @JavascriptInterface
        public void shortsComments(String json) {
            if (json == null || json.length() > 400_000 || owner != yt) return;
            ui.post(() -> {
                toShorts("window.__tvShortsComments&&__tvShortsComments(" + JSONObject.quote(json) + ")");
            });
        }

        /** A feed page's cards as our own list (feed-collect.ts): kept in memory for our Home, never stored or sent anywhere. */
        @JavascriptInterface
        public void feed(String page, String json) {
            if (page == null || json == null || json.length() > 1_000_000 || !page.matches("home|subscriptions|search|channel|watch|playlist|history|playlists")) return;
            feeds.put(page, json);
            if (page.equals("watch")) ui.post(() -> {
                toWatch("window.__tvWatchRelated&&__tvWatchRelated(" + JSONObject.quote(json) + ")");
            });
            if (!page.equals("watch") && !page.equals("home")) runOnUiThread(() -> {
                if (showingStats) stats.evaluateJavascript("window.__tvList&&window.__tvList(" + JSONObject.quote(page) + ")", null);
            });
            if (page.equals("home")) runOnUiThread(() -> {
                endWarmHome();
                if (showingStats && appScreen.equals("home")) stats.evaluateJavascript("window.__tvFeed&&window.__tvFeed()", null);
            });
        }

        @JavascriptInterface
        public void post(String json) {
            if (json == null || recordOff() || !store.putOne(json)) return; // (16 Dec) recording switched off in History
            long now = System.currentTimeMillis();
            if (now - lastNotify < 2000) return;
            lastNotify = now;
            runOnUiThread(MainActivity.this::tellStats);
        }
    }

    /** (16 Dec, owner) recording switched off in the History tab (meta recordOff, written by the stats page) */
    private boolean recordOff() {
        String v = store.getMeta("recordOff");
        return v != null && v.trim().equals("true");
    }

    // ---------------------------------------------------------------- Stats

    private void setupStats() {
        WebSettings s = stats.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        stats.setBackgroundColor(pageBg);
        stats.addJavascriptInterface(new StatsBridge(), "TVNative");

        stats.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return assets.shouldInterceptRequest(r.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if ("appassets.androidplatform.net".equals(u.getHost())) return false;
                String host = u.getHost();
                if (Policy.allowedHost(host) && (host.equals("youtu.be") || host.equals("youtube.com") || host.endsWith(".youtube.com"))) {
                    String link = Policy.appPath(u.toString());
                    if (link != null) openLink(link); // a video in the history opens on the video screen
                } else if ("https".equals(u.getScheme()) || "http".equals(u.getScheme())) {
                    openExternal(u.toString());
                }
                return true;
            }
        });

        stats.setWebChromeClient(new WebChromeClient() {
            /** The QR scanner of the pairing card: the camera, only for our own page, only after Android's own question. */
            @Override
            public void onPermissionRequest(android.webkit.PermissionRequest r) {
                boolean ours = "appassets.androidplatform.net".equals(r.getOrigin().getHost()) && java.util.Arrays.asList(r.getResources()).contains(android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE);
                if (!ours) { r.deny(); return; }
                if (checkSelfPermission(android.Manifest.permission.CAMERA) == android.content.pm.PackageManager.PERMISSION_GRANTED) { r.grant(new String[]{android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE}); return; }
                if (cameraAsk != null) cameraAsk.deny();
                cameraAsk = r;
                requestPermissions(new String[]{android.Manifest.permission.CAMERA}, REQ_CAMERA);
            }

            // A WebView draws no JavaScript dialogs unless the app does: without these, every confirm() would answer "no".
            @Override
            public boolean onJsAlert(WebView v, String url, String message, JsResult r) {
                new AlertDialog.Builder(MainActivity.this).setMessage(message).setPositiveButton("OK", (d, w) -> r.confirm()).setOnCancelListener(d -> r.confirm()).show();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView v, String url, String message, JsResult r) {
                new AlertDialog.Builder(MainActivity.this).setMessage(message)
                        .setPositiveButton("OK", (d, w) -> r.confirm()).setNegativeButton("Cancel", (d, w) -> r.cancel())
                        .setOnCancelListener(d -> r.cancel()).show();
                return true;
            }

            @Override
            public boolean onJsPrompt(WebView v, String url, String message, String def, JsPromptResult r) {
                EditText input = new EditText(MainActivity.this);
                input.setText(def);
                new AlertDialog.Builder(MainActivity.this).setMessage(message).setView(input)
                        .setPositiveButton("OK", (d, w) -> r.confirm(input.getText().toString())).setNegativeButton("Cancel", (d, w) -> r.cancel())
                        .setOnCancelListener(d -> r.cancel()).show();
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), REQ_FILE);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
    }

    /** True while the stats page is the screen the person is on (our Home, You, Stats, Settings). */
    private boolean statsWanted = true; // the view starts drawn
    /** (2026-12-15, owner: "The toolbar 2.2.0 doesnt draw on top of everything on mobile") the feedback toolbar plugin draws in the stats page,
     * which is GONE or under the YouTube and Twitch views on the video, Shorts and Twitch screens. When the page reports toolbar boxes, the stats
     * view stays drawn above every sibling with a see-through background and only the toolbar shown (html.tv-lifted); touches outside the boxes
     * pass through. Boxes are in view pixels: [left, top, right, bottom] four at a time. */
    private float[] liftBoxes = new float[0];
    private boolean lifted = false, toolbarOnly = false;

    private boolean inLift(float x, float y) {
        float[] b = liftBoxes;
        for (int i = 0; i + 3 < b.length; i += 4) if (x >= b[i] && y >= b[i + 1] && x <= b[i + 2] && y <= b[i + 3]) return true;
        return false;
    }

    /** (2026-12-16) Which of our screens the stats page shows over the YouTube view ('' for none): the player or the Shorts screen, drawn in our own page
     *  with a see-through gap where the video is; the YouTube view under it shows only its video (the player-only layout, native.js __tvMini). */
    private String screenKind() {
        if (statsWanted || mini || inPip || yt == null || (twWeb != null && twWeb.getVisibility() == View.VISIBLE)) return "";
        if (yt == ytShorts) return statsShorts && ownShortsOn() && viewKind().equals("shorts") ? "shorts" : "";
        return statsWatch && ownPlayerOn() && (viewKind().equals("watch") || !watchLoadingId.isEmpty()) ? "watch" : "";
    }

    private String screenSent = "";
    private boolean soloSent = false;

    private void applyLift() {
        String screen = screenKind();
        if (!screen.equals(screenSent)) {
            screenSent = screen;
            stats.evaluateJavascript("window.__tvScreen&&__tvScreen('" + screen + "')", null);
            addEvent("{\"e\":\"screen\",\"kind\":\"" + screen + "\"}");
        }
        // the YouTube view shows only its player while our player screen (or the corner player) is up
        boolean solo = !inPip && !ownFull && (mini || screen.equals("watch"));
        if (solo != soloSent && ytMain != null) {
            soloSent = solo;
            ytMain.evaluateJavascript("window.__tvMini&&__tvMini(" + solo + ")", null);
        }
        boolean over = !screen.isEmpty();
        boolean lift = !statsWanted && !over && liftBoxes.length > 0;
        if ((lift || over) != lifted) {
            lifted = lift || over;
            stats.setBackgroundColor(lifted ? android.graphics.Color.TRANSPARENT : pageBg);
        }
        if (lift != toolbarOnly) {
            toolbarOnly = lift;
            stats.evaluateJavascript("window.__tvLift&&window.__tvLift(" + lift + ")", null);
            addEvent("{\"e\":\"toolbar-lift\",\"on\":" + lift + "}");
        }
        stats.setOutlineProvider(null); // no shadow from the raised view
        stats.setTranslationZ(lift || over ? 60f : 0f);
        stats.setVisibility(statsWanted || lift || over ? View.VISIBLE : View.GONE);
    }

    // ---------- a comment's own buttons (24 Dec) ----------
    /** YouTube's desktop page of the video on screen, never shown and never playing: the phone site's comments have no buttons to press. It shares the
     *  sign-in. Made at the first press, opened at that comment (lc=), and emptied when it has not been used for a while. */
    private WebView ytActs;
    private String actsVideo = "";
    private final Runnable actsIdle = () -> { if (ytActs != null) { actsVideo = ""; ytActs.loadUrl("about:blank"); } };

    private void commentCmd(String json) {
        String v, cid;
        try {
            JSONObject o = new JSONObject(json);
            v = o.optString("v");
            cid = o.optString("cid");
        } catch (Exception e) {
            return;
        }
        if (!v.matches("[\\w-]{6,20}") || !cid.matches("[\\w.-]{0,130}")) return;
        if (ytActs == null) {
            ytActs = new WebView(this);
            WebSettings ws = ytActs.getSettings();
            ws.setJavaScriptEnabled(true);
            ws.setDomStorageEnabled(true);
            ws.setAllowFileAccess(false);
            ws.setAllowContentAccess(false);
            ws.setMediaPlaybackRequiresUserGesture(true);
            ws.setUserAgentString(Policy.desktopUserAgent(ws.getUserAgentString()));
            ytActs.addJavascriptInterface(new CommentBridge(), "TVBridge");
            ytActs.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
                    return !"www.youtube.com".equals(r.getUrl().getHost()); // this view goes nowhere else
                }

                @Override
                public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest r) {
                    String u = r.getUrl().toString(), accept = r.getRequestHeaders() == null ? null : r.getRequestHeaders().get("Accept");
                    boolean drop = !r.isForMainFrame() && (Policy.unusedOnCoveredPage(u, accept) || (r.getUrl().getHost() != null && r.getUrl().getHost().endsWith(".googlevideo.com")));
                    return drop ? new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0])) : null;
                }
            });
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) WebViewCompat.addDocumentStartJavaScript(ytActs, asset("web/comment-acts.js"), Collections.singleton("https://www.youtube.com"));
            content.addView(ytActs, 0, new FrameLayout.LayoutParams(-1, -1)); // under everything, but laid out: YouTube loads comments only then
        }
        ui.removeCallbacks(actsIdle);
        ui.postDelayed(actsIdle, 5 * 60 * 1000);
        if (!v.equals(actsVideo)) {
            actsVideo = v;
            ytActs.loadUrl("https://www.youtube.com/watch?v=" + v + (cid.isEmpty() ? "" : "&lc=" + cid));
        }
        actWhenReady(json, v, 60);
    }

    private void actWhenReady(String json, String v, int tries) {
        if (ytActs == null || !v.equals(actsVideo)) return;
        // the address too: the page before this one may still be there for a moment
        ytActs.evaluateJavascript("!!window.__tvCommentAct&&location.search.indexOf(" + JSONObject.quote("v=" + v) + ")>0", ok -> {
            if ("true".equals(ok)) ytActs.evaluateJavascript("window.__tvCommentAct(" + JSONObject.quote(json) + ")", null);
            else if (tries > 0) ui.postDelayed(() -> actWhenReady(json, v, tries - 1), 250);
        });
    }

    private final class CommentBridge {
        /** What YouTube's button said after the press (yt-comments.ts). */
        @JavascriptInterface
        public void commentDone(String json) {
            if (json == null || json.length() > 600) return;
            ui.post(() -> toWatch("window.__tvWatchComments&&__tvWatchComments(" + JSONObject.quote(json) + ")"));
        }
    }

    // ---------- the local network, for the page (pairing and linked devices) ----------
    private final java.util.Map<Integer, String> lanAnswers = new java.util.concurrent.ConcurrentHashMap<>(), linkAsked = new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.Map<Integer, java.util.concurrent.SynchronousQueue<String>> linkWaiting = new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.concurrent.atomic.AtomicInteger linkSeq = new java.util.concurrent.atomic.AtomicInteger();

    private void lanDone(int n, String answer) {
        if (answer != null) lanAnswers.put(n, answer);
        ui.post(() -> stats.evaluateJavascript("window.__tvLanDone&&__tvLanDone(" + n + "," + (answer != null) + ")", null));
    }

    /** A linked device sent its part: the page opens it, merges it and seals ours (link-sync.ts). Runs on the server's thread, which waits. */
    private String linkAnswer(String body) {
        int n = linkSeq.incrementAndGet();
        java.util.concurrent.SynchronousQueue<String> q = new java.util.concurrent.SynchronousQueue<>();
        linkAsked.put(n, body);
        linkWaiting.put(n, q);
        ui.post(() -> { loadStatsOnce(); stats.evaluateJavascript("window.__tvLinkAsk?(__tvLinkAsk(" + n + "),1):TVNative.linkReply(" + n + ",'')", null); });
        try {
            String a = q.poll(80, java.util.concurrent.TimeUnit.SECONDS);
            return a == null ? "" : a;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return "";
        } finally {
            linkAsked.remove(n);
            linkWaiting.remove(n);
        }
    }

    /** What the stats page may call. It is only ever given our own files (the page cannot navigate anywhere else with this object). */
    private final class StatsBridge {
        /** (2026-12-16) The player or Shorts screen in this page has drawn and listens (app-android.ts). */
        @JavascriptInterface
        public void uiReady(String kind) {
            if (!"watch".equals(kind) && !"shorts".equals(kind)) return;
            ui.post(() -> onDocReady(null, kind));
        }

        /** (17 Dec) The finger dragging the Shorts screen (CSS px, + is down): YouTube's Shorts view, which shows the video under our page, moves with it;
         *  ms > 0 animates there (the drag let go). Ignored while a step to the next Short is moving the view. */
        @JavascriptInterface
        public void shortsDrag(float dy, int ms) {
            if (Float.isNaN(dy) || Math.abs(dy) > 10000 || ms < 0 || ms > 1000) return;
            ui.post(() -> {
                if (yt != ytShorts || ytShorts == null || shortsStepDir != 0) return;
                float px = dy * getResources().getDisplayMetrics().density;
                ytShorts.animate().cancel();
                if (ms > 0) ytShorts.animate().translationY(px).alpha(1f).setDuration(ms).start();
                else { ytShorts.setAlpha(1f); ytShorts.setTranslationY(px); }
            });
        }

        /** (24 Dec) A swipe on the video moves YouTube's view with our page's video box: y and pivotY in CSS px, scale around the middle of the video;
         *  ms > 0 animates there. */
        @JavascriptInterface
        public void videoMove(float y, float scale, float pivotY, int ms) {
            if (Float.isNaN(y) || Math.abs(y) > 10000 || !(scale >= 0.3f && scale <= 2f) || Float.isNaN(pivotY) || ms < 0 || ms > 1000) return;
            ui.post(() -> {
                if (yt != ytMain || !statsWatch || mini || miniAnimating || inPip) return;
                float d = getResources().getDisplayMetrics().density;
                ytHost.animate().cancel();
                ytHost.setPivotX(ytHost.getWidth() / 2f);
                ytHost.setPivotY(pivotY * d);
                if (ms > 0) ytHost.animate().translationY(y * d).scaleX(scale).scaleY(scale).setDuration(ms).setInterpolator(new android.view.animation.PathInterpolator(.2f, .7f, .3f, 1f)).start();
                else { ytHost.setTranslationY(y * d); ytHost.setScaleX(scale); ytHost.setScaleY(scale); }
            });
        }

        /** A command from the player or Shorts screen: the app's own part (full screen, the corner player, a Short from Up next) here, the rest to the YouTube view. */
        @JavascriptInterface
        public void uiCmd(String kind, String json) {
            if (json == null || json.length() > 16000) return; // a reply's token or a comment's text is long (600 dropped them)
            ui.post(() -> {
                if ("watch".equals(kind)) {
                    if (!deskSite && json.startsWith("{\"a\":\"cact\"")) { commentCmd(json); return; } // on the desktop site the video's own page has the buttons
                    if (json.length() > 600 || !watchAppCmd(json)) ytMain.evaluateJavascript("window.__tvWatchCmd&&__tvWatchCmd(" + JSONObject.quote(json) + ")", null);
                } else if ("shorts".equals(kind)) {
                    if (json.contains("\"next\"")) shortsStepStart(1);
                    else if (json.contains("\"prev\"")) shortsStepStart(-1);
                    ytShorts.evaluateJavascript("window.__tvShortsCmd&&__tvShortsCmd(" + JSONObject.quote(json) + ")", null);
                }
            });
        }

        /** Android's share sheet for the video or Short on screen (the id is checked; nothing else from the page goes in). */
        @JavascriptInterface
        public void uiShare(String kind, String id) {
            if (id == null || !id.matches("[\\w-]{6,20}")) return;
            ui.post(() -> {
                if ("watch".equals(kind)) { shareVideo(id); return; }
                Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "https://youtube.com/shorts/" + id);
                try { startActivity(Intent.createChooser(send, null)); } catch (Exception e) { logNav("share-failed", "app:" + e.getClass().getSimpleName()); }
            });
        }

        /** (round 23) Which home-screen entries are on: {"youtube":bool,"twitch":bool}. */
        @JavascriptInterface
        public String entries() {
            return "{\"youtube\":" + entryOn("YouTubeEntry") + ",\"twitch\":" + entryOn("TwitchEntry") + "}";
        }

        /** (round 23) Turns a home-screen entry on or off (the launcher may take a moment to show the change). */
        @JavascriptInterface
        public void setEntry(String name, boolean on) {
            String alias = "youtube".equals(name) ? "YouTubeEntry" : "twitch".equals(name) ? "TwitchEntry" : null;
            if (alias == null) return;
            getPackageManager().setComponentEnabledSetting(
                    new android.content.ComponentName(MainActivity.this, MainActivity.class.getPackage().getName() + "." + alias),
                    on ? android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED : android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                    android.content.pm.PackageManager.DONT_KILL_APP);
        }

        /** The feedback toolbar's boxes in CSS px, [[l,t,w,h],...] ([] when it shows nothing), for the lift above the video screens. */
        @JavascriptInterface
        public void lift(String json) {
            float[] b;
            try {
                org.json.JSONArray a = new org.json.JSONArray(json);
                int n = Math.min(a.length(), 40);
                float d = getResources().getDisplayMetrics().density;
                b = new float[n * 4];
                for (int i = 0; i < n; i++) {
                    org.json.JSONArray r = a.getJSONArray(i);
                    float l = (float) r.getDouble(0) * d, t = (float) r.getDouble(1) * d;
                    b[i * 4] = l - 4 * d; b[i * 4 + 1] = t - 4 * d;
                    b[i * 4 + 2] = l + (float) r.getDouble(2) * d + 4 * d; b[i * 4 + 3] = t + (float) r.getDouble(3) * d + 4 * d;
                }
            } catch (Exception e) { b = new float[0]; }
            final float[] boxes = b;
            runOnUiThread(() -> { liftBoxes = boxes; applyLift(); });
        }

        /** CSS px of the page's bottom that the floating dock covers (Liquid Glass), 0 when the dock sits below the page. */
        @JavascriptInterface
        public int dockPad() {
            return dockPadCss;
        }

        /** A small event from our own pages for the diagnostics report (names only; used to find why a text field did not respond). */
        @JavascriptInterface
        public void event(String json) {
            if (json != null && json.length() < 300) addEvent(json);
        }

        /** A text field on our own pages was tapped: take the focus from the hidden YouTube view and open the keyboard (owner: tapping the search field did nothing). */
        @JavascriptInterface
        public void showKeyboard() {
            runOnUiThread(() -> {
                stats.requestFocus();
                android.view.inputmethod.InputMethodManager imm = (android.view.inputmethod.InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null) imm.showSoftInput(stats, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT);
            });
        }

        @JavascriptInterface
        public String getWatches() {
            return store.allJson();
        }

        @JavascriptInterface
        public void putWatches(String json) {
            store.putAll(json);
        }

        @JavascriptInterface
        public void removeWatches(String idsJson) {
            store.remove(idsJson);
        }

        @JavascriptInterface
        public void clearWatches() {
            store.clear();
        }

        @JavascriptInterface
        public String getMeta(String key) {
            return store.getMeta(key);
        }

        @JavascriptInterface
        public void setMeta(String key, String json) {
            store.setMeta(key, json);
            if (key.equals("account") || key.equals("device") || key.equals("look")) runOnUiThread(() -> pushLook());
            else if (key.equals("appearance")) runOnUiThread(() -> {
                if (dockWeb != null) dockWeb.evaluateJavascript("window.__tvDockTheme&&__tvDockTheme()", null);
                if (shortsReady) shortsWeb.evaluateJavascript("window.__tvTheme&&__tvTheme()", null);
                if (watchReady) watchWeb.evaluateJavascript("window.__tvTheme&&__tvTheme()", null);
                docTheme();
            });
        }

        /** LAN sync: serve this sealed history on the local network; returns the address the computer types in ("" when it could not start). */
        @JavascriptInterface
        public String syncStart(String sealedJson) {
            return lanSync.start(sealedJson);
        }

        /** Sync as the client of a computer's QR code: one GET or POST to a private address (null on any failure). Runs on the bridge thread, not the UI thread. */
        @JavascriptInterface
        public String lanRequest(String host, int port, String method, String body) {
            if (!"GET".equals(method) && !"POST".equals(method)) return null;
            return LanClient.request(host, port, method, "/turboviewer-sync", body, false);
        }

        /** (24 Dec) The same without stopping the page while it waits: the answer comes to __tvLanDone(n, ok), read with lanTake. Only sync paths. */
        @JavascriptInterface
        public void lanCall(int n, String host, int port, String method, String path, String body) {
            if (path == null || !path.matches("/turboviewer-sync(/(ask|hello|link(/hello\\?id=[a-z0-9]{16})?))?") || (!"GET".equals(method) && !"POST".equals(method))) { lanDone(n, null); return; }
            new Thread(() -> lanDone(n, LanClient.request(host, port, method, path, body, false, path.contains("hello") ? 1500 : 5000)), "TurboViewer LAN call").start();
        }

        /** Looks for devices with their pairing screen open; answers like lanCall. */
        @JavascriptInterface
        public void lanFind(int n) {
            new Thread(() -> lanDone(n, LanClient.find()), "TurboViewer LAN search").start();
        }

        /** The window as the person sees it, video included, for the feedback toolbar (PixelCopy: a WebView draws no video into a picture). At CSS size. */
        @JavascriptInterface
        public void screenshot(int n) {
            if (Build.VERSION.SDK_INT < 26) { lanDone(n, null); return; }
            ui.post(() -> {
                int w = stats.getWidth(), h = stats.getHeight();
                if (w <= 0 || h <= 0) { lanDone(n, null); return; }
                int[] at = new int[2];
                stats.getLocationInWindow(at);
                float d = getResources().getDisplayMetrics().density;
                Bitmap b = Bitmap.createBitmap(Math.max(1, Math.round(w / d)), Math.max(1, Math.round(h / d)), Bitmap.Config.ARGB_8888);
                try {
                    android.view.PixelCopy.request(getWindow(), new android.graphics.Rect(at[0], at[1], at[0] + w, at[1] + h), b, res -> new Thread(() -> {
                        if (res != android.view.PixelCopy.SUCCESS) { lanDone(n, null); return; }
                        java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream();
                        b.compress(Bitmap.CompressFormat.PNG, 100, o);
                        lanDone(n, "data:image/png;base64," + android.util.Base64.encodeToString(o.toByteArray(), android.util.Base64.NO_WRAP));
                    }).start(), ui);
                } catch (IllegalArgumentException e) {
                    lanDone(n, null); // the window is not drawn
                }
            });
        }

        @JavascriptInterface
        public String lanTake(int n) { return lanAnswers.remove(n); }

        /** This phone's own sync address, for the devices it is linked with ("" off Wi-Fi). */
        @JavascriptInterface
        public String lanAddress() { return LanSync.address().replace("http://", ""); }

        /** Linked devices may sync while the app is open; the id is this phone's own ("" when none is linked). */
        @JavascriptInterface
        public void linkOpen(String id, String name) {
            if (name != null && !name.trim().isEmpty()) lanSync.name = name.trim().substring(0, Math.min(40, name.trim().length()));
            new Thread(() -> lanSync.keepOpen(id), "TurboViewer link").start();
        }

        @JavascriptInterface
        public boolean deskSite() { return deskSite; }

        /** Something signed that YouTube's page does for us (yt-acts.ts, which checks it): in the main view, or the background one while that is elsewhere. */
        @JavascriptInterface
        public void ytAct(String json) {
            if (json == null || json.length() > 6000 || !deskSite) return;
            ui.post(() -> {
                WebView v = urlMain.startsWith(base()) ? ytMain : ytFeed;
                if (v == ytFeed && !urlFeed.startsWith(base())) feedLoad(home());
                v.evaluateJavascript("document.dispatchEvent(new CustomEvent('tv-act',{detail:" + JSONObject.quote(json) + "}))", null);
            });
        }

        @JavascriptInterface
        public String model() { return android.os.Build.MODEL == null ? "Phone" : android.os.Build.MODEL; }

        @JavascriptInterface
        public void linkWant(String id) { lanSync.want(id); }

        /** A linked device's part, and the page's answer to it (LanSync.Linker below). */
        @JavascriptInterface
        public String linkBody(int n) { return linkAsked.get(n); }

        @JavascriptInterface
        public void linkReply(int n, String body) {
            java.util.concurrent.SynchronousQueue<String> q = linkWaiting.get(n);
            if (q != null) try { q.offer(body == null ? "" : body, 2, java.util.concurrent.TimeUnit.SECONDS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
        }

        /** (round 23) pairing without codes: the code the sealed backups use (never shown), the computer asking to pair, and the person's answer */
        @JavascriptInterface
        public void syncCode(String code) { lanSync.setCode(code); }

        @JavascriptInterface
        public String syncAsking() { String a = lanSync.asking(); return a == null ? "" : a; }

        @JavascriptInterface
        public void syncAnswer(boolean yes) { lanSync.answer(yes); }

        @JavascriptInterface
        public String syncTake() {
            return lanSync.take();
        }

        @JavascriptInterface
        public boolean syncRunning() {
            return lanSync.running();
        }

        @JavascriptInterface
        public void syncStop() {
            lanSync.stop();
        }

        /** Stores a diagnostics recipe (what the report measures) and gives it to YouTube's page now. The page script only counts and describes shapes. */
        @JavascriptInterface
        public boolean setRecipe(String json) {
            try {
                if (json == null || json.length() > 60000 || !(new JSONTokener(json).nextValue() instanceof JSONObject)) return false;
            } catch (Exception e) {
                return false;
            }
            Prefs.sp(MainActivity.this).edit().putString("recipe", json).apply();
            runOnUiThread(() -> {
                installScripts();
                evalBoth("window.__tvRecipe&&window.__tvRecipe(" + json + ")");
            });
            return true;
        }

        @JavascriptInterface
        public int recipeVersion() {
            try {
                return new JSONObject(recipeJson()).optInt("version", 0);
            } catch (Exception e) {
                return 0;
            }
        }

        /** The newest cards of a feed page for our own Home ("" when YouTube's page has not sent any yet). */
        @JavascriptInterface
        public String feed(String page) {
            String f = page == null ? null : feeds.get(page);
            return f == null ? "" : f;
        }

        /** Our Home's "Load more": YouTube's hidden page scrolls to its end and asks for the next part itself. */
        @JavascriptInterface
        public void feedMore() {
            runOnUiThread(() -> {
                // a video in the corner player (or on screen) lives in this view: loading Home would end it. Round 24: Home's automatic "load more"
                // fired as soon as the corner player showed Home, reloading YouTube's Home and losing the video (owner: "refreshes the home page")
                if (mini || currentPath.startsWith("/watch") || yt != ytMain) { feedFromBackground(false); return; }
                String cur = Uri.parse(currentUrl).getPath();
                // the hidden page moved on (Shorts, a video): bring YouTube's Home back first; its fresh list replaces ours
                if (cur == null || !cur.equals("/")) { feeds.remove("home"); yt.loadUrl(home()); }
                else yt.evaluateJavascript("window.__tvFeedMore&&window.__tvFeedMore()", null);
            });
        }

        /** Our Home's "Refresh": load YouTube's Home again behind it. */
        @JavascriptInterface
        public void feedReload() {
            runOnUiThread(() -> {
                // a video in the corner player lives in the same view: loading Home there would end it (owner, round 22: the corner player vanished on Home)
                if (mini || currentPath.startsWith("/watch") || yt != ytMain) { feedFromBackground(true); return; }
                feeds.remove("home");
                yt.loadUrl(home());
            });
        }

        /** A list of YouTube's as our own screen: the background view loads its page out of sight and the feed collector hands over the cards under the
         *  page's name. (24 Dec) It used to be the main view: refused while a video played (YouTube's page opened over it instead), and Back then showed that page. */
        private boolean loadPage(String page, String path) {
            feeds.remove(page);
            runOnUiThread(() -> feedLoad(base() + path));
            return true;
        }

        @JavascriptInterface
        public boolean loadList(String id) {
            return id != null && id.matches("[A-Za-z0-9_-]{2,64}") && loadPage("playlist", "/playlist?list=" + id);
        }

        @JavascriptInterface
        public boolean loadSearch(String q) {
            return q != null && !q.trim().isEmpty() && q.length() <= 200 && loadPage("search", "/results?search_query=" + Uri.encode(q.trim()));
        }

        /** A channel's videos: /channel/UC… or /@name. */
        @JavascriptInterface
        public boolean loadChannel(String path) {
            return path != null && path.matches("/(channel/UC[\\w-]{20,24}|@[\\p{L}\\p{N}\\w.%·-]{1,120}|c/[\\w.%-]{1,120}|user/[\\w.-]{1,80})") && loadPage("channel", path + "/videos");
        }

        /** One of the account's own pages: new videos from subscriptions, YouTube's history, saved playlists. */
        @JavascriptInterface
        public boolean loadOwn(String page) {
            return page != null && page.matches("subscriptions|history|playlists") && loadPage(page, "/feed/" + page);
        }

        /** More of the list the background view has open. */
        @JavascriptInterface
        public void listMore() {
            runOnUiThread(() -> ytFeed.evaluateJavascript("window.__tvFeedMore&&window.__tvFeedMore()", null));
        }

        /** A YouTube page we have no screen for, only when the person asks for it: in the phone's browser (this app takes youtube.com links itself). */
        @JavascriptInterface
        public void openInBrowser(String path) {
            if (path == null || !path.startsWith("/") || path.startsWith("//") || path.length() > 300) return;
            runOnUiThread(() -> {
                Intent b = Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_BROWSER);
                b.setData(Uri.parse("https://www.youtube.com" + path));
                b.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try {
                    startActivity(b);
                } catch (ActivityNotFoundException e) {
                    Toast.makeText(MainActivity.this, "No browser found.", Toast.LENGTH_SHORT).show();
                }
            });
        }

        /** Opens a YouTube path (the You screen's links, our Home's cards) in the YouTube view. */
        @JavascriptInterface
        public void openYoutube(String path) {
            if (path == null || !path.startsWith("/") || path.startsWith("//")) return;
            if (Policy.pageKind("https://m.youtube.com" + path).equals("list")) return; // the page opens those itself (stats.ts openPath)
            runOnUiThread(() -> {
                fromOwnHome = appScreen.equals("home");
                appScreen = "";
                if (mini) exitMini(); // a new video replaces the corner one
                beginWatchLoading(path);
                goYoutube(path);
            });
        }

        /** (2026-12-15) Twitch's public GraphQL endpoint for the Twitch screen's Live list; the page cannot ask it itself (no CORS for this origin). Body only, read-only queries. */
        @JavascriptInterface
        public String twitchGql(String body) {
            if (body == null || body.length() > 8000 || !body.startsWith("{\"query\":\"query {") || body.contains("mutation")) return "";
            java.net.HttpURLConnection c = null;
            try {
                c = (java.net.HttpURLConnection) new java.net.URL("https://gql.twitch.tv/gql").openConnection();
                c.setConnectTimeout(8000); c.setReadTimeout(8000); c.setDoOutput(true); c.setRequestMethod("POST");
                c.setRequestProperty("Client-ID", "kimne78kx3ncx6brgo4mv6wki5h1ko");
                c.setRequestProperty("Content-Type", "text/plain;charset=UTF-8");
                c.getOutputStream().write(body.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                if (c.getResponseCode() != 200) return "";
                java.io.InputStream in = c.getInputStream();
                java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[8192]; int n;
                while ((n = in.read(buf)) > 0 && out.size() < 2_000_000) out.write(buf, 0, n);
                return out.toString("UTF-8");
            } catch (Exception e) {
                return "";
            } finally {
                if (c != null) c.disconnect();
            }
        }

        /** (2026-12-15) Go-live alerts: {"on":bool,"logins":[...]} from the Twitch screen. On asks Android for the notification permission (13+) the first time. */
        @JavascriptInterface
        public void twitchAlerts(String json) {
            if (json == null || json.length() > 6000) return;
            try {
                JSONObject o = new JSONObject(json);
                boolean on = o.optBoolean("on", false);
                JSONArray a = o.optJSONArray("logins");
                StringBuilder csv = new StringBuilder();
                for (int i = 0; a != null && i < a.length(); i++) csv.append(i == 0 ? "" : ",").append(a.optString(i));
                String clean = String.join(",", TwitchAlerts.cleanLogins(csv.toString()));
                android.content.SharedPreferences sp = Prefs.sp(MainActivity.this);
                boolean was = sp.getBoolean("twAlerts", false);
                android.content.SharedPreferences.Editor ed = sp.edit().putBoolean("twAlerts", on).putString("twAlertLogins", clean);
                if (on && !was) ed.remove("twAlertLive"); // the first check after turning it on only learns who is live already
                ed.apply();
                runOnUiThread(() -> {
                    TwitchAlerts.schedule(MainActivity.this, on);
                    if (on) {
                        TwitchAlerts.ensureChannel(MainActivity.this);
                        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 41);
                    }
                });
            } catch (Exception e) {
                // not the shape asked for
            }
        }

        /** {"on":bool,"allowed":bool}: whether alerts are on and whether Android lets the app post notifications. */
        @JavascriptInterface
        public String twitchAlertsState() {
            boolean allowed = Build.VERSION.SDK_INT < 33 || checkSelfPermission("android.permission.POST_NOTIFICATIONS") == android.content.pm.PackageManager.PERMISSION_GRANTED;
            android.app.NotificationManager nm = (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null && !nm.areNotificationsEnabled()) allowed = false;
            return "{\"on\":" + Prefs.sp(MainActivity.this).getBoolean("twAlerts", false) + ",\"allowed\":" + allowed + "}";
        }

        /** Opens a Twitch path (a channel from the Live list) in the app's Twitch view. */
        @JavascriptInterface
        public void openTwitch(String path) {
            if (path == null || !path.matches("/[a-z0-9_]{2,25}")) return;
            runOnUiThread(() -> showTwitch(path));
        }

        /** (2026-12-15, owner: "provide a way to sign in") Google's own sign-in page in YouTube's view, or Twitch's in the Twitch view. */
        @JavascriptInterface
        public void signIn(String which) {
            runOnUiThread(() -> {
                if ("twitch".equals(which)) { showTwitch("/login"); return; }
                appScreen = "";
                if (mini) exitMini();
                useMainView();
                yt.evaluateJavascript("window.__tvHold=false", null);
                openingYoutube = true;
                try { show(false); } finally { openingYoutube = false; }
                // "youtube-switch": Google's account chooser (pick or add another account); anything else signs in
                String page = "youtube-switch".equals(which) ? "AccountChooser" : "ServiceLogin";
                signingIn = true;
                siteAgent(ytMain, false);
                yt.loadUrl("https://accounts.google.com/" + page + "?service=youtube&continue=" + Uri.encode("https://m.youtube.com/"));
            });
        }

        /** (2026-12-15) The Twitch channels the person follows, asked with their own twitch.tv sign-in from the app's Twitch view. The token never reaches
         *  the page; the query is fixed here (read only). {"signedOut":true} when there is no sign-in, "" when Twitch did not answer. */
        @JavascriptInterface
        public String twitchFollows() {
            String tok = TwitchAlerts.twitchToken();
            if (tok == null) return "{\"signedOut\":true}";
            return TwitchAlerts.gql(TwitchAlerts.FOLLOWS, tok);
        }

        /** Whether YouTube's and Twitch's sign-in cookies are there (names only, never the values). */
        @JavascriptInterface
        public String signedIn() {
            android.webkit.CookieManager cm = android.webkit.CookieManager.getInstance();
            String y = cm.getCookie("https://m.youtube.com"), t = cm.getCookie("https://www.twitch.tv");
            boolean yt = y != null && (y.contains("SAPISID=") || y.contains("__Secure-3PAPISID="));
            boolean tw = t != null && t.contains("auth-token=");
            return "{\"yt\":" + yt + ",\"tw\":" + tw + "}";
        }

        @JavascriptInterface
        public String diagnostics() {
            return diagnosticsJson();
        }

        @JavascriptInterface
        public boolean pipAuto() {
            return Prefs.sp(MainActivity.this).getBoolean("pipAuto", true);
        }

        @JavascriptInterface
        public void setPipAuto(boolean on) {
            Prefs.sp(MainActivity.this).edit().putBoolean("pipAuto", on).apply();
            runOnUiThread(MainActivity.this::refreshPip);
        }

        /** The web settings page's switches for own Home, Shorts controls and the themed dock. */
        @JavascriptInterface
        public void setFlag(String key, boolean on) {
            if (!key.equals("ownHome") && !key.equals("ownShorts") && !key.equals("deskSite")) return;
            runOnUiThread(() -> applyFlag(key, on));
        }

        @JavascriptInterface
        public boolean adsBlocked() {
            return AdBlock.enabled(MainActivity.this);
        }

        /** The picture address of each of these channels (their page's og:image on YouTube's own image hosts). Result: {"pics":{id:url},"checked":n,"error":""}. */
        @JavascriptInterface
        public String fetchPictures(String idsJson) {
            final java.util.List<String> ids = new java.util.ArrayList<>();
            try {
                JSONArray a = new JSONArray(idsJson);
                for (int i = 0; i < a.length() && i < 12; i++) {
                    String id = a.optString(i, "");
                    if (id.matches("UC[\\w-]{22}")) ids.add(id);
                }
            } catch (Exception e) { return "{\"pics\":{},\"checked\":0,\"error\":\"bad input\"}"; }
            final java.util.concurrent.ConcurrentHashMap<String, String> pics = new java.util.concurrent.ConcurrentHashMap<>();
            final java.util.concurrent.atomic.AtomicInteger done = new java.util.concurrent.atomic.AtomicInteger();
            final java.util.concurrent.atomic.AtomicReference<String> err = new java.util.concurrent.atomic.AtomicReference<>("");
            final java.util.regex.Pattern og = java.util.regex.Pattern.compile("<meta[^>]+property=[\"']og:image[\"'][^>]+content=[\"'](https://yt3\\.(?:ggpht|googleusercontent)\\.com/[^\"']+)[\"']");
            java.util.concurrent.ExecutorService ex = java.util.concurrent.Executors.newFixedThreadPool(4);
            for (final String id : ids) ex.execute(() -> {
                if (!err.get().isEmpty()) return;
                java.net.HttpURLConnection c = null;
                try {
                    c = (java.net.HttpURLConnection) new java.net.URL("https://www.youtube.com/channel/" + id).openConnection();
                    c.setInstanceFollowRedirects(true);
                    c.setConnectTimeout(8000);
                    c.setReadTimeout(10000);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36");
                    c.setRequestProperty("Accept-Language", "en");
                    int code = c.getResponseCode();
                    if (code == 429 || code >= 500) { err.compareAndSet("", "YouTube answered " + code); return; }
                    if (code == 200) {
                        if (c.getURL().getHost().contains("consent")) { err.compareAndSet("", "YouTube asked for consent first"); return; }
                        java.io.InputStream in = c.getInputStream();
                        StringBuilder sb = new StringBuilder();
                        byte[] buf = new byte[16384];
                        int n;
                        while ((n = in.read(buf)) > 0 && sb.length() < 600_000) {
                            sb.append(new String(buf, 0, n, java.nio.charset.StandardCharsets.UTF_8));
                            java.util.regex.Matcher m = og.matcher(sb);
                            if (m.find()) { pics.put(id, m.group(1).replace("&amp;", "&")); break; }
                        }
                    }
                    done.incrementAndGet();
                } catch (Exception e) {
                    err.compareAndSet("", "network: " + e.getClass().getSimpleName());
                } finally { if (c != null) c.disconnect(); }
            });
            ex.shutdown();
            try { ex.awaitTermination(100, java.util.concurrent.TimeUnit.SECONDS); } catch (InterruptedException ignored) { }
            try { return new JSONObject().put("pics", new JSONObject(pics)).put("checked", done.get()).put("error", err.get()).toString(); } catch (Exception e) { return "{\"pics\":{},\"checked\":0,\"error\":\"failed\"}"; }
        }

        /** Which of these video ids are Shorts (a Short's /shorts/ address answers 200, a video's redirects). Blocks the page's call thread, not the UI. Result: {"shorts":[ids],"checked":n,"error":""}. */
        @JavascriptInterface
        public String checkShorts(String idsJson) {
            final java.util.List<String> ids = new java.util.ArrayList<>();
            try {
                JSONArray a = new JSONArray(idsJson);
                for (int i = 0; i < a.length() && i < 60; i++) {
                    String id = a.optString(i, "");
                    if (id.matches("[\\w-]{11}")) ids.add(id);
                }
            } catch (Exception e) { return "{\"shorts\":[],\"checked\":0,\"error\":\"bad input\"}"; }
            final java.util.concurrent.ConcurrentLinkedQueue<String> shorts = new java.util.concurrent.ConcurrentLinkedQueue<>();
            final java.util.concurrent.atomic.AtomicInteger done = new java.util.concurrent.atomic.AtomicInteger();
            final java.util.concurrent.atomic.AtomicReference<String> err = new java.util.concurrent.atomic.AtomicReference<>("");
            java.util.concurrent.ExecutorService ex = java.util.concurrent.Executors.newFixedThreadPool(6);
            for (final String id : ids) ex.execute(() -> {
                if (!err.get().isEmpty()) return;
                java.net.HttpURLConnection c = null;
                try {
                    c = (java.net.HttpURLConnection) new java.net.URL("https://www.youtube.com/shorts/" + id).openConnection();
                    c.setInstanceFollowRedirects(false);
                    c.setRequestMethod("HEAD");
                    c.setConnectTimeout(8000);
                    c.setReadTimeout(8000);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36");
                    int code = c.getResponseCode();
                    String loc = c.getHeaderField("Location");
                    if (code == 200) shorts.add(id);
                    else if (code >= 300 && code < 400 && loc != null && loc.contains("consent")) err.compareAndSet("", "YouTube asked for consent first");
                    else if (code == 429 || code >= 500) err.compareAndSet("", "YouTube answered " + code);
                    if (err.get().isEmpty()) done.incrementAndGet();
                } catch (Exception e) {
                    err.compareAndSet("", "network: " + e.getClass().getSimpleName());
                } finally { if (c != null) c.disconnect(); }
            });
            ex.shutdown();
            try { ex.awaitTermination(90, java.util.concurrent.TimeUnit.SECONDS); } catch (InterruptedException ignored) { }
            JSONArray out = new JSONArray();
            for (String id : shorts) out.put(id);
            try { return new JSONObject().put("shorts", out).put("checked", done.get()).put("error", err.get()).toString(); } catch (Exception e) { return "{\"shorts\":[],\"checked\":0,\"error\":\"failed\"}"; }
        }

        @JavascriptInterface
        public void setAdsBlocked(boolean on) {
            AdBlock.setEnabled(MainActivity.this, on);
            runOnUiThread(() -> {
                if (on) AdBlock.ensure(getApplicationContext());
                ytMain.reload();
                ytShorts.reload();
            });
        }

        @JavascriptInterface
        public String version() {
            return BuildConfig.VERSION_NAME;
        }

        @JavascriptInterface
        public void openUrl(String url) {
            runOnUiThread(() -> openExternal(url));
        }

        /** The page cannot save a file by itself in a WebView: the app asks Android where to put it. */
        @JavascriptInterface
        public void saveText(String name, String text) {
            runOnUiThread(() -> {
                pendingSaveText = text;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, name);
                try {
                    startActivityForResult(i, REQ_SAVE);
                } catch (ActivityNotFoundException e) {
                    pendingSaveText = null;
                    Toast.makeText(MainActivity.this, "No app can save files here.", Toast.LENGTH_LONG).show();
                }
            });
        }

        /** Downloads the newest release's .apk and hands it to Android's installer (which asks the person). The address is not trusted: the updater reads the release list itself. */
        @JavascriptInterface
        public void installUpdate(String ignoredUrl) {
            runOnUiThread(() -> {
                AppUpdater.setListener(st -> {
                    if (st.status.equals("ready")) {
                        AppUpdater.setListener(null);
                        AppUpdater.install(MainActivity.this);
                    } else if (st.status.equals("error")) {
                        AppUpdater.setListener(null);
                        Toast.makeText(MainActivity.this, "Update failed: " + st.message, Toast.LENGTH_LONG).show();
                    } else if (st.status.equals("none")) {
                        AppUpdater.setListener(null);
                        Toast.makeText(MainActivity.this, st.message == null ? "You have the latest version." : st.message, Toast.LENGTH_LONG).show();
                    }
                });
                AppUpdater.check(MainActivity.this);
            });
        }
    }

    // ---------------------------------------------------------------- results, back, helpers

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == REQ_FILE) {
            if (fileCallback != null) fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileCallback = null;
        } else if (request == REQ_SAVE) {
            String text = pendingSaveText;
            pendingSaveText = null;
            if (result != RESULT_OK || data == null || data.getData() == null || text == null) return;
            try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                if (out == null) throw new IllegalStateException("no output stream");
                out.write(text.getBytes(StandardCharsets.UTF_8));
                Toast.makeText(this, "Saved.", Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                Toast.makeText(this, "Could not save the file.", Toast.LENGTH_LONG).show();
            }
        }
    }

    private static final int REQ_CAMERA = 42;
    private android.webkit.PermissionRequest cameraAsk;

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        if (code != REQ_CAMERA || cameraAsk == null) return;
        android.webkit.PermissionRequest r = cameraAsk;
        cameraAsk = null;
        if (results.length > 0 && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED) r.grant(new String[]{android.webkit.PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        else r.deny();
    }

    @Override
    public void onBackPressed() {
        if (ownFull) { setOwnFull(false, false); return; }
        if (twShowing()) { if (twWeb.canGoBack()) twWeb.goBack(); else super.onBackPressed(); return; }
        if (customView != null) {
            if (customCallback != null) customCallback.onCustomViewHidden();
            fullscreen.removeView(customView);
            fullscreen.setVisibility(View.GONE);
            customView = null;
            customCallback = null;
            wholeScreen(false);
            applyDockTheme();
        } else if (yt == ytShorts && !statsWanted) {
            showHome(false); // Shorts is its own view: Back leaves it for Home (the long video, if any, waits in the corner player)
        } else if (statsWanted) {
            boolean start = appScreen.equals("home"); // our Home is the start, as YouTube's Home was
            // an open list (a channel, results) or menu closes first
            stats.evaluateJavascript("!!(window.__tvBack&&window.__tvBack())", v -> {
                if ("true".equals(v)) return;
                if (start) MainActivity.super.onBackPressed();
                else show(false);
            });
        } else if (fromOwnHome && ownHome() && backGoesHome()) {
            yt.goBack();
            showHome(false);
        } else if (yt.canGoBack()) {
            yt.goBack();
        } else {
            super.onBackPressed();
        }
    }

    /** The YouTube view's previous page is its Home. */
    private boolean backGoesHome() {
        android.webkit.WebBackForwardList h = yt.copyBackForwardList();
        int i = h.getCurrentIndex();
        if (i < 1) return false;
        String p = Uri.parse(h.getItemAtIndex(i - 1).getUrl()).getPath();
        return p == null || p.isEmpty() || p.equals("/");
    }

    @Override
    protected void onDestroy() {
        try {
            unregisterReceiver(noisyReceiver);
        } catch (IllegalArgumentException ignored) {
            // not registered
        }
        lanSync.stop();
        lanSync.close();
        ytMain.destroy();
        ytShorts.destroy();
        ytFeed.destroy();
        if (ytActs != null) ytActs.destroy();
        stats.destroy();
        super.onDestroy();
    }

    /** Shows the web page (stats, data, You, appearance and updates) on one of its tabs; `screen` is what the dock lights up. */
    private String lastStatsScreen = "";

    private void showScreen(String screen, String tab) {
        useMainView();
        if (startMini()) { layoutMini(); updateWatchUi(); }
        // switching screens: keep the page invisible until it shows the new one, so the old screen does not flash first (owner, round 10)
        boolean change = !showingStats && !screen.equals(lastStatsScreen); // blank only when coming from the YouTube view; between our own screens the old one stays until the new one shows (no black flash)
        if (change) { stats.setAlpha(0f); stats.postDelayed(() -> stats.setAlpha(1f), 1500); }
        show(true);
        appScreen = screen;
        lastStatsScreen = screen;
        highlight(null);
        statsTab(tab, 60);
    }

    /** The page may still be loading: wait (up to ~25 s) for its tab function. */
    private void statsTab(String tab, int tries) {
        stats.evaluateJavascript("typeof window.__tvTab", v -> {
            if (v != null && v.contains("function")) stats.evaluateJavascript("window.__tvTab(" + JSONObject.quote(tab) + ")", r -> stats.postDelayed(() -> stats.setAlpha(1f), 32));
            else if (tries > 0) stats.postDelayed(() -> statsTab(tab, tries - 1), 1000);
        });
    }

    /** (round 23) Which home-screen entry started the app: the YouTube and Twitch aliases, or TurboViewer's own (Settings). */
    /** The channel a go-live notification (TwitchAlerts) points at, or null. */
    private static String twitchAlertPath(Intent i) {
        String p = i == null ? null : i.getStringExtra(TwitchAlerts.EXTRA);
        return p != null && p.matches("/[a-z0-9_]{2,25}") ? p : null;
    }

    private String entryOf(Intent i) {
        if (i == null || i.getComponent() == null || !Intent.ACTION_MAIN.equals(i.getAction())) return "";
        String c = i.getComponent().getClassName();
        if (c.endsWith(".YouTubeEntry")) return "youtube";
        if (c.endsWith(".TwitchEntry")) return "twitch";
        return "settings";
    }

    private void openEntry(String e) {
        if (e.equals("settings")) showSettings();
        else if (e.equals("twitch")) { showTwitch("/"); return; }
        else if (showingStats) showHome(false);
        setTwitchMode(false); // YouTube: back to Home from Settings or Twitch; a video or Shorts on screen stays
    }

    // ---------------------------------------------------------------- Twitch (round 24): its own dock and twitch.tv in a view of its own

    private WebView twWeb;
    private boolean twitchMode;

    private boolean twShowing() { return twWeb != null && twWeb.getVisibility() == View.VISIBLE; }

    /** Swaps the dock's entries: Twitch's own (Home, Browse, Following, Stats, Settings) while the Twitch entry is in use, YouTube's otherwise. */
    private void setTwitchMode(boolean on) {
        if (twitchMode == on) return;
        twitchMode = on;
        dockScreen = "";
        if (dockWeb != null) dockWeb.evaluateJavascript("window.__tvDockSet&&__tvDockSet('" + (on ? "twitch" : "youtube") + "')", null);
    }

    private static boolean twitchHost(String h) {
        return h != null && (h.equals("twitch.tv") || h.endsWith(".twitch.tv"));
    }

    /** Shows twitch.tv (path on m.twitch.tv) over everything else; a YouTube video pauses as it does for our own screens (the corner player keeps playing). */
    private void showTwitch(String path) {
        setTwitchMode(true);
        if (twWeb == null) {
            twWeb = new WebView(this);
            WebSettings s = twWeb.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setMediaPlaybackRequiresUserGesture(false);
            s.setUserAgentString(Policy.browserUserAgent(s.getUserAgentString()));
            android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(twWeb, true);
            twWeb.setBackgroundColor(0xFF0E0E10);
            twWeb.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                    Uri u = r.getUrl();
                    String sc = u.getScheme();
                    if (("https".equals(sc) || "http".equals(sc)) && twitchHost(u.getHost())) return false; // Twitch's own pages stay here
                    if ("https".equals(sc) && r.isForMainFrame() && r.hasGesture()) { // anything else the person taps opens in their browser
                        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (RuntimeException ignored) { /* no browser */ }
                    }
                    return true;
                }
            });
            // the Twitch recorder (twitch-android.ts): same watches as the extension's, stored like YouTube's through TVBridge.post
            twWeb.addJavascriptInterface(new RecorderBridge(twWeb), "TVBridge");
            final String twScript = "window.__TV_DEVICE=" + JSONObject.quote(metaString("device", "This phone")) + ";window.__TV_ACCOUNT=" + JSONObject.quote(metaString("account", "")) + ";\n" + asset("web/twitch-android.js");
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                WebViewCompat.addDocumentStartJavaScript(twWeb, twScript, Collections.singleton("https://*.twitch.tv"));
            } else {
                twWeb.setWebChromeClient(new WebChromeClient() {
                    @Override
                    public void onProgressChanged(WebView v, int p) {
                        if (p >= 30) v.evaluateJavascript(twScript, null); // the script ignores a second start
                    }
                });
            }
            twWeb.setVisibility(View.GONE);
            content.addView(twWeb, new FrameLayout.LayoutParams(-1, -1));
        }
        show(true);
        statsWanted = false;
        applyLift();
        appScreen = path.equals("/") ? "tw-home" : path.endsWith("following") ? "tw-following" : "tw-browse";
        twWeb.setVisibility(View.VISIBLE);
        twWeb.bringToFront();
        twWeb.onResume();
        String want = "https://m.twitch.tv" + path;
        String cur = twWeb.getUrl();
        if (cur == null || !(path.equals("/") ? cur.equals(want) || cur.equals("https://m.twitch.tv/") : cur.startsWith(want))) twWeb.loadUrl(want);
        dockScreen = "";
        highlight(null);
        addEvent("{\"e\":\"twitch\",\"page\":\"" + appScreen + "\"}");
    }

    private boolean entryOn(String alias) {
        int st = getPackageManager().getComponentEnabledSetting(new android.content.ComponentName(this, MainActivity.class.getPackage().getName() + "." + alias));
        return st != android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED;
    }

    /** The dock's Settings: the web client's This App tab (round 15: no native settings screen any more). */
    private void showSettings() {
        showScreen("settings", "app");
    }

    /** A plain setting the web page also reads (own Home, Shorts controls, dock, pictures): save it and apply what needs applying now. */
    private void applyFlag(String key, boolean on) {
        store.setMeta(key, on ? "true" : "false");
        if (key.equals("ownShorts")) setOwnShorts(on);
        if (key.equals("deskSite")) setDeskSite(on);
    }

    /** Set while a YouTube page is being opened on purpose (a card, a link): show(false) must not turn that into our Home (round 22). */
    private boolean openingYoutube = false;

    private void show(boolean showStats) {
        warmHome = false;
        if (twWeb != null && twWeb.getVisibility() == View.VISIBLE) { twWeb.setVisibility(View.GONE); twWeb.onPause(); }
        // leaving a Short or a video for one of our own screens stops it (owner's preference); the corner player is the one way to keep a video playing
        if (showStats) useMainView();
        if (showStats && !showingStats && !mini) pauseYoutube();
        if (!showStats && mini) exitMini();
        if (!showStats && !mini && !openingYoutube && yt == ytMain && neverShown(viewKind())) { showHome(false); return; }
        showingStats = showStats;
        if (!showStats) appScreen = "";
        if (showStats) loadStatsOnce();
        statsWanted = showStats;
        applyLift();
        yt.setVisibility(showStats && !mini ? View.GONE : View.VISIBLE);
        highlight(showStats ? null : Uri.parse(currentUrl).getPath());
        if (showStats) tellStats();
        refreshPip();
    }

    /** Lights the dock item for the page that is showing (null: the stats page). */
    private void highlight(String path) {
        if (showingStats && path != null) return;
        String p = path == null ? "" : path;
        lastHighlight = path;
        tabHome.setTextColor(showingStats ? (appScreen.equals("home") ? accent : dim) : (p.equals("/") || p.equals("") || p.equals("/results") || p.startsWith("/watch")) ? accent : dim);
        tabShorts.setTextColor(!showingStats && p.startsWith("/shorts") ? accent : dim);
        tabYou.setTextColor(showingStats ? (appScreen.equals("you") ? accent : dim) : (p.startsWith("/feed/") || p.startsWith("/playlist") || p.startsWith("/channel") || p.startsWith("/@")) && !p.equals("/feed/explore") ? accent : dim);
        tabStats.setTextColor(showingStats && appScreen.equals("stats") ? accent : dim);
        tabSettings.setTextColor(showingStats && appScreen.equals("settings") ? accent : dim);
        String screen = showingStats ? appScreen : (p.startsWith("/shorts") ? "shorts" : (p.startsWith("/feed/") || p.startsWith("/playlist") || p.startsWith("/channel") || p.startsWith("/@")) && !p.equals("/feed/explore") ? "you" : (p.equals("/") || p.equals("") || p.equals("/results") || p.startsWith("/watch")) ? "home" : "");
        if (!screen.equals(dockScreen) && dockWeb != null) {
            dockScreen = screen;
            dockWeb.evaluateJavascript("window.__tvDock&&__tvDock('" + screen + "')", null);
        }
    }

    // ---------- the app's own Shorts screen (shorts-ui.html) ----------
    private boolean ownShortsOn() {
        return !"false".equals(store.getMeta("ownShorts").trim());
    }

    private void setupShorts() {
        if (!ownShortsOn()) return;
        WebSettings s = shortsWeb.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        shortsWeb.setBackgroundColor(android.graphics.Color.TRANSPARENT);
        shortsWeb.setVerticalScrollBarEnabled(false);
        shortsWeb.setOverScrollMode(View.OVER_SCROLL_NEVER);
        shortsWeb.addJavascriptInterface(new ShortsBridge(), "TVShorts");
        shortsWeb.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return assets.shouldInterceptRequest(r.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true; // the Shorts screen never navigates
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, android.webkit.WebResourceError e) {
                if (r.isForMainFrame()) shortsGiveUp();
            }
        });
        shortsWeb.loadUrl(SHORTS_URL);
        // a screen that has not drawn after a few seconds is dropped: YouTube's own Shorts controls come back
        ui.postDelayed(() -> {
            if (!shortsReady) shortsGiveUp();
        }, 6000);
    }

    private int shortsRetries;

    private void shortsGiveUp() {
        if (statsShorts) return;
        shortsRetries++; // owner (round 18): never YouTube's own Shorts page in place of ours; try again
        mark("shortsUiRetry");
        coverYoutube();
        ui.postDelayed(() -> { if (shortsReady) return; shortsWeb.loadUrl(SHORTS_URL); ui.postDelayed(() -> { if (!shortsReady) shortsGiveUp(); }, 6000); }, shortsRetries > 4 ? 8000 : 500);
    }

    /** The settings switch: the app's own Shorts screen, or YouTube's own controls. */
    private void setOwnShorts(boolean on) {
        if (on && !shortsUp()) setupShorts();
        evalBoth("window.__tvOwnShorts&&__tvOwnShorts(" + (on && shortsUp()) + ")");
        updateShortsUi();
    }

    /** Shown over the YouTube view only while a Short is on screen, the YouTube view is showing, and the window is not picture in picture. */
    private void updateShortsUi() {
        if (shortsWeb == null) return;
        if (statsShorts) {
            if (shortsWeb.getVisibility() != View.GONE) shortsWeb.setVisibility(View.GONE);
            coverYoutube();
            applyLift();
            return;
        }
        boolean show = shortsReady && ownShortsOn() && !showingStats && !inPip && currentPath.startsWith("/shorts")
                && yt.getVisibility() == View.VISIBLE;
        int want = show ? View.VISIBLE : View.GONE;
        if (shortsWeb.getVisibility() != want) {
            shortsWeb.setVisibility(want);
            if (show) shortsWeb.evaluateJavascript("window.__tvShortsShown&&__tvShortsShown()", null);
        }
        coverYoutube();
    }

    /** What the Shorts screen may call: a command for the YouTube side, that it has drawn, share a Short, and the look to wear. */
    private final class ShortsBridge {
        @JavascriptInterface
        public void cmd(String json) {
            if (json == null || json.length() > 2000) return;
            ui.post(() -> {
                if (json.contains("\"next\"")) shortsStepStart(1);
                else if (json.contains("\"prev\"")) shortsStepStart(-1);
                yt.evaluateJavascript("window.__tvShortsCmd&&__tvShortsCmd(" + JSONObject.quote(json) + ")", null);
            });
        }

        @JavascriptInterface
        public void ready() {
            ui.post(() -> {
                shortsReady = true;
                shortsWeb.evaluateJavascript("window.__tvDockPad&&__tvDockPad(" + dockPadCss + ")", null);
                evalBoth("window.__tvOwnShorts&&__tvOwnShorts(" + ownShortsOn() + ")");
                updateShortsUi();
                mark("shortsUi");
            });
        }

        /** Android's share sheet with the Short's address (the id is checked; nothing else from the page goes in). */
        @JavascriptInterface
        public void share(String id) {
            if (id == null || !id.matches("[\\w-]{6,20}")) return;
            ui.post(() -> {
                Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "https://youtube.com/shorts/" + id);
                try {
                    startActivity(Intent.createChooser(send, null));
                } catch (Exception e) {
                    logNav("share-failed", "app:" + e.getClass().getSimpleName());
                }
            });
        }

        @JavascriptInterface
        public String appearance() {
            return store.getMeta("appearance");
        }
    }

    // ---------- the engine's dock (dock.html) ----------
    /** The dock is always the engine's (owner, 2026-12-15: the plain-buttons switch is gone); the native buttons only stand in when the dock page fails. */
    private boolean webDockOn() {
        return true;
    }

    private void setupDock() {
        bar.setVisibility(View.GONE);
        if (!webDockOn()) {
            useNativeDock();
            return;
        }
        WebSettings s = dockWeb.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        dockWeb.setBackgroundColor(dockOverlay ? android.graphics.Color.TRANSPARENT : pageBg);
        dockWeb.setVerticalScrollBarEnabled(false);
        dockWeb.setHorizontalScrollBarEnabled(false);
        dockWeb.setOverScrollMode(View.OVER_SCROLL_NEVER);
        dockWeb.addJavascriptInterface(new DockBridge(), "TVDock");
        dockWeb.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return assets.shouldInterceptRequest(r.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true; // the dock never navigates
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, android.webkit.WebResourceError e) {
                if (r.isForMainFrame()) useNativeDock();
            }
        });
        dockWeb.loadUrl(DOCK_URL);
        // a dock that has not drawn after a few seconds is replaced by the native buttons, so the app is never left without one
        ui.postDelayed(() -> {
            if (!dockReady) useNativeDock();
        }, 5000);
    }

    private void useNativeDock() {
        dockWeb.setVisibility(View.GONE);
        bar.setVisibility(View.VISIBLE);
        dockOverlay = false;
        placeDockOverlay();
        mark("nativeDock");
    }

    /** With a floating dock the dock box pulls itself up over the content (negative top margin, so the content gets that height too) and the
     *  pages are told how much of their bottom the dock covers (CSS px, `__tvDockPad`), so the last cards can scroll out from under it. */
    private void placeDockOverlay() {
        if (dockBox == null) return;
        boolean on = dockOverlay && dockWeb.getVisibility() == View.VISIBLE;
        int h = on ? dockWeb.getLayoutParams().height : 0;
        LinearLayout.LayoutParams lp = (LinearLayout.LayoutParams) dockBox.getLayoutParams();
        if (lp.topMargin != -h) {
            lp.topMargin = -h;
            dockBox.setLayoutParams(lp);
        }
        float density = getResources().getDisplayMetrics().density;
        dockPadCss = Math.round(h / density);
        String js = "window.__tvDockPad&&__tvDockPad(" + dockPadCss + ")";
        stats.evaluateJavascript(js, null);
        if (watchWeb != null) watchWeb.evaluateJavascript(js, null);
        if (shortsWeb != null) shortsWeb.evaluateJavascript(js, null);
    }

    /** What the dock page may call: a tap, the height it needs, that it has drawn, and the appearance the settings page last chose. */
    private final class DockBridge {
        @JavascriptInterface
        public void tap(String id) {
            runOnUiThread(() -> {
                switch (id == null ? "" : id) {
                    case "home": tabHome.callOnClick(); break;
                    case "shorts": tabShorts.callOnClick(); break;
                    case "you": tabYou.callOnClick(); break;
                    case "stats": tabStats.callOnClick(); break;
                    case "settings": tabSettings.callOnClick(); break;
                    case "tw-home": showTwitch("/"); return;
                    case "tw-browse": showTwitch("/directory"); return;
                    case "tw-following": showTwitch("/directory/following"); return;
                    default: break;
                }
                // the screen may not change (Home tapped on Home): light what is really showing
                dockScreen = "";
                highlight(showingStats ? null : lastHighlight);
            });
        }

        @JavascriptInterface
        public void height(int px) {
            int h = Math.max(48, Math.min(px, 120));
            runOnUiThread(() -> {
                ViewGroup.LayoutParams lp = dockWeb.getLayoutParams();
                if (lp.height != dp(h)) {
                    lp.height = dp(h);
                    dockWeb.setLayoutParams(lp);
                }
                placeDockOverlay();
            });
        }

        /** The UI style floats the dock (Liquid Glass): let the pages run behind it. */
        @JavascriptInterface
        public void overlay(boolean on) {
            runOnUiThread(() -> {
                dockOverlay = on;
                dockWeb.setBackgroundColor(on ? android.graphics.Color.TRANSPARENT : pageBg);
                placeDockOverlay();
            });
        }

        @JavascriptInterface
        public void ready() {
            runOnUiThread(() -> {
                dockReady = true;
                if (!webDockOn()) return;
                if (twitchMode) { dockWeb.evaluateJavascript("window.__tvDockSet&&__tvDockSet('twitch')", null); dockScreen = ""; highlight(showingStats ? null : lastHighlight); }
                bar.setVisibility(View.GONE);
                dockWeb.setVisibility(View.VISIBLE);
                dockScreen = "";
                highlight(showingStats ? null : lastHighlight);
                mark("webDock");
            });
        }

        /** The engine look ({theme, ui}) the settings page saved; the dock wears the same. */
        @JavascriptInterface
        public String appearance() {
            return store.getMeta("appearance");
        }
    }

    private String lastHighlight;

    /** Colours the dock, the system bars and the page backgrounds from the engine theme the settings page stored (look.theme, #rrggbb values). */
    private String lastThemeKey = "";

    private void applyDockTheme() {
        // the dock page re-reads the appearance even when the colours did not change: a new UI style (Liquid to Expressive) keeps them
        if (dockWeb != null) dockWeb.evaluateJavascript("window.__tvDockTheme&&__tvDockTheme()", null);
        if (shortsReady) shortsWeb.evaluateJavascript("window.__tvTheme&&__tvTheme()", null);
                if (watchReady) watchWeb.evaluateJavascript("window.__tvTheme&&__tvTheme()", null);
        try {
            String m = store.getMeta("look");
            // the stats page saves the look whenever the theme changes, often with the same colours (a caption or quality choice, a radius):
            // repainting the window, the system bars and the WebView background for nothing makes the screen flash, so only a real change does it
            JSONObject th = m.isEmpty() ? null : new JSONObject(m).optJSONObject("theme");
            String key = th == null ? "" : th.toString();
            if (key.equals(lastThemeKey) && !key.isEmpty()) return;
            lastThemeKey = key;
            JSONObject t = m.isEmpty() ? null : new JSONObject(m).optJSONObject("theme");
            if (t != null) {
                barBg = color(t.optString("surface"), barBg);
                pageBg = color(t.optString("bg"), pageBg);
                accent = color(t.optString("accent"), accent);
                dim = color(t.optString("muted"), dim);
                boolean dark = t.optBoolean("dark", true);
                getWindow().setStatusBarColor(pageBg);
                getWindow().setNavigationBarColor(barBg);
                int flags = getWindow().getDecorView().getSystemUiVisibility();
                if (Build.VERSION.SDK_INT >= 26) flags = dark ? flags & ~(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR) : flags | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                getWindow().getDecorView().setSystemUiVisibility(flags);
            }
        } catch (Exception e) {
            // keep the colours as they are
        }
        bar.setBackgroundColor(barBg);
        if (dockWeb != null) dockWeb.setBackgroundColor(dockOverlay ? android.graphics.Color.TRANSPARENT : pageBg);
        stats.setBackgroundColor(lifted ? android.graphics.Color.TRANSPARENT : pageBg);
        content.setBackgroundColor(pageBg);
        highlight(showingStats ? null : lastHighlight);
    }

    private static int color(String hex, int fallback) {
        if (hex == null || !hex.matches("#[0-9a-fA-F]{6}")) return fallback;
        return 0xFF000000 | Integer.parseInt(hex.substring(1), 16);
    }

    private void tellStats() {
        stats.evaluateJavascript("window.__tvChanged&&window.__tvChanged()", null);
    }

    private Button tab(String text, View.OnClickListener l) {
        Button t = new Button(this);
        t.setText(text);
        t.setAllCaps(false);
        t.setTextSize(15);
        t.setBackgroundColor(0);
        t.setGravity(Gravity.CENTER);
        t.setOnClickListener(l);
        return t;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private String asset(String name) {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16 * 1024];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } catch (Exception e) {
            return "";
        }
    }

    /** Recent link decisions (host and masked path only), for the diagnostics report. */
    static final java.util.ArrayDeque<String> navLog = new java.util.ArrayDeque<>();

    static synchronized void logNav(String what, String url) {
        if (navLog.size() >= 40) navLog.removeFirst();
        navLog.addLast(what + " " + Policy.shape(url));
    }

    /** Decides what a link from the YouTube page does; returns true when the view must not load it itself. */
    private boolean routeYoutubeLink(String url) {
        String inApp = Policy.fromIntentUrl(url);
        if (inApp != null) {
            logNav("intent->", inApp);
            url = inApp;
            Uri iu = Uri.parse(url);
            if (Policy.allowedHost(iu.getHost())) {
                final String go = url;
                runOnUiThread(() -> yt.loadUrl(go));
                return true;
            }
        }
        Uri u = Uri.parse(url);
        String scheme = u.getScheme() == null ? "" : u.getScheme();
        if (scheme.equals("http") || scheme.equals("https")) {
            if (Policy.allowedHost(u.getHost())) return false;
            logNav("external", url);
            final String ext = url;
            runOnUiThread(() -> openExternal(ext));
        } else {
            logNav("dropped", url);
        }
        return true; // other apps' schemes (vnd.youtube:) are dropped, the page stays
    }

    private void popupTo(String url) {
        if (!routeYoutubeLink(url)) runOnUiThread(() -> yt.loadUrl(url));
    }

    private void openExternal(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No app can open this link.", Toast.LENGTH_SHORT).show();
        }
    }
}
