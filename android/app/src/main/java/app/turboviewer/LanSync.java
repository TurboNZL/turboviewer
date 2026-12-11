package app.turboviewer;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Locale;

/**
 * LAN sync, the phone's half: while the person has "Sync with a computer" open, a tiny HTTP server on the local network hands out this
 * phone's history and takes the computer's. Both are sealed backups (AES-GCM, key from the pairing code, see src/core/backup.ts), so the
 * server never sees plain history and anyone else on the network gets only ciphertext. It answers two requests and stops after 10 minutes.
 */
final class LanSync {
    static final int PORT = 8765;
    private static final long LIFETIME_MS = 10 * 60 * 1000;
    private static final int MAX_BODY = 64 * 1024 * 1024;

    private ServerSocket server;
    private volatile String outgoing = "";
    private volatile String incoming = null;
    private volatile long until;

    synchronized String start(String sealedJson) {
        stop();
        outgoing = sealedJson == null ? "" : sealedJson;
        incoming = null;
        until = System.currentTimeMillis() + LIFETIME_MS;
        try {
            ServerSocket s = new ServerSocket();
            s.setReuseAddress(true);
            s.bind(new java.net.InetSocketAddress(PORT));
            s.setSoTimeout(1000);
            server = s;
        } catch (Exception e) {
            return "";
        }
        final ServerSocket s = server;
        Thread t = new Thread(() -> loop(s), "TurboViewer LAN sync");
        t.setDaemon(true);
        t.start();
        String ip = localAddress();
        return ip == null ? "" : "http://" + ip + ":" + PORT;
    }

    synchronized void stop() {
        if (server != null) {
            try {
                server.close();
            } catch (Exception ignored) {
                // closed
            }
            server = null;
        }
    }

    /** The computer's sealed history once it has sent it, then null again. */
    String take() {
        String in = incoming;
        incoming = null;
        return in;
    }

    boolean running() {
        return server != null && System.currentTimeMillis() < until;
    }

    private void loop(ServerSocket s) {
        while (!s.isClosed() && System.currentTimeMillis() < until) {
            try (Socket c = s.accept()) {
                c.setSoTimeout(15000);
                handle(c);
            } catch (java.net.SocketTimeoutException ignored) {
                // check the time and the socket again
            } catch (Exception ignored) {
                // one bad request must not stop the server
            }
        }
        synchronized (this) {
            if (server == s) stop();
        }
    }

    private void handle(Socket c) throws Exception {
        InputStream in = new BufferedInputStream(c.getInputStream());
        String request = line(in);
        int length = 0;
        for (String h; !(h = line(in)).isEmpty(); ) {
            String low = h.toLowerCase(Locale.ROOT);
            if (low.startsWith("content-length:")) length = Integer.parseInt(low.substring(15).trim());
        }
        String[] parts = request.split(" ");
        String method = parts.length > 0 ? parts[0] : "", path = parts.length > 1 ? parts[1] : "";
        OutputStream out = c.getOutputStream();
        if (!path.equals("/turboviewer-sync")) {
            reply(out, 404, "not found");
        } else if (method.equals("OPTIONS")) {
            reply(out, 204, "");
        } else if (method.equals("GET")) {
            reply(out, 200, outgoing);
        } else if (method.equals("POST") && length > 0 && length <= MAX_BODY) {
            byte[] body = new byte[length];
            for (int off = 0, n; off < length && (n = in.read(body, off, length - off)) > 0; ) off += n;
            incoming = new String(body, StandardCharsets.UTF_8);
            reply(out, 200, "{\"ok\":true}");
        } else {
            reply(out, 400, "bad request");
        }
    }

    private static void reply(OutputStream out, int code, String body) throws Exception {
        byte[] b = body.getBytes(StandardCharsets.UTF_8);
        String head = "HTTP/1.1 " + code + " " + (code < 300 ? "OK" : "Error") + "\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: " + b.length
                + "\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nConnection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.US_ASCII));
        out.write(b);
        out.flush();
    }

    private static String line(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        for (int ch; (ch = in.read()) != -1 && ch != '\n'; ) {
            if (ch != '\r') b.write(ch);
            if (b.size() > 8192) break;
        }
        return b.toString("US-ASCII");
    }

    /** This phone's address on the local network (Wi-Fi or hotspot), or null. */
    static String localAddress() {
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (a instanceof Inet4Address && a.isSiteLocalAddress()) return a.getHostAddress();
                }
            }
        } catch (Exception ignored) {
            // none
        }
        return null;
    }
}
