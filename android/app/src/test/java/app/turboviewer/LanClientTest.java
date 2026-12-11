package app.turboviewer;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import org.junit.Test;

public class LanClientTest {
    @Test
    public void getsAndPostsAgainstALocalServerAndRefusesPublicAddresses() throws Exception {
        try (ServerSocket server = new ServerSocket(0, 1, java.net.InetAddress.getByName("127.0.0.1"))) {
            final StringBuilder seen = new StringBuilder();
            Thread t = new Thread(() -> {
                for (int i = 0; i < 2; i++) {
                    try (Socket c = server.accept()) {
                        InputStream in = c.getInputStream();
                        byte[] b = new byte[4096];
                        int n = in.read(b);
                        seen.append(new String(b, 0, n, StandardCharsets.US_ASCII)).append('|');
                        OutputStream out = c.getOutputStream();
                        out.write("HTTP/1.1 200 OK\r\nContent-Length: 5\r\n\r\nhello".getBytes(StandardCharsets.US_ASCII));
                    } catch (Exception ignored) {
                        // test ends
                    }
                }
            });
            t.start();
            int port = server.getLocalPort();
            assertEquals("hello", LanClient.request("127.0.0.1", port, "GET", "/turboviewer-sync", null, true));
            assertEquals("hello", LanClient.request("127.0.0.1", port, "POST", "/turboviewer-sync", "sealed", true));
            t.join(3000);
            String all = seen.toString();
            assertEquals(true, all.startsWith("GET /turboviewer-sync HTTP/1.1") && all.contains("POST /turboviewer-sync HTTP/1.1") && all.contains("sealed"));
        }
        assertNull(LanClient.request("127.0.0.1", 9, "GET", "/x", null, false)); // loopback is not a private network address
        assertNull(LanClient.request("8.8.8.8", 8765, "GET", "/x", null, true));
    }
}
