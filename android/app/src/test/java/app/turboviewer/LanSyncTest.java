package app.turboviewer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** The phone's server, for pairing and for linked devices, asked over a real socket. */
public class LanSyncTest {
    private static final String ME = "abcdefghijklmnop", PC = "ponmlkjihgfedcba", P = "/turboviewer-sync";

    private static String get(String path) { return LanClient.request("127.0.0.1", LanSync.PORT, "GET", path, null, true); }

    private static String post(String path, String body) { return LanClient.request("127.0.0.1", LanSync.PORT, "POST", path, body, true); }

    @Test
    public void linkedDevicesReachItAndPairingStaysClosedUntilOpened() throws Exception {
        LanSync s = new LanSync();
        s.name = "Pixel";
        s.linker = body -> body.contains("good") ? "{\"sealed\":1}" : "";
        try {
            s.keepOpen(ME);
            assertTrue(get(P + "/link/hello?id=" + PC).contains("\"want\":false"));
            assertTrue(get(P + "/hello").contains("\"open\":false"));
            assertNull("the history is not handed out while nothing is pairing", get(P));
            assertNull(post(P + "/ask", "{\"device\":\"X\"}"));
            s.want(PC);
            assertTrue(get(P + "/link/hello?id=" + PC).contains("\"want\":true"));
            assertNull("a part the page refuses", post(P + "/link", "{\"from\":\"" + PC + "\",\"sealed\":\"bad\"}"));
            assertTrue(get(P + "/link/hello?id=" + PC).contains("\"want\":true"));
            assertEquals("{\"sealed\":1}", post(P + "/link", "{\"from\":\"" + PC + "\",\"sealed\":\"good\"}"));
            assertTrue(get(P + "/link/hello?id=" + PC).contains("\"want\":false"));

            s.start("sealed history");
            s.setCode("CODE");
            assertEquals("sealed history", get(P));
            assertTrue(post(P + "/ask", "{\"device\":\"Helium\"}").contains("waiting"));
            assertEquals("Helium", s.asking());
            s.answer(true);
            assertTrue(get(P + "/ask").contains("CODE"));
            s.stop();
            assertNull(get(P));
            assertTrue("still there for linked devices", get(P + "/link/hello?id=" + PC).contains(ME));
        } finally {
            s.keepOpen("");
            s.close();
        }
        assertNull(get(P + "/hello"));
    }
}
