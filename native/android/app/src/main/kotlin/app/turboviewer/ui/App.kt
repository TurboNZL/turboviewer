@file:OptIn(ExperimentalLayoutApi::class)

// The window: the page, the bar with the five tabs, and on top of them the video and Shorts screens, which leave a gap that YouTube's player shows through.
package app.turboviewer.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat
import app.turboviewer.Model
import app.turboviewer.Page
import app.turboviewer.Place
import app.turboviewer.R
import app.turboviewer.Tab
import app.turboviewer.Tube
import com.kyant.backdrop.backdrops.LayerBackdrop
import com.kyant.backdrop.backdrops.layerBackdrop
import com.kyant.backdrop.backdrops.rememberLayerBackdrop
import turbonzl.kit.*

@Composable
fun App(m: Model) = KitTheme(m.style, m.palette, m.follow, m.palettes, m::wear) {
    val menus = remember { Menus() }
    val layers = remember { Layers() }
    val keep = rememberSaveableStateHolder()
    val top = WindowInsets.statusBars.getTop(LocalDensity.current)
    LaunchedEffect(top) { if (top > 0) m.tube.top = top }
    if (LocalLook.current.glass) LaunchedEffect(Unit) { GlassStage.open() }
    // over a video the clock is white whatever the colours are (after KitTheme's own choice)
    val view = LocalView.current; val night = LocalPalette.current.dark; val dark = night || m.place == Place.WATCH || m.place == Place.SHORTS
    val edge = LocalLook.current.let { !it.glass && !it.grouped } // the dock runs under the phone's own bar
    SideEffect { WindowCompat.getInsetsController(m.act.window, view).apply { isAppearanceLightStatusBars = !dark; isAppearanceLightNavigationBars = !night && (m.place != Place.SHORTS || edge) } }
    CompositionLocalProvider(LocalMenus provides menus, LocalLayers provides layers, LocalFaces provides m.flag("channelPics", true)) {
        when {
            m.twitching -> TwitchSide(m)
            m.place == Place.SIGNIN -> SignIn(m)
            else -> keep.SaveableStateProvider("shell") { Shell(m) }
        }
    }
}

/** Sheets, questions and menus, over everything else on a screen. */
@Composable
fun Overlays(behind: LayerBackdrop) { LocalLayers.current?.let { LayerHost(it, behind) }; MenuHost(LocalMenus.current, behind) }

/** What glass looks through where a video is playing: a web view cannot be looked through, so it is the app's own page, drawn where nobody sees it. */
@Composable
fun rememberPageBehind(): LayerBackdrop {
    val behind = rememberLayerBackdrop()
    if (LocalLook.current.glass) Box(Modifier.fillMaxSize().graphicsLayer { alpha = 0.004f }.layerBackdrop(behind).wash())
    return behind
}

