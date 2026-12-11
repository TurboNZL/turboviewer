package app.turboviewer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class PolicyTest {
    @Test
    public void youtubeAndGoogleSignInStayInsideTheApp() {
        for (String h : new String[]{"m.youtube.com", "www.youtube.com", "youtube.com", "youtu.be", "accounts.google.com", "consent.youtube.com", "i.ytimg.com".replace("ytimg", "ggpht"), "fonts.gstatic.com", "lh3.googleusercontent.com"}) {
            assertTrue(h, Policy.allowedHost(h));
        }
    }

    @Test
    public void lookAlikesAndOtherSitesOpenInTheBrowser() {
        for (String h : new String[]{"evilyoutube.com", "youtube.com.evil.example", "notgoogle.com", "example.com", "", null}) assertFalse(String.valueOf(h), Policy.allowedHost(h));
    }

    @Test
    public void userAgentLosesTheWebViewMarkers() {
        String ua = "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36";
        String out = Policy.browserUserAgent(ua);
        assertFalse(out.contains("wv"));
        assertFalse(out.contains("Version/"));
        assertEquals("Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36", out);
        assertEquals("", Policy.browserUserAgent(null));
    }

    @Test
    public void intentLinksBecomeWebAddresses() {
        assertEquals("https://m.youtube.com/watch", Policy.fromIntentUrl("intent://m.youtube.com/watch#Intent;scheme=https;package=com.google.android.youtube;end"));
        assertEquals("https://example.com/x", Policy.fromIntentUrl("intent://a/b#Intent;scheme=vnd.youtube;S.browser_fallback_url=https%3A%2F%2Fexample.com%2Fx;end"));
        assertEquals(null, Policy.fromIntentUrl("intent://a/b#Intent;scheme=vnd.youtube;end"));
        assertEquals(null, Policy.fromIntentUrl("https://example.com"));
    }

    @Test
    public void loggedShapesHideIdsAndQueries() {
        assertEquals("https://m.youtube.com/watch", Policy.shape("https://m.youtube.com/watch?v=abcdefghijk&t=3"));
        assertEquals("https://m.youtube.com/shorts/*", Policy.shape("https://m.youtube.com/shorts/abcdefghijk"));
        assertEquals("vnd.youtube:", Policy.shape("vnd.youtube:abcdefghijk"));
    }
}
