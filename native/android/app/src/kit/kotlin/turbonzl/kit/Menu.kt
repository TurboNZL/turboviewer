// The menus: one for holding an item, the dots, the order of a list and the editor. Drawn in the window itself (not as a popup of its own), so that in
// Liquid Glass they are real glass over the page. Each style opens them its own way, after the engine's .bt-menu rules.
package turbonzl.kit

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.GraphicsLayerScope
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.kyant.backdrop.backdrops.LayerBackdrop
import kotlinx.coroutines.delay
import kotlin.math.roundToInt

/** `group`: a line above it. `run` happens as the menu closes. */
class MenuItem(val label: String, val bad: Boolean = false, val on: Boolean = false, val group: Boolean = false, val icon: Int? = null, val run: () -> Unit)

/** `at`: where it opens, in the window. */
class MenuSpec(val at: Offset, val items: List<MenuItem>, val title: String = "", val key: String = "")

class Menus { var open by mutableStateOf<MenuSpec?>(null) }
val LocalMenus = staticCompositionLocalOf { Menus() }

/** Remembers where the finger last went down, for a menu that opens at the finger. */
class Finger { var at = Offset.Zero }
fun Modifier.follow(finger: Finger, down: () -> Unit = {}) = pointerInput(finger) { awaitEachGesture { finger.at = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial).position; down() } }

@Composable
fun MenuHost(menus: Menus, behind: LayerBackdrop) {
    val spec = menus.open
    var shown by remember { mutableStateOf<MenuSpec?>(null) }
    val grow = remember { Animatable(0f) }
    val look = LocalLook.current
    val dark = LocalPalette.current.dark
    val lively = look.glass || look.id == "expressive"
    LaunchedEffect(spec) {
        if (spec != null) { shown = spec; grow.snapTo(0f); if (lively) grow.animateTo(1f, spring(dampingRatio = if (look.glass) 0.62f else 0.75f, stiffness = 380f)) else grow.animateTo(1f, tween(110)) }
        else if (shown != null) { grow.animateTo(0f, tween(if (lively) 170 else 90)); shown = null }
    }
    val now = shown ?: return
    BackHandler(spec != null) { menus.open = null }
    val p = LocalPalette.current
    val density = LocalDensity.current
    var size by remember(now) { mutableStateOf(IntSize.Zero) }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        if (spec != null) Box(Modifier.fillMaxSize().clickable(remember { MutableInteractionSource() }, null) { menus.open = null })
        val edge = with(density) { 10.dp.toPx() }
        val top = with(density) { 40.dp.toPx() }
        val w = constraints.maxWidth; val h = constraints.maxHeight
        // to the right and below the finger when there is room, else as close to it as fits
        val x = now.at.x.coerceIn(edge, maxOf(edge, w - size.width - edge))
        val y = (if (now.at.y + size.height + edge * 3 > h) now.at.y - size.height else now.at.y).coerceIn(top, maxOf(top, h - size.height - edge * 3))
        val motion: GraphicsLayerScope.() -> Unit = {
            val g = grow.value
            transformOrigin = if (size == IntSize.Zero) TransformOrigin.Center else TransformOrigin(((now.at.x - x) / size.width).coerceIn(0f, 1f), ((now.at.y - y) / size.height).coerceIn(0f, 1f))
            when { look.glass -> { scaleX = 0.16f + 0.84f * g; scaleY = 0.10f + 0.90f * g; alpha = (g * 2.4f).coerceIn(0f, 1f) }; look.id == "expressive" -> { scaleX = 0.86f + 0.14f * g; scaleY = 0.5f + 0.5f * g; alpha = (g * 2f).coerceIn(0f, 1f) }; else -> alpha = g.coerceIn(0f, 1f) }
        }
        val shape = RoundedCornerShape(look.menu)
        val face = when {
            look.glass -> Modifier.glass(behind, look.menu, thick = true, scale = motion).drawBehind { sheen(dark) }
            else -> Modifier.graphicsLayer(motion).shadow(12.dp, shape).background(look.menuFill(p), shape).then(look.menuLine(p)?.let { Modifier.border(1.dp, it, shape) } ?: Modifier).clip(shape)
        }
        Column(Modifier.offset { IntOffset(x.roundToInt(), y.roundToInt()) }.width(236.dp).onSizeChanged { size = it }.then(face).pointerInput(Unit) { awaitEachGesture { awaitFirstDown() } }.verticalScroll(rememberScrollState()).padding(if (look.glass) 7.dp else if (look.id == "expressive") 8.dp else 4.dp), verticalArrangement = Arrangement.spacedBy(if (look.id == "expressive") 2.dp else 0.dp)) {
            if (now.title.isNotEmpty()) Text(now.title, Modifier.padding(horizontal = 12.dp, vertical = 8.dp), style = MaterialTheme.typography.labelMedium, color = p.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            now.items.forEachIndexed { i, item -> MenuRow(menus, item, i, now.items.size, now) }
        }
    }
}