/** Google's own sign-in page shows below this bar; it is the one page that is not ours. */
@Composable
private fun SignIn(m: Model) = Row(Modifier.fillMaxWidth().background(LocalPalette.current.bg).statusBarsPadding().height(56.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
    IconKey(R.drawable.ic_l_x, "Close", bare = true) { m.back() }
    Text(if (m.signingIn == Tube.Who.CHANNEL) "Choose a channel" else "Sign in with Google", Modifier.padding(start = 8.dp), style = MaterialTheme.typography.titleMedium)
}

/** The bar's height below the clock; every page knows its own from the start, so nothing moves when one takes another's place. */
private fun barred(m: Model, tab: Tab, page: Page?) = page != null || (tab != Tab.STATS && tab != Tab.SETTINGS)

@Composable
private fun Shell(m: Model) {
    val behind = rememberLayerBackdrop()
    val look = LocalLook.current
    val attached = !look.glass && !look.grouped
    val density = LocalDensity.current
    val nowhere = remember { FocusRequester() }
    val clock = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    var bottom by remember { mutableIntStateOf(0) }
    val low = with(density) { bottom.toDp() }
    val typing = WindowInsets.isImeVisible
    val pages = rememberSaveableStateHolder()
    val shorts = m.tab == Tab.SHORTS
    // Shorts show through the page: it fades off them, and is whole again at once when they are left
    val veil by animateFloatAsState(if (shorts) 0f else 1f, if (shorts) tween(240) else snap(), label = "veil")
    val panel = remember { PanelState() }
    val dock = remember { Tab.entries.map { DockItem(it.icon, it.label) } }
    // the video page lies over all of this, and what is under it is only drawn while it is folded away
    val video = m.place == Place.WATCH; val high = if (m.open) videoHeight(m) else 0.dp
    val under = Modifier.graphicsLayer { alpha = if (video && m.fold <= 0f) 0f else 1f }.then(if (video) Modifier.clearAndSetSemantics {} else Modifier)
    Box(Modifier.fillMaxSize()) {
        // clearing the focus would only give it to the first field on the screen: it goes here instead
        Box(Modifier.size(0.dp).focusRequester(nowhere).focusable())
        val over = if (shorts) rememberGlowBehind(m, low) else if (m.full) rememberPageBehind() else behind
        Box(Modifier.fillMaxSize().layerBackdrop(behind)) { Box(Modifier.fillMaxSize().then(under)) {
            if (veil > 0f) Box(Modifier.fillMaxSize().graphicsLayer { alpha = veil }.wash())
            AnimatedContent(m.tab to m.page, label = "page", transitionSpec = {
                val right = if (targetState.first != initialState.first) targetState.first > initialState.first else targetState.second != null
                (slideInHorizontally(spring(dampingRatio = 0.9f, stiffness = 500f)) { if (right) it / 5 else -it / 5 } + fadeIn()) togetherWith fadeOut(spring(stiffness = 1500f))
            }) { (tab, page) ->
                val corner = if (m.mini) 144.dp else 0.dp // what the corner player covers at the end can be scrolled out from under it; nothing is ever pushed down by it
                val room = PaddingValues(start = 12.dp, end = 12.dp, top = clock + 8.dp + (if (barred(m, tab, page)) Tube.BAR.dp else 6.dp), bottom = low + 12.dp + (if (m.corner >= 2) corner else 0.dp))
                if (tab == Tab.SHORTS) Box(Modifier.fillMaxSize())
                else pages.SaveableStateProvider(page?.let { System.identityHashCode(it) } ?: tab.name) {
                    when (page) {
                        is Page.Listing -> ListingPage(m, page, room)
                        is Page.Bell -> BellPage(m, room)
                        is Page.Told -> DescribedPage(m, page.name, room, page.id)
                        null -> when (tab) { Tab.HOME, Tab.SHORTS -> HomePage(m, room); Tab.YOU -> DescribedPage(m, "you", room); Tab.STATS -> DescribedPage(m, "stats", room); Tab.SETTINGS -> DescribedPage(m, "settings", room) }
                    }
                }
            }
        }; if (m.open) WatchPage(m, high, low) }
        val right = slideInHorizontally(spring(dampingRatio = 0.9f, stiffness = 500f)) { it / 5 } + fadeIn()
        AnimatedVisibility(shorts, Modifier.fillMaxSize(), enter = right, exit = fadeOut(tween(90))) { ShortsScreen(m, low, panel) }
        // what scrolls under the clock fades out
        val bg = LocalPalette.current.bg
        if (!shorts) {
            Box(Modifier.graphicsLayer { alpha = if (video) m.fold.coerceIn(0f, 1f) else 1f }.fillMaxWidth().windowInsetsTopHeight(WindowInsets.statusBars.add(WindowInsets(top = 14.dp))).background(Brush.verticalGradient(0f to bg.copy(alpha = 0.92f), 0.6f to bg.copy(alpha = 0.75f), 1f to bg.copy(alpha = 0f))))
            if (look.grouped) Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(low + 18.dp).background(Brush.verticalGradient(0f to bg.copy(alpha = 0f), 0.22f to bg, 1f to bg)))
        }
        AnimatedContent(m.tab to m.page, Modifier.align(Alignment.TopCenter).graphicsLayer { alpha = if (video) m.fold.coerceIn(0f, 1f) else 1f }.then(if (video) Modifier.clearAndSetSemantics {} else Modifier), contentKey = { (tab, page) -> if (tab == Tab.SHORTS || !barred(m, tab, page)) 0 else page?.let { System.identityHashCode(it) } ?: 1 }, contentAlignment = Alignment.TopCenter, label = "bar",
            transitionSpec = { fadeIn(tween(160)) togetherWith fadeOut(tween(90)) using null }) { (tab, page) -> if (tab != Tab.SHORTS && barred(m, tab, page)) TopBar(m, page, behind, nowhere) else Spacer(Modifier.fillMaxWidth()) }
        if (video) VideoTouch(m, high)
        Panel(m, panel, if (shorts) shortsPanelTop(clock, low) else clock + high, low, over)
        val sides = if (attached) 0.dp else if (look.grouped) 8.dp else 12.dp
        Column(Modifier.align(Alignment.BottomCenter).imePadding()) {
            Box(Modifier.padding(horizontal = sides.coerceAtLeast(8.dp)).padding(bottom = if (attached || typing) 8.dp else 0.dp)) { NoticeBar(m, over) }
            // only the dock itself counts as room taken: a message must not push the page, the corner player or a Short about
            if (!typing && !m.full) Box(Modifier.onSizeChanged { bottom = it.height; m.tube.bottom = it.height }.then(if (attached) Modifier else Modifier.navigationBarsPadding().padding(start = sides, end = sides, top = 8.dp, bottom = 8.dp))) { Dock(dock, m.tab.ordinal, over) { m.visit(Tab.entries[it]) } }
        }
        Overlays(over)
    }
}

