package app.turboviewer;

/** Rules with no Android classes, so the JVM tests can run them. */
final class Policy {
    private Policy() {
    }

    /** Hosts the YouTube WebView may load itself (the site, Google's sign-in and the static files they use); anything else opens in the browser. */
    static boolean allowedHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(java.util.Locale.ROOT);
        return isOrUnder(h, "youtube.com") || h.equals("youtu.be") || isOrUnder(h, "google.com") || isOrUnder(h, "gstatic.com")
                || isOrUnder(h, "googleusercontent.com") || isOrUnder(h, "ggpht.com") || isOrUnder(h, "youtube-nocookie.com");
    }

    /** "m.youtube.com" and "youtube.com" are under youtube.com; "evilyoutube.com" is not. */
    private static boolean isOrUnder(String host, String domain) {
        return host.equals(domain) || host.endsWith("." + domain);
    }

    /** The WebView's own user agent without the markers that make Google refuse sign-in ("; wv" and "Version/x.y"). */
    static String browserUserAgent(String ua) {
        return ua == null ? "" : ua.replace("; wv)", ")").replaceAll(" Version/\\d+\\.\\d+", "");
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
