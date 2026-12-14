package app.turboviewer;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Go-live alerts for Twitch channels (2026-12-15, owner: notifications on the phone in the background). Every 15 minutes, while the phone has a network,
 * Android runs this job; it asks Twitch's public GraphQL (read-only, the web client's public id, no sign-in) which of the channels in the person's history
 * are live and posts one notification for each stream that was not live at the last check. The list of channels comes from the stats page
 * (TVNative.twitchAlerts); nothing else is read or sent.
 */
public final class TwitchAlerts extends JobService {
    static final int JOB_ID = 4711;
    static final String CHANNEL = "twitch-live";
    static final String EXTRA = "tvTwitch";

    /** On: the job runs every 15 minutes (Android's shortest period) when the phone has a network; off: it is cancelled. */
    static void schedule(Context c, boolean on) {
        JobScheduler js = (JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (js == null) return;
        if (!on) { js.cancel(JOB_ID); return; }
        JobInfo info = new JobInfo.Builder(JOB_ID, new ComponentName(c, TwitchAlerts.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPeriodic(15 * 60 * 1000L)
            .setPersisted(false)
            .build();
        js.schedule(info);
    }

    /** Logins as Twitch spells them (lower case letters, digits, underscore): anything else is dropped. */
    static List<String> cleanLogins(String csv) {
        List<String> out = new ArrayList<>();
        if (csv == null) return out;
        for (String s : csv.split(",")) {
            String l = s.trim().toLowerCase(java.util.Locale.ROOT);
            if (l.matches("[a-z0-9_]{2,25}") && !out.contains(l) && out.size() < 100) out.add(l);
        }
        return out;
    }

    /** The GraphQL query for those logins (they passed cleanLogins, so no quoting is needed). */
    static String query(List<String> logins) {
        StringBuilder q = new StringBuilder("query { users(logins:[");
        for (int i = 0; i < logins.size(); i++) q.append(i == 0 ? "" : ",").append('"').append(logins.get(i)).append('"');
        q.append("]) { login displayName stream { id title game { name } } } }");
        return "{\"query\":" + JSONObject.quote(q.toString()) + "}";
    }

    /** One live stream from the answer. */
    static final class Live {
        final String login, name, streamId, title, game;
        Live(String login, String name, String streamId, String title, String game) { this.login = login; this.name = name; this.streamId = streamId; this.title = title; this.game = game; }
    }

    /** Every followed channel (live or not) from the FOLLOWS answer; only the login is used. */
    static List<Live> followsOf(String body) {
        List<Live> out = new ArrayList<>();
        try {
            JSONArray e = new JSONObject(body).getJSONObject("data").getJSONObject("currentUser").getJSONObject("follows").getJSONArray("edges");
            for (int i = 0; i < e.length(); i++) {
                JSONObject n = e.optJSONObject(i) == null ? null : e.optJSONObject(i).optJSONObject("node");
                String login = n == null ? "" : n.optString("login");
                if (login.matches("[a-z0-9_]{2,25}")) out.add(new Live(login, login, "", "", ""));
            }
        } catch (Exception x) {
            // signed out, or not a follows list
        }
        return out;
    }

    static List<Live> parse(String body) {
        List<Live> out = new ArrayList<>();
        try {
            JSONArray users = new JSONObject(body).getJSONObject("data").getJSONArray("users");
            for (int i = 0; i < users.length(); i++) {
                JSONObject u = users.optJSONObject(i);
                if (u == null) continue;
                JSONObject s = u.optJSONObject("stream");
                String login = u.optString("login");
                if (s == null || !login.matches("[a-z0-9_]{2,25}")) continue;
                String id = s.optString("id");
                if (!id.matches("[0-9]{1,30}")) continue;
                JSONObject g = s.optJSONObject("game");
                out.add(new Live(login, cut(u.optString("displayName", login), 40), id, cut(s.optString("title"), 140), g == null ? "" : cut(g.optString("name"), 60)));
            }
        } catch (Exception e) {
            // not the shape we asked for: nothing is live as far as we can tell
        }
        return out;
    }

    private static String cut(String s, int n) {
        s = s == null ? "" : s.replaceAll("[\\p{Cntrl}]", " ").trim();
        return s.length() > n ? s.substring(0, n - 1) + "…" : s;
    }

    /** Streams that were not live at the last check (by stream id, so a channel that goes live again later is announced again). */
    static List<Live> fresh(List<Live> now, Set<String> before) {
        List<Live> out = new ArrayList<>();
        for (Live l : now) if (!before.contains(l.login + ":" + l.streamId)) out.add(l);
        return out;
    }

    private Thread worker;

    @Override
    public boolean onStartJob(JobParameters params) {
        worker = new Thread(() -> {
            try {
                check(getApplicationContext());
            } finally {
                jobFinished(params, false);
            }
        }, "twitch-alerts");
        worker.start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        if (worker != null) worker.interrupt();
        return true;
    }

    static void check(Context c) {
        SharedPreferences sp = Prefs.sp(c);
        if (!sp.getBoolean("twAlerts", false)) return;
        List<String> logins = cleanLogins(sp.getString("twAlertLogins", ""));
        try { // signed in to Twitch in the app: the channels followed there count too
            String tok = twitchToken();
            if (tok != null) for (Live f : followsOf(gql(FOLLOWS, tok))) if (!logins.contains(f.login) && logins.size() < 100) logins.add(f.login);
        } catch (Exception e) {
            // the cookie store is not reachable from this process state: the history's channels alone
        }
        if (logins.isEmpty()) return;
        String body = post(query(logins));
        if (body.isEmpty()) return;
        List<Live> live = parse(body);
        Set<String> before = new HashSet<>(sp.getStringSet("twAlertLive", new HashSet<>()));
        boolean first = !sp.contains("twAlertLive"); // the first check only learns who is live already (no flood of alerts when the switch is turned on)
        Set<String> now = new HashSet<>();
        for (Live l : live) now.add(l.login + ":" + l.streamId);
        sp.edit().putStringSet("twAlertLive", now).apply();
        if (first) return;
        for (Live l : fresh(live, before)) notify(c, l);
    }

    private static String post(String body) {
        return gql(body, null);
    }

    /** One read-only call to Twitch's public GraphQL; with `oauth`, as the signed-in person (their twitch.tv sign-in, never shown to any page). */
    static String gql(String body, String oauth) {
        if (body.isEmpty()) return "";
        java.net.HttpURLConnection h = null;
        try {
            h = (java.net.HttpURLConnection) new java.net.URL("https://gql.twitch.tv/gql").openConnection();
            h.setConnectTimeout(10000); h.setReadTimeout(10000); h.setDoOutput(true); h.setRequestMethod("POST");
            h.setRequestProperty("Client-ID", "kimne78kx3ncx6brgo4mv6wki5h1ko");
            h.setRequestProperty("Content-Type", "text/plain;charset=UTF-8");
            if (oauth != null) h.setRequestProperty("Authorization", "OAuth " + oauth);
            h.getOutputStream().write(body.getBytes(java.nio.charset.StandardCharsets.UTF_8));
            if (h.getResponseCode() != 200) return "";
            java.io.InputStream in = h.getInputStream();
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192]; int n;
            while ((n = in.read(buf)) > 0 && out.size() < 1_000_000) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } catch (Exception e) {
            return "";
        } finally {
            if (h != null) h.disconnect();
        }
    }

    /** The twitch.tv sign-in token from the app's own Twitch view (cookie auth-token), or null. */
    static String twitchToken() {
        android.webkit.CookieManager cm = android.webkit.CookieManager.getInstance();
        for (String host : new String[]{"https://www.twitch.tv", "https://m.twitch.tv"}) {
            String all = cm.getCookie(host);
            if (all == null) continue;
            for (String part : all.split(";")) {
                String p = part.trim();
                if (p.startsWith("auth-token=")) {
                    String v = p.substring(11);
                    if (v.matches("[A-Za-z0-9]{20,64}")) return v;
                }
            }
        }
        return null;
    }

    static final String FOLLOWS = "{\"query\":\"query { currentUser { login follows(first: 100) { edges { node { login displayName profileImageURL(width: 70) stream { id title viewersCount previewImageURL(width: 320, height: 180) game { name } } } } } } }\"}";

    static void ensureChannel(Context c) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Twitch channels going live", NotificationManager.IMPORTANCE_DEFAULT);
        ch.setDescription("A channel you watch on Twitch started streaming");
        nm.createNotificationChannel(ch);
    }

    private static void notify(Context c, Live l) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
        ensureChannel(c);
        Intent open = new Intent(c, MainActivity.class).setAction(Intent.ACTION_VIEW).putExtra(EXTRA, "/" + l.login).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, l.login.hashCode(), open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String text = l.title.isEmpty() ? (l.game.isEmpty() ? "Live now" : l.game) : (l.game.isEmpty() ? l.title : l.title + " · " + l.game);
        int icon = c.getResources().getIdentifier("ic_stat_turboviewer", "drawable", c.getPackageName());
        if (icon == 0) icon = c.getApplicationInfo().icon;
        Notification n = new Notification.Builder(c, CHANNEL)
            .setSmallIcon(icon)
            .setContentTitle(l.name + " is live")
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setContentIntent(pi)
            .setAutoCancel(true)
            .build();
        nm.notify(("tw:" + l.login).hashCode(), n);
    }
}