/** Search and the bell; on a screen opened from a tab, the way back and its name. */
@Composable
private fun TopBar(m: Model, page: Page?, behind: LayerBackdrop, nowhere: FocusRequester) {
    val p = LocalPalette.current
    val l = LocalLook.current
    val apart = l.glass || l.expressive
    val searching = page is Page.Listing && page.feed == "search"
    val keyboard = LocalSoftwareKeyboardController.current
    var text by remember(page) { mutableStateOf(if (searching) page.title else "") }
    var focused by remember { mutableStateOf(false) }
    val box = when { l.glass -> Modifier.height(50.dp).glass(behind, 100.dp); l.expressive -> Modifier.height(50.dp).clip(RoundedCornerShape(100.dp)).background(p.ex.s2); else -> Modifier.height(44.dp).clip(RoundedCornerShape(minOf(l.control, 22.dp))).background(p.fg.copy(alpha = 0.08f)) }
    Row(Modifier.statusBarsPadding().height(Tube.BAR.dp).padding(horizontal = 10.dp, vertical = if (apart) 6.dp else 3.dp).fillMaxWidth().then(if (apart) Modifier else Modifier.bar(behind).padding(6.dp)), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (page != null) IconKey(R.drawable.ic_l_arrow_left, "Back", size = if (apart) 50.dp else 44.dp) { m.back() }
        if (page != null && !searching) Row(Modifier.weight(1f).then(box).padding(horizontal = 18.dp), verticalAlignment = Alignment.CenterVertically) { Text(page.title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        else Row(Modifier.weight(1f).then(box).padding(start = 16.dp, end = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Glyph(R.drawable.ic_l_search, null, Modifier.size(18.dp), p.muted)
            BasicTextField(text, { text = it }, Modifier.weight(1f).padding(horizontal = 10.dp, vertical = 11.dp).onFocusChanged { focused = it.isFocused }.semantics { contentDescription = "Search YouTube" }, singleLine = true,
                textStyle = MaterialTheme.typography.bodyMedium.copy(color = p.fg), cursorBrush = SolidColor(p.accent), keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { keyboard?.hide(); nowhere.requestFocus(); if (searching) m.back(); m.search(text) }),
                decorationBox = { field -> Box { if (text.isEmpty()) Text("Search YouTube", color = p.muted, style = MaterialTheme.typography.bodyMedium, maxLines = 1); field() } })
            if (text.isNotEmpty() && focused) IconKey(R.drawable.ic_l_x, "Clear the search", size = 36.dp, bare = true) { text = "" }
        }
        if (page == null) IconKey(R.drawable.ic_l_bell, "Notifications", size = if (apart) 50.dp else 44.dp) { m.open(Page.Bell()) }
    }
}

/** What just happened, over the dock or under a video. */
@Composable
fun NoticeBar(m: Model, behind: LayerBackdrop) = m.notice.let { n -> Notice(n?.message, behind, "Undo", n?.undo?.let { undo -> { m.hush(); undo() } }) { m.hush() } }
