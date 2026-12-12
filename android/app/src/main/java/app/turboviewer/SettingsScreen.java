package app.turboviewer;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.Switch;
import android.widget.TextView;
import org.json.JSONObject;

/**
 * The settings that used to be a web page, as real Android views (step 1 of docs/native-plan.md): ad blocking, picture in picture,
 * thumbnails and channel pictures, video quality, caption size. Colours come from the engine theme the stats page stored (look.theme);
 * the values live where the web page reads them (NativeStore meta and the app's preferences), so both stay in step. Appearance (the engine's
 * picker), updates, diagnostics, the stats and the data screens are still the web page, reached from the two buttons at the top.
 */
final class SettingsScreen extends ScrollView {
    /** What the screen needs from the activity. */
    interface Host {
        NativeStore store();

        boolean adsBlocked();

        void setAdsBlocked(boolean on);

        boolean pipAuto();

        void setPipAuto(boolean on);

        /** The look changed (quality, caption size): save it, push it to YouTube's page and to the stats page. */
        void editLook(java.util.function.Consumer<JSONObject> edit);

        /** A plain setting the web page also reads (thumbs, channelPics): save it and tell the page. */
        void setFlag(String key, boolean on);

        void openStats(String tab);
    }

    private final Host host;
    private final LinearLayout list;
    private int bg = 0xFF0B0B0E, surface = 0xFF15151A, fg = 0xFFE8E8F0, dim = 0xFF9A9AA8, accent = 0xFFFF4FB8, accentFg = 0xFFFFFFFF;

