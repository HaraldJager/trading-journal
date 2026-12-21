package app.tradingjournal;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URLEncoder;

/** Cours du marché pour le widget : Yahoo Finance (gratuit, sans clé), unité de temps, cache local. */
final class MarketData {
    /** Unités de temps : code Yahoo, période téléchargée, intervalle TradingView, libellé du widget. */
    private static final String[][] TFS = {
            {"1m", "1d", "1", "1 MIN"}, {"5m", "5d", "5", "5 MIN"}, {"15m", "5d", "15", "15 MIN"}, {"30m", "1mo", "30", "30 MIN"},
            {"1h", "3mo", "60", "1 H"}, {"1d", "1y", "D", "1 J"}, {"1wk", "5y", "W", "1 SEM"}};
    private static final int MAX_POINTS = 400; // assez pour le plus grand widget, sans alourdir le stockage

    private MarketData() { }

    private static String[] row(String tf) {
        for (String[] r : TFS) if (r[0].equals(tf)) return r;
        return TFS[1];
    }

    static String label(String tf) { return row(tf)[3]; }

    static String tvInterval(String tf) { return row(tf)[2]; }

    /** Unité de temps affichée : celle choisie sur le widget, sinon celle des paramètres de l'appli. */
    static String tf(Context ctx) {
        String o = Store.marketPrefs(ctx).getString("tfOverride", null);
        return o != null ? o : Store.journal(ctx).optString("chartTf", "5m");
    }

    /** Appui sur l'unité de temps du widget : passe à la suivante. */
    static void cycleTf(Context ctx) {
        String cur = tf(ctx);
        int i = 0;
        for (int k = 0; k < TFS.length; k++) if (TFS[k][0].equals(cur)) i = k;
        Store.marketPrefs(ctx).edit().putString("tfOverride", TFS[(i + 1) % TFS.length][0]).apply();
    }

    static void clearTfOverride(Context ctx) { Store.marketPrefs(ctx).edit().remove("tfOverride").apply(); }

    /** Réglages qui demandent de retélécharger le cours (source, unité de temps, écart, actualisation, lien). */
    static String key(String json) {
        JSONObject j = Store.parse(json);
        return j.optString("feedSymbol") + "|" + j.optString("chartTf") + "|" + j.optDouble("feedOffset", 0) + "|"
                + j.optInt("autoRefresh") + "|" + j.optString("tvUrl");
    }

    /** Dernier cours enregistré (null s'il n'y en a pas encore). */
    static JSONObject cached(Context ctx) {
        String raw = Store.marketPrefs(ctx).getString("data", null);
        return raw == null ? null : Store.parse(raw);
    }

    static String error(Context ctx) { return Store.marketPrefs(ctx).getString("error", null); }

    static long age(Context ctx) {
        JSONObject d = cached(ctx);
        return d == null ? Long.MAX_VALUE : System.currentTimeMillis() - d.optLong("fetchedAt", 0);
    }

    static void setError(Context ctx) { Store.marketPrefs(ctx).edit().putString("error", "Cours indisponible").apply(); }

    /** Télécharge le cours et l'enregistre : clôtures et heures des bougies, prix, clôture précédente. */
    static void fetch(Context ctx) throws Exception {
        String sym = Store.journal(ctx).optString("feedSymbol", "ES=F"), tf = tf(ctx);
        String json = Net.get("https://query1.finance.yahoo.com/v8/finance/chart/" + URLEncoder.encode(sym, "UTF-8")
                + "?interval=" + tf + "&range=" + row(tf)[1], "Mozilla/5.0 (Linux; Android 14) TradingJournal");
        JSONObject r = new JSONObject(json).getJSONObject("chart").getJSONArray("result").getJSONObject(0);
        JSONObject meta = r.getJSONObject("meta");
        JSONArray closes = r.getJSONObject("indicators").getJSONArray("quote").getJSONObject(0).getJSONArray("close");
        JSONArray stamps = r.optJSONArray("timestamp");
        JSONArray pts = new JSONArray(), times = new JSONArray();
        int start = Math.max(0, closes.length() - MAX_POINTS * 2); // les bougies vides sont ignorées
        for (int i = start; i < closes.length(); i++) {
            if (closes.isNull(i)) continue;
            pts.put(closes.getDouble(i));
            times.put(stamps != null ? stamps.optLong(i) : 0);
        }
        if (pts.length() == 0) throw new Exception("vide");
        while (pts.length() > MAX_POINTS) { pts.remove(0); times.remove(0); }
        JSONObject data = new JSONObject()
                .put("price", meta.optDouble("regularMarketPrice", pts.getDouble(pts.length() - 1)))
                .put("marketTime", meta.optLong("regularMarketTime", 0))
                .put("symbol", sym).put("tf", tf).put("points", pts).put("times", times)
                .put("fetchedAt", System.currentTimeMillis());
        double prev = meta.optDouble("chartPreviousClose", meta.optDouble("previousClose", Double.NaN));
        if (!Double.isNaN(prev)) data.put("prevClose", prev);
        Store.marketPrefs(ctx).edit().putString("data", data.toString()).remove("error").apply();
    }
}
