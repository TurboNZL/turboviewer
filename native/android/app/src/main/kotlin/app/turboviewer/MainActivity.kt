package app.turboviewer

import android.Manifest
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.Icon
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Rational
import android.view.OrientationEventListener
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.ComposeView
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import app.turboviewer.ui.App
import app.turboviewer.ui.CornerKeys
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlinx.coroutines.launch
import turbonzl.kit.Palette

/** The window: YouTube's hidden pages behind, our own screens in front of them (Tube.kt says how they are stacked). */
class MainActivity : ComponentActivity() {
    private lateinit var data: Data
    lateinit var model: Model; private set
    private lateinit var tube: Tube
    private lateinit var screens: ComposeView
    private var awake = false

    private val scan = registerForActivityResult(ScanContract()) { r -> r.contents?.let { if (!model.links.scanned(it)) model.say("That is not a TurboViewer pairing code.") } }
    private val askNotify = registerForActivityResult(ActivityResultContracts.RequestPermission()) { if (!it) model.say("Android will not show the alerts without that permission.") }
    private val pickFile = registerForActivityResult(ActivityResultContracts.OpenDocument()) { it?.let(model.history::import) }
    private var password = ""
    private val saveFile = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { it?.let { to -> model.history.backup(to, password) }; password = "" }
    fun scanCode() = scan.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setBeepEnabled(false).setOrientationLocked(false).setPrompt("Point at the code on your computer"))
    fun chooseFile() = pickFile.launch(arrayOf("*/*"))
    fun saveBackup(pass: String) { password = pass; saveFile.launch("turboviewer-${java.time.LocalDate.now()}.json") }
    fun askNotifications() { if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) askNotify.launch(Manifest.permission.POST_NOTIFICATIONS) }

    private val back = object : OnBackPressedCallback(true) { override fun handleOnBackPressed() { if (!model.back()) moveTaskToBack(true) } }
    private val heard = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) = when (i.action) {
            PLAY -> tube.pipCmd("play"); PREV -> tube.pipCmd("prev"); NEXT -> tube.pipCmd("next")
            // headphones unplugged or Bluetooth gone: quiet, not out of the phone's speaker
            AudioManager.ACTION_AUDIO_BECOMING_NOISY -> tube.pauseAll()
            else -> Unit
        }
    }
    /**
     * The app stands upright; only a video in full screen lies on its side (owner, 25 Dec). Turning the phone with a video open makes it full, turning it back
     * ends that. One the button made stays until the phone was on its side and is upright again.
     */
    private var turning: OrientationEventListener? = null
    /** A new one each time: it reports only a change of angle and remembers the last one, so one used before says nothing about a phone held still. */
    private fun listener() = object : OrientationEventListener(this) {
        override fun onOrientationChanged(deg: Int) {
            if (deg < 0) { turn.removeCallbacks(turnNow); turn.removeCallbacks(backNow); return }
            if (Policy.sideways(deg)) { wide = true; turn.removeCallbacks(backNow); if (!turn.hasCallbacks(turnNow)) turn.postDelayed(turnNow, TURN_HELD) }
            else { turn.removeCallbacks(turnNow); if (!Policy.upright(deg)) turn.removeCallbacks(backNow) else if (!turn.hasCallbacks(backNow)) turn.postDelayed(backNow, BACK_HELD) }
        }
    }
    /** The phone lies on its side; and it may take the video along (not when the person has just left full screen that way). */
    private var wide = false; private var free = true
    /**
     * A video goes full screen only for a phone that was *turned*: seen upright with this video page open, then held on its side for a moment. A phone already
     * tilted when a video is opened (lying down, walking, picked up) opens it upright.
     */
    private var stood = false
    private val turn = Handler(Looper.getMainLooper())
    private val turnNow = Runnable { if (stood && free && !model.full && model.place == Place.WATCH && !model.pip && !model.twitching && !tall() && turns()) { free = false; model.fullScreen(true) } }
    /** Upright has to last too: a phone tipped in the hand or watched lying down passes through it, and full screen must not drop for that. */
    private val backNow = Runnable { val was = wide; wide = false; free = true; stood = true; if (was && model.full) model.fullScreen(false) }
    private fun turns() = android.provider.Settings.System.getInt(contentResolver, android.provider.Settings.System.ACCELEROMETER_ROTATION, 1) == 1

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        enableEdgeToEdge()
        AdBlock.ensure(applicationContext)
        data = Data(this)
        val root = FrameLayout(this)
        model = Model(this, data, lifecycleScope)
        model.night = dark(resources.configuration); model.readVideoLook(); model.readLook()
        tube = Tube(this, data, root, model); model.tube = tube
        screens = ComposeView(this).apply { setContent { App(model) }; translationZ = Tube.SCREENS; outlineProvider = null }
        root.addView(screens, FrameLayout.LayoutParams(-1, -1))
        tube.cornerKeys.addView(ComposeView(this).apply { setContent { CornerKeys(model) } }, FrameLayout.LayoutParams(-1, -1))
        setContentView(root)
        onBackPressedDispatcher.addCallback(this, back)
        ContextCompat.registerReceiver(this, heard, IntentFilter().apply { addAction(PLAY); addAction(PREV); addAction(NEXT) }, ContextCompat.RECEIVER_NOT_EXPORTED)
        registerReceiver(heard, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
        lifecycleScope.launch {
            try { data.open(); model.links.start(); model.updates.start(); model.described.ready(); model.history.learn() } catch (e: CoreError) { model.history.error = "The history could not be read: ${e.message}" }
            model.signedIn = tube.signedIn; model.twitch.start()
        }
        if (saved == null) follow(intent)
    }

    override fun onNewIntent(i: Intent) { super.onNewIntent(i); setIntent(i); follow(i) }
    private fun follow(i: Intent) {
        if (i.action == Intent.ACTION_MAIN && i.data == null && i.getStringExtra(TwitchAlerts.EXTRA) == null) { opened(i.component?.className.orEmpty()); return }
        i.getStringExtra(TwitchAlerts.EXTRA)?.let { val who = it.trim('/').takeIf(Regex("[a-z0-9_]{2,25}")::matches); if (who != null) model.openTwitch(who) else model.openTwitch(); return }
        val link = i.dataString ?: return
        if (link.startsWith("turboviewer:")) { if (!model.links.scanned(link)) model.say("That pairing code is not complete.") } else model.openPath(link)
    }

    /** From one of the icons on the home screen: each opens its own part, and what was going on there stays. */
    private fun opened(icon: String) = when {
        icon.endsWith(".TwitchEntry") -> model.openTwitch()
        icon.endsWith(".YouTubeEntry") || !entryOn("YouTubeEntry") -> { model.leaveTwitch(); if (model.tab == Tab.SETTINGS) model.visit(Tab.HOME) else Unit }
        else -> model.visit(Tab.SETTINGS)
    }
    private fun entryName(name: String) = ComponentName(this, "app.turboviewer.$name")
    fun entryOn(name: String) = packageManager.getComponentEnabledSetting(entryName(name)) != PackageManager.COMPONENT_ENABLED_STATE_DISABLED
    fun entry(name: String, on: Boolean) = packageManager.setComponentEnabledSetting(entryName(name), if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP)
    private fun dark(c: Configuration) = c.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    override fun onResume() { super.onResume(); model.signedIn = tube.signedIn; model.history.resumed() }
    override fun onStop() { super.onStop(); model.history.left() }
    override fun onDestroy() { unregisterReceiver(heard); turning?.disable(); model.links.stop(); model.updates.stop(); tube.destroy(); super.onDestroy() }

    // ---- the whole screen, and what is kept on ----

    /** After the place, the corner or full screen changed. */
    fun barsChanged() {
        val full = model.full
        window.attributes = window.attributes.apply { layoutInDisplayCutoutMode = if (!full) WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT else if (Build.VERSION.SDK_INT >= 30) WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS else WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES }
        WindowCompat.getInsetsController(window, screens).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (full) hide(WindowInsetsCompat.Type.systemBars()) else show(WindowInsetsCompat.Type.systemBars())
        }
        if (wide) free = false
        requestedOrientation = if (full && !tall()) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        if (model.place == Place.WATCH) { if (turning == null) turning = listener().also { it.enable() } } else { turning?.disable(); turning = null; turn.removeCallbacks(turnNow); turn.removeCallbacks(backNow); wide = false; free = true; stood = false }
        pipChanged()
    }
    private fun tall() = tube.videoH > tube.videoW && tube.videoW > 0
    fun keepAwake(on: Boolean) { if (on != awake) { awake = on; if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) } }
    fun bareColour(p: Palette) { window.setBackgroundDrawable(ColorDrawable(p.bg.toArgb())) }

    override fun onConfigurationChanged(c: Configuration) {
        super.onConfigurationChanged(c); model.night = dark(c)
    }

    // ---- picture in picture ----

    private val pipOk get() = packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    private val pipWanted get() = tube.playing && (tube.place == Place.WATCH || tube.place == Place.SHORTS || tube.mini)
    private fun key(action: String, code: Int, icon: Int, label: String) = RemoteAction(Icon.createWithResource(this, icon), label, label, PendingIntent.getBroadcast(this, code, Intent(action).setPackage(packageName), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    private fun params(): PictureInPictureParams {
        val r = Policy.pipRatio(tube.videoW, tube.videoH)
        val play = key(PLAY, 1, if (tube.playing) R.drawable.ic_l_pause else R.drawable.ic_l_play, if (tube.playing) "Pause" else "Play")
        val b = PictureInPictureParams.Builder().setAspectRatio(Rational(r[0], r[1])).setActions(if (tube.place == Place.SHORTS) listOf(key(PREV, 2, R.drawable.ic_l_arrow_up, "Previous Short"), play, key(NEXT, 3, R.drawable.ic_l_arrow_down, "Next Short")) else listOf(play))
        if (Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(pipWanted && Prefs.sp(this).getBoolean("pipAuto", true))
        return b.build()
    }
    fun pipChanged() { if (pipOk && ::tube.isInitialized) runCatching { setPictureInPictureParams(params()) } }
    fun enterPip() { if (pipOk && pipWanted) runCatching { enterPictureInPictureMode(params()) } }
    override fun onUserLeaveHint() { super.onUserLeaveHint(); if (Build.VERSION.SDK_INT < 31 && Prefs.sp(this).getBoolean("pipAuto", true)) enterPip() }
    override fun onPictureInPictureModeChanged(now: Boolean, c: Configuration) {
        super.onPictureInPictureModeChanged(now, c)
        model.pip = now
        screens.visibility = if (now) android.view.View.GONE else android.view.View.VISIBLE
        tube.enterPip(now)
        if (!now) barsChanged()
    }

    private companion object { const val PLAY = "app.turboviewer.PLAYPAUSE"; const val PREV = "app.turboviewer.PREV"; const val NEXT = "app.turboviewer.NEXT"; /** how long the phone is held on its side before the video follows (ms) */ const val TURN_HELD = 350L; /** and how long upright before full screen is left */ const val BACK_HELD = 600L }
}
