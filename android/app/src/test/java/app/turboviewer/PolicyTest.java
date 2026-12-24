package app.turboviewer;

import static org.junit.Assert.assertArrayEquals;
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
    public void onlyVideosShortsAndSignInMayShowYoutubesView() {
        assertEquals("watch", Policy.pageKind("https://m.youtube.com/watch?v=aqz-KE-bpKQ"));
        assertEquals("shorts", Policy.pageKind("https://m.youtube.com/shorts/abcdefghijk"));
        assertEquals("home", Policy.pageKind("https://m.youtube.com/?app=m"));
        assertEquals("home", Policy.pageKind("https://m.youtube.com?x=/watch"));
        for (String p : new String[]{"/results?search_query=a", "/channel/UCabc", "/@name", "/playlist?list=WL", "/feed/subscriptions", "/watchlater"}) assertEquals(p, "list", Policy.pageKind("https://m.youtube.com" + p));
        for (String u : new String[]{"https://accounts.google.com/ServiceLogin?x=1", "https://consent.youtube.com/m?continue=https://m.youtube.com/", "https://m.youtube.com/channel_switcher?next=%2F"}) assertEquals(u, "signin", Policy.pageKind(u));
        assertEquals("", Policy.pageKind("about:blank"));
        assertEquals("", Policy.pageKind(null));
    }

    @Test
    public void linksBecomeThePathTheAppOpens() {
        assertEquals("/watch?v=aqz-KE-bpKQ", Policy.appPath("https://youtu.be/aqz-KE-bpKQ?si=abc"));
        assertEquals("/watch?v=aqz-KE-bpKQ&t=5", Policy.appPath("https://www.youtube.com/watch?app=desktop&v=aqz-KE-bpKQ&t=5"));
        assertEquals("/watch?v=aqz-KE-bpKQ", Policy.appPath("https://www.youtube.com/live/aqz-KE-bpKQ?si=x"));
        assertEquals("/shorts/abcdefghijk", Policy.appPath("https://youtube.com/shorts/abcdefghijk?si=x"));
        assertEquals("/playlist?list=PL12", Policy.appPath("https://m.youtube.com/playlist?list=PL12"));
        assertEquals(null, Policy.appPath("https://evilyoutube.com/watch?v=aqz-KE-bpKQ"));
        assertEquals(null, Policy.appPath(null));
    }

    @Test
    public void theCornerPlayerFitsBothWaysUp() {
        for (int[] win : new int[][]{{1080, 2100}, {2280, 800}, {2280, 1000}}) {
            int[] b = Policy.miniBox(win[0], win[1], 30);
            assertTrue(b[1] >= b[0]);
            assertTrue(b[2] + 30 <= win[0] && b[3] + 30 <= win[1]);
            assertTrue("the page's 16:9 strip fits its height", b[0] * 9 / 16 <= b[1]);
        }
        assertTrue(Policy.sideways(90) && Policy.sideways(270) && !Policy.sideways(45) && !Policy.upright(45));
        assertTrue(Policy.upright(0) && Policy.upright(350) && !Policy.upright(180));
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
        assertEquals("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36", Policy.desktopUserAgent(ua));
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

    @Test
    public void pipRatioStaysInsideWhatAndroidAllows() {
        assertArrayEquals(new int[]{16, 9}, Policy.pipRatio(0, 0));
        assertArrayEquals(new int[]{1280, 720}, Policy.pipRatio(1280, 720));
        assertArrayEquals(new int[]{239, 100}, Policy.pipRatio(3000, 1000));
        assertArrayEquals(new int[]{100, 239}, Policy.pipRatio(300, 1000));
    }

    @Test
    public void pairingLinksNeedAPrivateAddressAPortAndACode() {
        String[] ok = Policy.parsePairing("turboviewer://sync?h=192.168.1.5&p=51234&c=ABCD-EFGH-JKMN");
        assertArrayEquals(new String[]{"192.168.1.5", "51234", "ABCD-EFGH-JKMN"}, ok);
        assertArrayEquals(new String[]{"10.0.0.7", "8765", "ZZZZ-2222-NNNN"}, Policy.parsePairing("turboviewer://sync?c=ZZZZ-2222-NNNN&p=8765&h=10.0.0.7"));
        for (String bad : new String[]{null, "", "https://sync?h=192.168.1.5&p=51234&c=ABCD-EFGH-JKMN", "turboviewer://sync?h=8.8.8.8&p=51234&c=ABCD-EFGH-JKMN",
                "turboviewer://sync?h=192.168.1.5&p=80&c=ABCD-EFGH-JKMN", "turboviewer://sync?h=192.168.1.5&p=99999&c=ABCD-EFGH-JKMN", "turboviewer://sync?h=192.168.1.5&p=51234&c=abcd-efgh-jkmn",
                "turboviewer://sync?h=192.168.1.5&p=51234&c=ABCD-EFGH-JKM0", "turboviewer://sync?h=172.32.0.1&p=51234&c=ABCD-EFGH-JKMN", "turboviewer://sync?h=192.168.1.256&p=51234&c=ABCD-EFGH-JKMN"}) {
            assertTrue(String.valueOf(bad), Policy.parsePairing(bad) == null);
        }
    }

    @Test
    public void shortsUrls() {
        assertTrue(Policy.isShortsUrl("https://m.youtube.com/shorts/abcdefghijk"));
        assertTrue(Policy.isShortsUrl("https://www.youtube.com/shorts"));
        assertFalse(Policy.isShortsUrl("https://m.youtube.com/watch?v=abcdefghijk"));
        assertFalse(Policy.isShortsUrl("https://evil.example/shorts/x"));
        assertFalse(Policy.isShortsUrl("https://m.youtube.com.evil.example/shorts/x"));
        assertFalse(Policy.isShortsUrl(null));
        assertFalse(Policy.isShortsUrl("not a url %%"));
    }

    @Test
    public void unusedOnCoveredPage() {
        assertTrue(Policy.unusedOnCoveredPage("https://i.ytimg.com/vi/abc/hqdefault.jpg?sqp=x", null));
        assertTrue(Policy.unusedOnCoveredPage("https://yt3.ggpht.com/abc=s88", null));
        assertTrue(Policy.unusedOnCoveredPage("https://m.youtube.com/youtubei/v1/log_event?alt=json", null));
        assertFalse(Policy.unusedOnCoveredPage("https://m.youtube.com/youtubei/v1/player?key=x", null));
        assertFalse(Policy.unusedOnCoveredPage("https://m.youtube.com/api/stats/watchtime?x=1", null));
        assertFalse(Policy.unusedOnCoveredPage("https://rr1---sn-x.googlevideo.com/videoplayback?x", null));
    }
}
