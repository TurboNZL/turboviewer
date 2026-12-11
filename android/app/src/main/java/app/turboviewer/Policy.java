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
    static int[] pipRatio(int w, int h) {
        if (w <= 0 || h <= 0) return new int[]{16, 9};
        double r = (double) w / h;
        if (r > 2.39) return new int[]{239, 100};
        if (r < 1 / 2.39) return new int[]{100, 239};
        return new int[]{w, h};
    }
}
