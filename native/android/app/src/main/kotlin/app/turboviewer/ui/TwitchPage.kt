@file:OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

// Who is live on Twitch; a channel opens on Twitch's own site inside the app, with our recorder in it.
package app.turboviewer.ui

import com.kyant.backdrop.backdrops.rememberLayerBackdrop
import com.kyant.backdrop.backdrops.layerBackdrop
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.animation.togetherWith
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.fadeOut
import androidx.compose.animation.fadeIn
import androidx.compose.animation.core.spring
import androidx.compose.animation.AnimatedContent
import app.turboviewer.TwTab
import android.annotation.SuppressLint
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import app.turboviewer.Live
import app.turboviewer.Model
import app.turboviewer.Policy
import app.turboviewer.many
import app.turboviewer.q
import turbonzl.kit.*

/** Twitch has a side of the app to itself, behind its own icon: who is live, Twitch's own site, and its settings, with a dock of its own (owner, 25 Dec). */
@Composable
fun TwitchSide(m: Model) {
    val behind = rememberLayerBackdrop(); val look = LocalLook.current; val attached = !look.glass && !look.grouped
    val density = LocalDensity.current; var bottom by remember { mutableIntStateOf(0) }; val low = with(density) { bottom.toDp() }
    val clock = WindowInsets.statusBars.asPaddingValues().calculateTopPadding(); val typing = WindowInsets.isImeVisible
    val pages = rememberSaveableStateHolder(); val dock = remember { TwTab.entries.map { DockItem(it.icon, it.label) } }
    val room = PaddingValues(start = 12.dp, end = 12.dp, top = clock + 14.dp, bottom = low + 12.dp)
    LaunchedEffect(m.twTab) { if (m.twTab == TwTab.SITE && m.twSite.isEmpty()) m.openTwitch("") }
    Box(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxSize().layerBackdrop(behind).wash()) {
            // the site stays as it was while the others are looked at
            if (m.twSite.isNotEmpty()) Site(m, m.twSite, m.twTab == TwTab.SITE, Modifier.fillMaxSize().padding(top = clock, bottom = if (typing) 0.dp else low).imePadding())
            AnimatedContent(m.twTab, Modifier.fillMaxSize().underClock(), label = "page", transitionSpec = { (slideInHorizontally(spring(dampingRatio = 0.9f, stiffness = 500f)) { if (targetState > initialState) it / 5 else -it / 5 } + fadeIn()) togetherWith fadeOut(spring(stiffness = 1500f)) }) { tab ->
                if (tab != TwTab.SITE) pages.SaveableStateProvider(tab.name) { Box(Modifier.fillMaxSize().wash()) { if (tab == TwTab.LIVE) LivePage(m, room) else DescribedPage(m, "twitch", room) } }
            }
        }
        val sides = if (attached) 0.dp else if (look.grouped) 8.dp else 12.dp
        Column(Modifier.align(Alignment.BottomCenter)) {
            Box(Modifier.padding(horizontal = sides.coerceAtLeast(8.dp)).padding(bottom = if (attached) 8.dp else 0.dp)) { NoticeBar(m, behind) }
            if (!typing) Box(Modifier.onSizeChanged { bottom = it.height }.then(if (attached) Modifier else Modifier.navigationBarsPadding().padding(start = sides, end = sides, top = 8.dp, bottom = 8.dp))) { Dock(dock, m.twTab.ordinal, behind) { m.twTab = TwTab.entries[it] } }
        }
        Overlays(behind)
    }
}

@Composable
private fun LivePage(m: Model, room: PaddingValues) {
    val t = m.twitch
    LaunchedEffect(Unit) { t.load() }
    Grid(rememberLazyGridState(), room) {
        whole("head") { Text("Live", Modifier.padding(start = 4.dp), style = MaterialTheme.typography.headlineMedium) }
        t.follows?.let { group(m, "Channels you follow", it) }
        group(m, "Channels you watched", t.mine)
        group(m, "Live on Twitch", t.top)
        if (t.state.isNotEmpty()) whole("state") { if (t.state.endsWith(".")) Sorry(t.state) { t.load() } else Busy() }
    }
}
private fun LazyGridScope.group(m: Model, title: String, all: List<Live>) {
    if (all.isEmpty()) return
    whole(title) { Text(title, Modifier.padding(start = 6.dp, top = 8.dp), style = MaterialTheme.typography.titleMedium) }
    items(all, { title + it.login }) { l ->
        if (l.live) Line(l.preview, l.title.ifEmpty { l.name }, listOf(l.name, l.game, many(l.viewers, "viewer")).filter { it.isNotEmpty() }.joinToString(" · "), "LIVE") { m.openTwitch(l.login) }
        else Row(Modifier.fillMaxWidth().card().padding(10.dp).combinedClickableOnce { m.openTwitch(l.login) }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) { Face(l.pic, l.name, 38.dp); Text(l.name, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall); Small("Not live") }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun Site(m: Model, url: String, front: Boolean, modifier: Modifier) {
    var web by remember { mutableStateOf<WebView?>(null) }; val asked = remember { arrayOf("") }
    var could by remember { mutableStateOf(false) }
    BackHandler(front && could) { web?.goBack() }
    LaunchedEffect(url, web) { web?.let { if (asked[0] != url) { asked[0] = url; it.loadUrl(url) } } }
    LaunchedEffect(front) { if (!front) web?.evaluateJavascript("document.querySelectorAll('video').forEach(function(v){v.pause()})", null) }
    AndroidView({ c ->
        WebView(c).apply {
            settings.javaScriptEnabled = true; settings.domStorageEnabled = true; settings.mediaPlaybackRequiresUserGesture = false; settings.allowFileAccess = false; settings.allowContentAccess = false
            settings.userAgentString = Policy.browserUserAgent(settings.userAgentString)
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
            addJavascriptInterface(object { @JavascriptInterface fun post(json: String?) { if (json != null && json.length < 20_000) this@apply.post { m.record(json) } }; @JavascriptInterface fun event(json: String?) {} }, "TVBridge")
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) WebViewCompat.addDocumentStartJavaScript(this, "window.__TV_DEVICE=${m.data.words("device", "This phone").q()};window.__TV_ACCOUNT=${m.data.words("account").q()};" + c.assets.open("web/twitch-android.js").reader().readText(), setOf("https://*.twitch.tv"))
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun doUpdateVisitedHistory(v: WebView, u: String?, again: Boolean) { could = v.canGoBack() }
                override fun onPageFinished(v: WebView, u: String?) { m.twitch.start() }
                override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean { val h = r.url.host.orEmpty(); if (r.url.scheme == "https" && (h == "twitch.tv" || h.endsWith(".twitch.tv"))) return false; if (r.url.scheme == "https") m.external(r.url.toString()); return true }
            }
            setBackgroundColor(android.graphics.Color.BLACK); web = this
        }
    }, modifier.graphicsLayer { alpha = if (front) 1f else 0f }, onRelease = { it.destroy() })
}
