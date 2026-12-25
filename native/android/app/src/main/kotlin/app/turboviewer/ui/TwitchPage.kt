// Who is live on Twitch; a channel opens on Twitch's own site inside the app, with our recorder in it.
package app.turboviewer.ui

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
import app.turboviewer.Page
import app.turboviewer.Policy
import app.turboviewer.many
import app.turboviewer.q
import turbonzl.kit.*

@Composable
fun TwitchPage(m: Model, page: Page.Twitch, room: PaddingValues) {
    val site = page.site
    if (site != null) { Site(m, site, room) { page.site = null; m.twitch.start() }; return }
    val t = m.twitch
    LaunchedEffect(Unit) { t.load() }
    Grid(rememberLazyGridState(), room) {
        whole("top") { Section("Alerts") { Toggle("Tell me when a channel I watch goes live", t.alerts) { t.alerts(it) }; if (!t.signedIn) KButton("Sign in to Twitch") { page.site = "https://m.twitch.tv/login" } } }
        t.follows?.let { group("Channels you follow", it, page) }
        group("Channels you watched", t.mine, page)
        group("Live on Twitch", t.top, page)
        if (t.state.isNotEmpty()) whole("state") { if (t.state.endsWith(".")) Sorry(t.state) { t.load() } else Busy() }
    }
}
private fun LazyGridScope.group(title: String, all: List<Live>, page: Page.Twitch) {
    if (all.isEmpty()) return
    whole(title) { Text(title, Modifier.padding(start = 6.dp, top = 8.dp), style = MaterialTheme.typography.titleMedium) }
    items(all, { title + it.login }) { l ->
        if (l.live) Line(l.preview, l.title.ifEmpty { l.name }, listOf(l.name, l.game, many(l.viewers, "viewer")).filter { it.isNotEmpty() }.joinToString(" · "), "LIVE") { page.site = "https://m.twitch.tv/${l.login}" }
        else Row(Modifier.fillMaxWidth().card().padding(10.dp).combinedClickableOnce { page.site = "https://m.twitch.tv/${l.login}" }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) { Face(l.pic, l.name, 38.dp); Text(l.name, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall); Small("Not live") }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun Site(m: Model, url: String, room: PaddingValues, close: () -> Unit) {
    var web by remember { mutableStateOf<WebView?>(null) }
    BackHandler { web?.let { if (it.canGoBack()) it.goBack() else close() } ?: close() }
    AndroidView({ c ->
        WebView(c).apply {
            settings.javaScriptEnabled = true; settings.domStorageEnabled = true; settings.mediaPlaybackRequiresUserGesture = false; settings.allowFileAccess = false; settings.allowContentAccess = false
            settings.userAgentString = Policy.browserUserAgent(settings.userAgentString)
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
            addJavascriptInterface(object { @JavascriptInterface fun post(json: String?) { if (json != null && json.length < 20_000) this@apply.post { m.record(json) } }; @JavascriptInterface fun event(json: String?) {} }, "TVBridge")
            if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) WebViewCompat.addDocumentStartJavaScript(this, "window.__TV_DEVICE=${m.data.words("device", "This phone").q()};window.__TV_ACCOUNT=${m.data.words("account").q()};" + c.assets.open("web/twitch-android.js").reader().readText(), setOf("https://*.twitch.tv"))
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean { val h = r.url.host.orEmpty(); if (r.url.scheme == "https" && (h == "twitch.tv" || h.endsWith(".twitch.tv"))) return false; if (r.url.scheme == "https") m.external(r.url.toString()); return true }
            }
            setBackgroundColor(android.graphics.Color.BLACK); loadUrl(url); web = this
        }
    }, Modifier.fillMaxSize().padding(room.calculateTopPadding().let { PaddingValues(top = it, bottom = room.calculateBottomPadding()) }), onRelease = { it.destroy() })
}