    SettingsScreen(Context c, Host host) {
        super(c);
        this.host = host;
        list = new LinearLayout(c);
        list.setOrientation(LinearLayout.VERTICAL);
        int p = dp(16);
        list.setPadding(p, p, p, p);
        addView(list, new LayoutParams(-1, -2));
        setFillViewport(true);
        rebuild();
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private static int hex(String h, int fallback) {
        return h != null && h.matches("#[0-9a-fA-F]{6}") ? 0xFF000000 | Integer.parseInt(h.substring(1), 16) : fallback;
    }

    private JSONObject look() {
        try {
            String m = host.store().getMeta("look");
            if (!m.isEmpty()) return new JSONObject(m);
        } catch (Exception ignored) {
            // none saved yet
        }
        return new JSONObject();
    }

    private boolean flag(String key, boolean fallback) {
        String v = host.store().getMeta(key);
        return v.isEmpty() ? fallback : "true".equals(v.trim());
    }

    /** Draws the screen again (also after the theme changed). */
    void rebuild() {
        JSONObject look = look();
        JSONObject t = look.optJSONObject("theme");
        if (t != null) {
            bg = hex(t.optString("bg"), bg);
            surface = hex(t.optString("surface"), surface);
            fg = hex(t.optString("fg"), fg);
            dim = hex(t.optString("muted"), dim);
            accent = hex(t.optString("accent"), accent);
            accentFg = hex(t.optString("accentFg"), accentFg);
        }
        setBackgroundColor(bg);
        list.removeAllViews();
        title("Settings");
        link("Stats, history and data", "Overview, top channels, imports, backups, sync", "data");
        link("Appearance, updates, diagnostics", "Themes, app updates, sending a report", "app");

        section("YouTube");
        toggle("Block ads and trackers", "Filter lists run inside the app; changing it reloads YouTube.", host.adsBlocked(), host::setAdsBlocked);
        toggle("TurboViewer's own Home (preview)", "Home shows YouTube's suggestions as the app's own list, in your theme. YouTube still loads behind it; tap a video to watch it there.", flag("ownHome", false), on -> host.setFlag("ownHome", on));
        toggle("TurboViewer's Shorts controls", "Title, likes, comments and the position bar on a Short are drawn by TurboViewer in your theme. Switch it off for YouTube's own.", flag("ownShorts", true), on -> host.setFlag("ownShorts", on));
        toggle("Dock in your theme", "The bar at the bottom is drawn by your app style, like the rest of TurboViewer. Switch it off for plain buttons.", flag("webDock", true), on -> host.setFlag("webDock", on));
        toggle("Picture in picture", "Keep a video playing in a small window when you leave the app.", host.pipAuto(), host::setPipAuto);
        String[][] q = {{"auto", "Auto"}, {"hd2160", "4K"}, {"hd1440", "1440p"}, {"hd1080", "1080p"}, {"hd720", "720p"}, {"large", "480p"}, {"medium", "360p"}, {"small", "240p"}, {"tiny", "144p"}};
        choice("Video quality", "Asks YouTube's player for this quality when a video starts; the next lower one if it is not offered.", q, look.optString("quality", "auto"),
                v -> host.editLook(o -> {
                    try {
                        o.put("quality", v);
                    } catch (Exception ignored) {
                        // keeps the old value
                    }
                }));
        JSONObject caps = look.optJSONObject("captions");
        slider("Caption size", caps == null ? 100 : caps.optInt("size", 100), 50, 300, 10, v -> host.editLook(o -> {
            try {
                JSONObject c = o.optJSONObject("captions");
                if (c == null) c = new JSONObject();
                c.put("size", v);
                o.put("captions", c);
            } catch (Exception ignored) {
                // keeps the old value
            }
        }));

        section("Pictures");
        toggle("Show video thumbnails", "Loads each picture from YouTube's image server, which tells Google which videos you look at.", flag("thumbs", true), on -> host.setFlag("thumbs", on));
        toggle("Show channel pictures", "The same for channels. Only channels you watched with TurboViewer have one.", flag("channelPics", false), on -> host.setFlag("channelPics", on));
    }

    // ------------------------------------------------------------ pieces

    private TextView text(String s, int size, int colour, boolean bold) {
        TextView t = new TextView(getContext());
        t.setText(s);
        t.setTextSize(size);
        t.setTextColor(colour);
        if (bold) t.setTypeface(t.getTypeface(), android.graphics.Typeface.BOLD);
        return t;
    }

    private void title(String s) {
        TextView t = text(s, 26, fg, true);
        t.setPadding(0, dp(8), 0, dp(12));
        list.addView(t);
    }

    private void section(String s) {
        TextView t = text(s.toUpperCase(java.util.Locale.ROOT), 12, dim, true);
        t.setLetterSpacing(0.08f);
        t.setPadding(dp(4), dp(20), 0, dp(6));
        list.addView(t);
    }

    private LinearLayout card() {
        LinearLayout c = new LinearLayout(getContext());
        c.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable d = new GradientDrawable();
        d.setColor(surface);
        d.setCornerRadius(dp(14));
        c.setBackground(d);
        c.setPadding(dp(16), dp(12), dp(16), dp(12));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.bottomMargin = dp(10);
        list.addView(c, lp);
        return c;
    }

    private void link(String label, String note, String tab) {
        LinearLayout c = card();
        c.addView(text(label, 16, fg, true));
        c.addView(text(note, 13, dim, false));
        c.setOnClickListener(v -> host.openStats(tab));
    }

    private void toggle(String label, String note, boolean on, java.util.function.Consumer<Boolean> change) {
        LinearLayout c = card();
        LinearLayout row = new LinearLayout(getContext());
        row.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout words = new LinearLayout(getContext());
        words.setOrientation(LinearLayout.VERTICAL);
        words.addView(text(label, 16, fg, true));
        words.addView(text(note, 13, dim, false));
        row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        Switch sw = new Switch(getContext());
        sw.setChecked(on);
        sw.setThumbTintList(ColorStateList.valueOf(on ? accent : dim));
        sw.setTrackTintList(ColorStateList.valueOf(on ? withAlpha(accent, 0x66) : withAlpha(dim, 0x44)));
        sw.setOnCheckedChangeListener((b, v) -> {
            sw.setThumbTintList(ColorStateList.valueOf(v ? accent : dim));
            sw.setTrackTintList(ColorStateList.valueOf(v ? withAlpha(accent, 0x66) : withAlpha(dim, 0x44)));
            change.accept(v);
        });
        row.addView(sw);
        c.addView(row);
    }

    private static int withAlpha(int c, int a) {
        return (a << 24) | (c & 0xFFFFFF);
    }

    private void choice(String label, String note, String[][] options, String current, java.util.function.Consumer<String> pick) {
        LinearLayout c = card();
        c.addView(text(label, 16, fg, true));
        c.addView(text(note, 13, dim, false));
        HorizontalScrollView hs = new HorizontalScrollView(getContext());
        hs.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(getContext());
        hs.addView(row);
        final Button[] buttons = new Button[options.length];
        for (int i = 0; i < options.length; i++) {
            final String value = options[i][0];
            Button b = new Button(getContext());
            b.setAllCaps(false);
            b.setText(options[i][1]);
            b.setTextSize(13);
            b.setMinWidth(0);
            b.setMinimumWidth(0);
            b.setPadding(dp(14), 0, dp(14), 0);
            buttons[i] = b;
            paintChoice(b, value.equals(current));
            b.setOnClickListener(v -> {
                for (int j = 0; j < buttons.length; j++) paintChoice(buttons[j], options[j][0].equals(value));
                pick.accept(value);
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-2, dp(38));
            lp.rightMargin = dp(8);
            row.addView(b, lp);
        }
        LinearLayout.LayoutParams hlp = new LinearLayout.LayoutParams(-1, -2);
        hlp.topMargin = dp(10);
        c.addView(hs, hlp);
    }

    private void paintChoice(Button b, boolean on) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(on ? accent : withAlpha(fg, 0x14));
        d.setCornerRadius(dp(19));
        b.setBackground(d);
        b.setTextColor(on ? accentFg : fg);
    }

    private void slider(String label, int value, int min, int max, int step, java.util.function.Consumer<Integer> change) {
        LinearLayout c = card();
        LinearLayout head = new LinearLayout(getContext());
        TextView name = text(label, 16, fg, true);
        final TextView shown = text(value + "%", 15, dim, false);
        head.addView(name, new LinearLayout.LayoutParams(0, -2, 1));
        head.addView(shown);
        c.addView(head);
        SeekBar bar = new SeekBar(getContext());
        bar.setMax((max - min) / step);
        bar.setProgress((value - min) / step);
        bar.setProgressTintList(ColorStateList.valueOf(accent));
        bar.setThumbTintList(ColorStateList.valueOf(accent));
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar s, int p, boolean user) {
                shown.setText((min + p * step) + "%");
            }

            @Override
            public void onStartTrackingTouch(SeekBar s) {
                // nothing until the finger lifts
            }

            @Override
            public void onStopTrackingTouch(SeekBar s) {
                change.accept(min + s.getProgress() * step); // saved once, when the finger lifts (not on every step of the drag)
            }
        });
        c.addView(bar);
    }

    @Override
    public void setVisibility(int v) {
        super.setVisibility(v);
        if (v == View.VISIBLE) rebuild();
    }
}
