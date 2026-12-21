package app.tradingjournal;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Requêtes HTTP communes (cours, jeton cTrader, mise à jour). */
final class Net {
    private Net() { }

    static HttpURLConnection open(String url, int connectMs, int readMs) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setInstanceFollowRedirects(true);
        c.setConnectTimeout(connectMs);
        c.setReadTimeout(readMs);
        return c;
    }

    /** Corps de la réponse en texte, y compris pour une erreur HTTP (null si aucun corps). */
    static String body(HttpURLConnection c) throws IOException {
        InputStream in = c.getResponseCode() >= 400 ? c.getErrorStream() : c.getInputStream();
        if (in == null) return null;
        try (InputStream s = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = s.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        }
    }

    /** GET simple : renvoie le texte, ou lève une exception si le serveur ne répond pas 200. */
    static String get(String url, String userAgent) throws IOException {
        HttpURLConnection c = open(url, 8000, 8000);
        if (userAgent != null) c.setRequestProperty("User-Agent", userAgent);
        if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
        return body(c);
    }
}