@Composable
private fun MenuRow(menus: Menus, item: MenuItem, i: Int, count: Int, spec: MenuSpec) {
    val p = LocalPalette.current
    val look = LocalLook.current
    val expressive = look.id == "expressive"
    val source = remember { MutableInteractionSource() }
    if (item.group) HorizontalDivider(Modifier.padding(horizontal = 12.dp, vertical = 4.dp), thickness = if (expressive) 2.dp else 1.dp, color = p.fg.copy(alpha = 0.14f))
    // Expressive: the rows pop in one after another, and are round only where the menu is
    val pop = remember(spec) { Animatable(if (expressive) 0f else 1f) }
    LaunchedEffect(spec) { if (expressive) { delay(20L * (i + 1)); pop.animateTo(1f, spring(dampingRatio = 0.8f, stiffness = 380f)) } }
    val held by source.collectIsPressedAsState()
    val top by animateDpAsState(if (held || item.on) 22.dp else if (i == 0) 16.dp else 6.dp, spring(dampingRatio = 0.6f, stiffness = 800f), label = "top")
    val end by animateDpAsState(if (held || item.on) 22.dp else if (i == count - 1) 16.dp else 6.dp, spring(dampingRatio = 0.6f, stiffness = 800f), label = "end")
    val shape = when { expressive -> RoundedCornerShape(top.coerceAtLeast(0.dp), top.coerceAtLeast(0.dp), end.coerceAtLeast(0.dp), end.coerceAtLeast(0.dp)); else -> RoundedCornerShape((look.menu - 7.dp).coerceAtLeast(0.dp)) }
    val fill = when { item.on && expressive -> p.ex.pc; item.on -> p.accent.copy(alpha = 0.22f); expressive -> p.ex.s2; else -> Color.Transparent }
    Row(Modifier.fillMaxWidth().graphicsLayer { val g = pop.value; alpha = g.coerceIn(0f, 1f); scaleX = 0.72f + 0.28f * g; scaleY = 0.72f + 0.28f * g }.squeeze(source, 0.97f).clip(shape).background(fill).clickable(source, LocalIndication.current, role = Role.Button) { menus.open = null; item.run() }.heightIn(min = 44.dp).padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        if (item.icon != null) { Glyph(item.icon, null, Modifier.size(18.dp), if (item.bad) p.bad else p.fg); Spacer(Modifier.width(12.dp)) }
        Text(item.label, Modifier.weight(1f), color = if (item.bad) p.bad else if (item.on && expressive) p.ex.onPc else p.fg, fontSize = 15.sp, style = MaterialTheme.typography.bodyLarge)
        if (item.on) Icon(Icons.Filled.Check, null, Modifier.size(18.dp), tint = if (expressive) p.ex.onPc else p.accent)
    }
}
/** A sheet from the bottom in the style's own shape and fill. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Sheet(onDismiss: () -> Unit, whole: Boolean = false, content: @Composable ColumnScope.() -> Unit) {
    val p = LocalPalette.current
    val l = LocalLook.current
    val r = if (l.glass) 34.dp else if (l.expressive) 32.dp else l.bar
    val shape = if (l.glass) RoundedCornerShape(r) else RoundedCornerShape(topStart = r, topEnd = r)
    ModalBottomSheet(onDismissRequest = onDismiss, modifier = if (l.glass) Modifier.padding(horizontal = 8.dp).rim(p.dark, shape) else Modifier, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = whole), shape = shape, containerColor = l.menuFill(p).copy(alpha = if (l.glass) 0.96f else 1f), contentColor = p.fg,
        dragHandle = { Box(Modifier.padding(vertical = 10.dp).size(38.dp, 4.dp).clip(RoundedCornerShape(minOf(l.control, 2.dp))).background(p.fg.copy(alpha = 0.3f))) }, content = content)
}
