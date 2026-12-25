@file:OptIn(ExperimentalLayoutApi::class)

// The window: the page, the bar with the five tabs, and on top of them the video and Shorts screens, which leave a gap that YouTube's player shows through.
package app.turboviewer.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.interaction.MutableInteractionSource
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
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.lerp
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
import turbonzl.kit.liquid.LiquidBottomTab
import turbonzl.kit.liquid.LiquidBottomTabs

@Composable
fun App(m: Model) = KeepTheme(m.style, m.palette, m.follow, m.palettes, m::wear) {
    val menus = remember { Menus() }
    val keep = rememberSaveableStateHolder()
    val top = WindowInsets.statusBars.getTop(LocalDensity.current)
    LaunchedEffect(top) { if (top > 0) m.tube.top = top }
    if (LocalLook.current.glass) LaunchedEffect(Unit) { GlassStage.open() }
    // over a video the clock is white whatever the colours are (after KeepTheme's own choice)
    val view = LocalView.current; val night = LocalPalette.current.dark; val dark = night || m.place == Place.WATCH || m.place == Place.SHORTS
    SideEffect { WindowCompat.getInsetsController(m.act.window, view).apply { isAppearanceLightStatusBars = !dark; isAppearanceLightNavigationBars = !night && m.place != Place.SHORTS } }
    CompositionLocalProvider(LocalMenus provides menus) {
        when (m.place) {
            Place.NONE -> keep.SaveableStateProvider("shell") { Shell(m, menus) }
            Place.WATCH -> WatchScreen(m, menus)
            Place.SHORTS -> ShortsScreen(m, menus)
            Place.SIGNIN -> SignIn(m)
        }
    }
}

/** The page itself. Liquid Glass: four soft lights, so that glass has something to bend; the other styles are one colour. (TurboKeep's, until the kit has it.) */
@Composable
fun Modifier.wash(): Modifier {
    val p = LocalPalette.current
    if (!LocalLook.current.glass) return background(p.bg)
    val d = p.dark
    return background(p.bg).drawBehind {
        fun light(x: Float, y: Float, wide: Float, high: Float, c: Color, a: Float) {
            val r = wide.dp.toPx()
            withTransform({ translate(size.width * x, size.height * y); scale(1f, high / wide, Offset.Zero) }) { drawCircle(Brush.radialGradient(listOf(c.copy(alpha = a), c.copy(alpha = 0f)), Offset.Zero, r), r, Offset.Zero) }
        }
        light(0.06f, -0.08f, 595f, 397f, p.accent, if (d) 0.40f else 0.46f)
        light(0.98f, 0.06f, 499f, 365f, p.top, if (d) 0.30f else 0.38f)
        light(0.62f, 1.12f, 555f, 397f, p.bad, if (d) 0.18f else 0.22f)
        light(0.30f, 0.60f, 384f, 288f, p.good, if (d) 0.10f else 0.16f)
    }
}

