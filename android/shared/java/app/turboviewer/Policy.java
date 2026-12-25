package app.turboviewer;

/** Rules with no Android classes, so the JVM tests can run them. */
public final class Policy {
    private Policy() {
    }

    /** Hosts the YouTube WebView may load itself (the site, Google's sign-in and the static files they use); anything else opens in the browser. */
    static boolean allowedHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(java.util.Locale.ROOT);
        return isOrUnder(h, "youtube.com") || h.equals("youtu.be") || isOrUnder(h, "google.com") || isOrUnder(h, "gstatic.com")
                || isOrUnder(h, "googleusercontent.com") || isOrUnder(h, "ggpht.com") || isOrUnder(h, "youtube-nocookie.com");
    }

    private static final java.util.regex.Pattern ID = java.util.regex.Pattern.compile("^[\\w-]{6,20}$");

    /**
     * What a page in YouTube's view is: "watch", "shorts", "home", "signin" (Google's sign-in, consent and account pages, the only ones the person has to see
     * themselves), "list" (any other page of YouTube's: never shown, TurboViewer has its own), or "" when nothing is loaded.
     */
    static String pageKind(String url) {
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return "";
        String rest = url.substring(url.indexOf("://") + 3);
        int cut = rest.length();
        for (char c : new char[]{'/', '?', '#'}) { int i = rest.indexOf(c); if (i >= 0 && i < cut) cut = i; }
        String host = rest.substring(0, cut).toLowerCase(java.util.Locale.ROOT), path = rest.substring(cut).split("[?#]", 2)[0];
        if (host.equals("youtu.be")) return "watch";
        if (!host.equals("m.youtube.com") && !host.equals("www.youtube.com") && !host.equals("youtube.com")) return "signin";
        if (path.isEmpty() || path.equals("/")) return "home";
        if (path.equals("/watch") || path.startsWith("/live/")) return "watch";
        if (path.equals("/shorts") || path.startsWith("/shorts/")) return "shorts";
        if (path.matches("/(channel_switcher|signin|logout|select_site|account|account_.*|verify.*)")) return "signin";
        return "list";
    }

    /** The phone held on its side, or upright, from the sensor's degrees (0 = upright), with room between them so it never flickers. */
    static boolean sideways(int deg) { return (deg >= 60 && deg <= 120) || (deg >= 240 && deg <= 300); }

    static boolean upright(int deg) { return deg <= 25 || deg >= 335; }

    /** The corner player in a window of w x h: {page width, page height, player width, player height, gap}; the page is always taller than wide. */
    static int[] miniBox(int w, int h, int gap) {
        int pw = Math.min(w, h), ph = Math.max(w, h), mw = Math.round(pw * (w > h ? 0.75f : 0.58f));
        return new int[]{pw, ph, mw, Math.round(mw * 9f / 16f), gap};
    }

    /** A youtube.com or youtu.be link as the path the app opens (a live or short link becomes the video's), or null when it is not one. */
    static String appPath(String url) {
        if (url == null) return null;
        java.net.URI u;
        try {
            u = new java.net.URI(url);
        } catch (java.net.URISyntaxException e) {
            return null;
        }
        String host = u.getHost() == null ? "" : u.getHost().toLowerCase(java.util.Locale.ROOT), path = u.getRawPath() == null || u.getRawPath().isEmpty() ? "/" : u.getRawPath(), q = u.getRawQuery();
        if (host.equals("youtu.be")) return ID.matcher(path.substring(1)).matches() ? "/watch?v=" + path.substring(1) : null;
        if (!host.equals("m.youtube.com") && !host.equals("www.youtube.com") && !host.equals("youtube.com")) return null;
        if (path.startsWith("/live/")) { String id = path.substring(6); return ID.matcher(id).matches() ? "/watch?v=" + id : null; }
        if (path.equals("/watch")) { // the video and its start, nothing else of the link
            String v = null, t = "";
            for (String kv : (q == null ? "" : q).split("&")) {
                if (kv.startsWith("v=") && ID.matcher(kv.substring(2)).matches()) v = kv;
                else if (kv.matches("t=\\d{1,6}s?")) t = "&" + kv; // the moment a link points at
            }
            return v == null ? null : "/watch?" + v + t;
        }
        return path.startsWith("/shorts/") || q == null ? path : path + "?" + q;
    }

    /** "m.youtube.com" and "youtube.com" are under youtube.com; "evilyoutube.com" is not. */
    private static boolean isOrUnder(String host, String domain) {
        return host.equals(domain) || host.endsWith("." + domain);
    }

    /** The WebView's own user agent without the markers that make Google refuse sign-in ("; wv" and "Version/x.y"). */
    public static String browserUserAgent(String ua) {
        return ua == null ? "" : ua.replace("; wv)", ")").replaceAll(" Version/\\d+\\.\\d+", "");
    }

    /** The same browser saying it is a computer, for YouTube's desktop page. */
    static String desktopUserAgent(String ua) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("Chrome/[\\d.]+").matcher(ua == null ? "" : ua);
        return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) " + (m.find() ? m.group() : "Chrome/140.0.0.0") + " Safari/537.36";
    }

    /** An "intent://host/path#Intent;scheme=https;...;end" link as a plain web address (Google's sign-in and YouTube use them to open an app); null if it is not one. */
    static String fromIntentUrl(String url) {
        if (url == null || !url.startsWith("intent://")) return null;
        int hash = url.indexOf("#Intent;");
        String rest = url.substring("intent://".length(), hash < 0 ? url.length() : hash);
        String scheme = "https";
        if (hash >= 0) {
            for (String part : url.substring(hash + 8).split(";")) {
                if (part.startsWith("scheme=")) scheme = part.substring(7);
                else if (part.startsWith("S.browser_fallback_url=")) {
                    try {
                        String f = java.net.URLDecoder.decode(part.substring(23), "UTF-8");
                        if (f.startsWith("http://") || f.startsWith("https://")) return f;
                    } catch (Exception ignored) {
                    }
                }
            }
        }
        if (!scheme.equals("http") && !scheme.equals("https")) return null;
        return scheme + "://" + rest;
    }

    /** A loggable shape of a link: host plus the path with ids and numbers masked, never the query or any title. */
    /**
     * What a YouTube page loads that nobody sees when one of TurboViewer's own screens covers it (2026-12-14): pictures and fonts (our screens draw
     * their own, from their own view) and YouTube's usage logging. Never the video, its player, its data or the watch-time reports (those keep the
     * person's YouTube history).
     */
    static boolean unusedOnCoveredPage(String url, String accept) {
        if (url == null) return false;
        String u = url.toLowerCase(java.util.Locale.ROOT);
        int q = u.indexOf('?'); String base = q < 0 ? u : u.substring(0, q);
        if (base.startsWith("https://i.ytimg.com/") || base.startsWith("https://yt3.ggpht.com/") || base.startsWith("https://yt3.googleusercontent.com/")) return true;
        if (base.startsWith("https://fonts.gstatic.com/") || base.startsWith("https://fonts.googleapis.com/")) return true;
        if (base.endsWith("/youtubei/v1/log_event") || base.endsWith("/csi_204") || base.endsWith("/generate_204")) return true;
        return false;
    }

    /** YouTube's pictures (thumbnails, channel pictures): our own screens inside YouTube's document need them. */
    static boolean isPicture(String url) {
        if (url == null) return false;
        String u = url.toLowerCase(java.util.Locale.ROOT);
        return u.startsWith("https://i.ytimg.com/") || u.startsWith("https://yt3.ggpht.com/") || u.startsWith("https://yt3.googleusercontent.com/");
    }

    static String shape(String url) {
        if (url == null) return "";
        int q = url.indexOf('?');
        String base = q < 0 ? url : url.substring(0, q);
        int h = base.indexOf('#');
        if (h >= 0) base = base.substring(0, h);
        int scheme = base.indexOf("://");
        String sch = scheme < 0 ? base.substring(0, Math.max(0, base.indexOf(':'))) : base.substring(0, scheme);
        if (scheme < 0) return sch + ":";
        String rest = base.substring(scheme + 3);
        int slash = rest.indexOf('/');
        String host = slash < 0 ? rest : rest.substring(0, slash);
        String path = slash < 0 ? "" : rest.substring(slash).replaceAll("[A-Za-z0-9_-]{8,}", "*").replaceAll("\\d+", "#");
        return sch + "://" + host + path;
    }

    /** Android refuses a picture-in-picture window outside 1:2.39 .. 2.39:1; a video of unknown size is 16:9. Returns {width, height}. */
    /** A Short on YouTube (m.youtube.com/shorts/...): picture in picture then gets previous/next Short buttons. */
    static boolean isShortsUrl(String url) {
        if (url == null) return false;
        try {
            java.net.URI u = new java.net.URI(url);
            String host = u.getHost(), path = u.getPath();
            return host != null && (host.equals("youtube.com") || host.endsWith(".youtube.com")) && path != null && path.startsWith("/shorts");
        } catch (java.net.URISyntaxException | RuntimeException e) {
            return false;
        }
    }

    static int[] pipRatio(int w, int h) {
        if (w <= 0 || h <= 0) return new int[]{16, 9};
        double r = (double) w / h;
        if (r > 2.39) return new int[]{239, 100};
        if (r < 1 / 2.39) return new int[]{100, 239};
        return new int[]{w, h};
    }

    /** A dotted IPv4 address on a private network (10/8, 172.16/12, 192.168/16): the only kind sync ever talks to. */
    static boolean privateIpv4(String h) {
        if (h == null || !h.matches("\\d{1,3}(\\.\\d{1,3}){3}")) return false;
        String[] p = h.split("\\.");
        int[] n = new int[4];
        for (int i = 0; i < 4; i++) {
            n[i] = Integer.parseInt(p[i]);
            if (n[i] > 255) return false;
        }
        return n[0] == 10 || (n[0] == 172 && n[1] >= 16 && n[1] <= 31) || (n[0] == 192 && n[1] == 168);
    }

    /**
     * The pairing link a computer shows as a QR code: turboviewer://sync?h=192.168.1.5&p=51234&c=ABCD-EFGH-JKMN.
     * Returns {host, port, code} or null when it is anything else (wrong scheme, a public address, a bad port or code).
     */
    static String[] parsePairing(String link) {
        if (link == null || !link.startsWith("turboviewer://sync?")) return null;
        String host = null, port = null, code = null;
        for (String kv : link.substring("turboviewer://sync?".length()).split("&")) {
            int i = kv.indexOf('=');
            if (i < 0) continue;
            String k = kv.substring(0, i), v = kv.substring(i + 1);
            if (k.equals("h")) host = v;
            else if (k.equals("p")) port = v;
            else if (k.equals("c")) code = v;
        }
        if (!privateIpv4(host) || port == null || !port.matches("\\d{2,5}") || Integer.parseInt(port) > 65535 || Integer.parseInt(port) < 1024) return null;
        if (code == null || !code.matches("[A-HJKMN-Z2-9]{4}-[A-HJKMN-Z2-9]{4}-[A-HJKMN-Z2-9]{4}")) return null;
        return new String[]{host, port, code};
    }
}
