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
}