/** Google's own sign-in page shows below this bar; it is the one page that is not ours. */
@Composable
private fun SignIn(m: Model) = Row(Modifier.fillMaxWidth().background(LocalPalette.current.bg).statusBarsPadding().height(56.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
    IconKey(R.drawable.ic_l_x, "Close", bare = true) { m.back() }
    Text(if (m.signingIn == Tube.Who.CHANNEL) "Choose a channel" else "Sign in with Google", Modifier.padding(start = 8.dp), style = MaterialTheme.typography.titleMedium)
}

@Composable
private fun Shell(m: Model, menus: Menus) {
    val behind = rememberLayerBackdrop()
    val look = LocalLook.current
    val attached = !look.glass && !look.grouped
    val density = LocalDensity.current
    val nowhere = remember { FocusRequester() }
    var top by remember { mutableIntStateOf(0) }
    var bottom by remember { mutableIntStateOf(0) }
    val typing = WindowInsets.isImeVisible
    val pages = rememberSaveableStateHolder()
    Box(Modifier.fillMaxSize()) {
        // clearing the focus would only give it to the first field on the screen: it goes here instead
        Box(Modifier.size(0.dp).focusRequester(nowhere).focusable())
        Box(Modifier.fillMaxSize().layerBackdrop(behind).wash()) {
            val corner = if (m.mini) 132.dp else 0.dp // what the corner player covers can be scrolled out from under it
            val room = with(density) { PaddingValues(start = 12.dp, end = 12.dp, top = top.toDp() + 8.dp, bottom = bottom.toDp() + 12.dp + corner) }
            AnimatedContent(m.tab to m.stack.lastOrNull(), label = "page", transitionSpec = {
                val right = if (targetState.first != initialState.first) targetState.first > initialState.first else targetState.second != null
                (slideInHorizontally(spring(dampingRatio = 0.9f, stiffness = 500f)) { if (right) it / 5 else -it / 5 } + fadeIn()) togetherWith fadeOut(spring(stiffness = 1500f))
            }) { (tab, page) ->
                pages.SaveableStateProvider(page?.let { System.identityHashCode(it) } ?: tab.name) {
                    when (page) {
                        is Page.Listing -> ListingPage(m, page, room)
                        is Page.Bell -> BellPage(m, room)
                        is Page.Twitch -> TwitchPage(m, page, room)
                        is Page.Told -> DescribedPage(m, page.name, room, page.id)
                        null -> when (tab) { Tab.HOME, Tab.SHORTS -> HomePage(m, room); Tab.YOU -> DescribedPage(m, "you", room); Tab.STATS -> DescribedPage(m, "stats", room); Tab.SETTINGS -> DescribedPage(m, "settings", room) }
                    }
                }
            }
        }
        // what scrolls under the clock fades out
        val bg = LocalPalette.current.bg
        Box(Modifier.fillMaxWidth().windowInsetsTopHeight(WindowInsets.statusBars.add(WindowInsets(top = 14.dp))).background(Brush.verticalGradient(0f to bg.copy(alpha = 0.92f), 0.6f to bg.copy(alpha = 0.75f), 1f to bg.copy(alpha = 0f))))
        if (look.grouped) Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(with(density) { bottom.toDp() } + 18.dp).background(Brush.verticalGradient(0f to bg.copy(alpha = 0f), 0.22f to bg, 1f to bg)))
        TopBar(m, behind, nowhere, Modifier.align(Alignment.TopCenter).onSizeChanged { top = it.height })
        Column(Modifier.align(Alignment.BottomCenter).onSizeChanged { bottom = it.height; if (!typing) m.tube.bottom = it.height }.imePadding().then(if (typing || attached) Modifier else Modifier.navigationBarsPadding()).then(if (attached) Modifier else Modifier.padding(horizontal = if (look.grouped) 8.dp else 12.dp).padding(bottom = 8.dp)), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Box(if (attached) Modifier.padding(horizontal = 8.dp) else Modifier) { NoticeBar(m, behind) }
            if (!typing) Dock(m, behind)
        }
        MenuHost(menus, behind)
    }
}

