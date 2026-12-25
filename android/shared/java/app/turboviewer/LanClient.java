package app.turboviewer;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

/**
 * LAN sync, the phone as the client (when a computer showed a QR code): one plain HTTP request over a raw socket to a private address.
 * A raw socket on purpose: the app's network policy forbids cleartext for everything else, and this talks only to the local network,
 * only sealed (encrypted) bodies, only to an address Policy.privateIpv4 accepts.
 */
final class LanClient {
    private static final int MAX = 64 * 1024 * 1024;

    private LanClient() {
    }

    /** The devices of this network whose pairing screen is open, as [{"address":"ip:port","name":…}]: a broadcast, then a plain question to every address of
     *  this phone's own network (some routers drop broadcasts). 8765 is a phone, 8767 a computer with its pairing card open. */
    static String find() {
        final java.util.Map<String, String> found = new java.util.concurrent.ConcurrentHashMap<>();
        final String me = LanSync.localAddress();
        if (me == null) return "[]";
        final String base = me.substring(0, me.lastIndexOf('.') + 1);
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(64);
        for (int i = 1; i < 255; i++) {
            final String host = base + i;
            if (host.equals(me)) continue;
            for (final int port : new int[]{LanSync.PORT, LanSync.COMPUTER_PORT}) pool.execute(() -> {
                try {
                    org.json.JSONObject j = new org.json.JSONObject(ask(host, port, 600));
                    if (j.optInt("tv") == 1 && j.optBoolean("open", true)) found.put(host + ":" + port, j.optString("name", "A device").replaceAll("[<>\\p{Cntrl}]", ""));
                } catch (Exception ignored) {
                    // nobody there
                }
            });
        }
        pool.shutdown();
        try {
            pool.awaitTermination(12, java.util.concurrent.TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        pool.shutdownNow();
        org.json.JSONArray out = new org.json.JSONArray();
        try {
            for (java.util.Map.Entry<String, String> e : found.entrySet()) out.put(new org.json.JSONObject().put("address", e.getKey()).put("name", e.getValue()));
        } catch (org.json.JSONException ignored) {
            // names and addresses are plain strings
        }
        return out.toString();
    }

    private static String ask(String host, int port, int ms) {
        return request(host, port, "GET", "/turboviewer-sync/hello", null, false, ms);
    }

    /** The response body of GET/POST, or null when anything went wrong (refused address, no connection, not a 200). */
    static String request(String host, int port, String method, String path, String body, boolean allowLoopback) {
        return request(host, port, method, path, body, allowLoopback, 5000);
    }

    static String request(String host, int port, String method, String path, String body, boolean allowLoopback, int connectMs) {
        if (!(Policy.privateIpv4(host) || (allowLoopback && host.equals("127.0.0.1")))) return null;
        try (Socket s = new Socket()) {
            s.connect(new InetSocketAddress(host, port), connectMs);
            s.setSoTimeout(connectMs < 5000 ? 2000 : 90000);
            byte[] b = body == null ? new byte[0] : body.getBytes(StandardCharsets.UTF_8);
            OutputStream out = s.getOutputStream();
            ByteArrayOutputStream req = new ByteArrayOutputStream();
            req.write((method + " " + path + " HTTP/1.1\r\nHost: " + host + ":" + port + "\r\nContent-Type: text/plain\r\nContent-Length: " + b.length + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            req.write(b);
            out.write(req.toByteArray()); // one write: head and body travel together
            out.flush();
            InputStream in = s.getInputStream();
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            for (int n; (n = in.read(buf)) > 0; ) {
                all.write(buf, 0, n);
                if (all.size() > MAX) return null;
            }
            String text = all.toString("UTF-8");
            int split = text.indexOf("\r\n\r\n");
            if (split < 0 || !text.startsWith("HTTP/1.") || !text.substring(0, text.indexOf("\r\n")).contains(" 200")) return null;
            return text.substring(split + 4);
        } catch (Exception e) {
            return null;
        }
    }
}
