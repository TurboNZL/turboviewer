package app.turboviewer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;

import org.junit.Test;

public class TwitchAlertsTest {
    @Test
    public void keepsOnlyRealLogins() {
        assertEquals(Arrays.asList("alice", "bob_2"), TwitchAlerts.cleanLogins("Alice, bob_2,alice,\"x\"]) { evil },a,"));
        assertTrue(TwitchAlerts.cleanLogins(null).isEmpty());
    }

    @Test
    public void asksForThoseLoginsOnly() {
        String q = TwitchAlerts.query(Arrays.asList("alice", "bob"));
        assertTrue(q.startsWith("{\"query\":\"query { users(logins:[\\\"alice\\\",\\\"bob\\\"])"));
        assertTrue(!q.contains("mutation"));
    }

    @Test
    public void readsLiveStreamsAndAnnouncesEachOnce() {
        String body = "{\"data\":{\"users\":[{\"login\":\"alice\",\"displayName\":\"Alice\",\"stream\":{\"id\":\"123\",\"title\":\"hi\",\"game\":{\"name\":\"Chess\"}}},"
            + "{\"login\":\"bob\",\"stream\":null},{\"login\":\"carol\",\"stream\":{\"id\":\"x1\"}}]}}";
        List<TwitchAlerts.Live> live = TwitchAlerts.parse(body);
        assertEquals(1, live.size());
        assertEquals("Alice", live.get(0).name);
        assertEquals("Chess", live.get(0).game);
        assertEquals(1, TwitchAlerts.fresh(live, new HashSet<>()).size());
        assertEquals(0, TwitchAlerts.fresh(live, new HashSet<>(Arrays.asList("alice:123"))).size());
        assertEquals(1, TwitchAlerts.fresh(live, new HashSet<>(Arrays.asList("alice:100"))).size());
        assertTrue(TwitchAlerts.parse("not json").isEmpty());
    }

    @Test
    public void readsFollowedLogins() {
        String body = "{\"data\":{\"currentUser\":{\"follows\":{\"edges\":[{\"node\":{\"login\":\"alice\"}},{\"node\":{\"login\":\"Bad One\"}}]}}}}";
        assertEquals(1, TwitchAlerts.followsOf(body).size());
        assertEquals("alice", TwitchAlerts.followsOf(body).get(0).login);
        assertTrue(TwitchAlerts.followsOf("{\"data\":{\"currentUser\":null}}").isEmpty());
        assertTrue(TwitchAlerts.FOLLOWS.startsWith("{\"query\":\"query {") && !TwitchAlerts.FOLLOWS.contains("mutation"));
    }
}