/** The five tabs: the glass bar in Liquid Glass (drag the lens along it), a slab in Expressive, a bar along the edge in the others. */
@Composable
private fun Dock(m: Model, behind: LayerBackdrop) {
    val p = LocalPalette.current
    val l = LocalLook.current
    val tabs = Tab.entries
    if (l.glass && GlassStage.panes < 3) {
        // the same bar without its lens, for the first moments
        Row(Modifier.fillMaxWidth().glass(behind, 100.dp, pane = 3).height(64.dp).padding(4.dp)) {
            for (t in tabs) Column(Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(100.dp)).background(if (t == m.tab) p.fg.copy(alpha = 0.1f) else Color.Transparent).clickable { m.visit(t) }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically)) {
                val ink = if (t == m.tab) p.accent else p.fg
                Glyph(t.icon, null, Modifier.size(23.dp), ink); Text(t.label, style = MaterialTheme.typography.labelSmall, color = ink)
            }
        }
        return
    }
    if (l.glass) {
        val at = remember { { tabs.indexOf(m.tab) } }
        LiquidBottomTabs(at, { if (tabs[it] != m.tab) m.visit(tabs[it]) }, behind, tabs.size, Modifier.fillMaxWidth()) {
            for (t in tabs) LiquidBottomTab({ m.visit(t) }, Modifier.semantics { selected = t == m.tab }) {
                Glyph(t.icon, null, Modifier.size(23.dp), p.fg)
                Text(t.label, style = MaterialTheme.typography.labelSmall, color = p.fg)
            }
        }
        return
    }
    val slab = if (l.grouped) Modifier.clip(RoundedCornerShape(8.dp, 8.dp, 28.dp, 28.dp)).background(l.barFill(p)) else Modifier.background(l.barFill(p)).navigationBarsPadding()
    BoxWithConstraints(Modifier.fillMaxWidth().then(slab).height(if (l.grouped) 68.dp else 60.dp)) {
        val each = maxWidth / tabs.size
        val at by animateDpAsState(each * tabs.indexOf(m.tab), spring(dampingRatio = 0.75f, stiffness = 420f), label = "tab")
        if (l.tab == turbonzl.kit.Tab.PILL) {
            // TurboKeep's: a pill between the others; at an end of the slab it takes the slab's own corners, and it turns from one into the other on the way
            val where = at / each; val last = tabs.lastIndex
            val first = (1f - where).coerceIn(0f, 1f); val end = (where - (last - 1)).coerceIn(0f, 1f)
            val round = 28.dp; val high = 6.dp; val low = 22.dp
            Box(Modifier.offset(x = at).width(each).fillMaxHeight().padding(6.dp).clip(RoundedCornerShape(lerp(round, high, first), lerp(round, high, end), lerp(round, low, end), lerp(round, low, first))).background(p.ex.sc))
        }
        if (l.tab == turbonzl.kit.Tab.UNDERLINE) Box(Modifier.align(Alignment.BottomStart).offset(x = at).width(each).height(3.dp).background(p.accent))
        Row(Modifier.fillMaxSize()) {
            for (t in tabs) {
                val on = t == m.tab
                val source = remember { MutableInteractionSource() }
                Column(Modifier.weight(1f).fillMaxHeight().squeeze(source, 0.92f).clickable(source, null, role = Role.Tab) { m.visit(t) }.semantics { selected = on }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                    val ink = if (on) l.tabInk(p) else p.muted
                    val pop by animateFloatAsState(if (on && l.expressive) 1.14f else 1f, spring(dampingRatio = 0.4f, stiffness = 500f), label = "pop")
                    Glyph(t.icon, null, Modifier.size(22.dp).graphicsLayer { scaleX = pop; scaleY = pop }, ink)
                    Text(t.label, style = MaterialTheme.typography.labelSmall, fontWeight = if (on && l.expressive) FontWeight.ExtraBold else null, color = ink)
                }
            }
        }
    }
}

/** Search and the bell; on a screen opened from a tab, the way back and its name. */
@Composable
private fun TopBar(m: Model, behind: LayerBackdrop, nowhere: FocusRequester, modifier: Modifier) {
    val p = LocalPalette.current
    val l = LocalLook.current
    val page = m.page
    val apart = l.glass || l.expressive
    val searching = page is Page.Listing && page.feed == "search"
    if (page == null && (m.tab == Tab.STATS || m.tab == Tab.SETTINGS)) { Spacer(modifier.statusBarsPadding().height(6.dp)); return }
    val keyboard = LocalSoftwareKeyboardController.current
    var text by remember(page) { mutableStateOf(if (searching) page.title else "") }
    var focused by remember { mutableStateOf(false) }
    val box = when { l.glass -> Modifier.height(50.dp).glass(behind, 100.dp); l.expressive -> Modifier.height(50.dp).clip(RoundedCornerShape(100.dp)).background(p.ex.s2); else -> Modifier.height(44.dp).clip(RoundedCornerShape(minOf(l.control, 22.dp))).background(p.fg.copy(alpha = 0.08f)) }
    Row(modifier.statusBarsPadding().padding(horizontal = 10.dp, vertical = 6.dp).fillMaxWidth().then(if (apart) Modifier else Modifier.bar(behind).padding(6.dp)), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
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

@Composable
fun NoticeBar(m: Model, behind: LayerBackdrop?) {
    val p = LocalPalette.current
    val l = LocalLook.current
    AnimatedContent(m.notice, transitionSpec = { (slideInVertically { it / 2 } + fadeIn()) togetherWith fadeOut() }, label = "notice") { n ->
        if (n == null) Spacer(Modifier.fillMaxWidth())
        else {
            val fill = when { l.glass && behind != null -> Modifier.glass(behind, 26.dp, thick = true); l.expressive -> Modifier.clip(RoundedCornerShape(26.dp)).background(p.ex.pc); else -> Modifier.clip(RoundedCornerShape(minOf(l.card, 24.dp))).background(p.raised) }
            Row(Modifier.fillMaxWidth().then(fill).clickable { m.hush() }.heightIn(min = 52.dp).padding(start = 20.dp, end = 8.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(n.message, Modifier.weight(1f), color = if (l.expressive) p.ex.onPc else p.fg, style = MaterialTheme.typography.bodyMedium)
                n.undo?.let { undo -> KButton("Undo", strong = true) { m.hush(); undo() } }
            }
        }
    }
}
