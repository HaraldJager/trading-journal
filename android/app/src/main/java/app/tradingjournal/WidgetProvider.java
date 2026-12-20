package app.tradingjournal;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.NumberFormat;
import java.util.Locale;

/** Widget d'écran d'accueil : chiffres clés, appui = accueil de l'appli. */
public class WidgetProvider extends AppWidgetProvider {
    static final String PREFS = "widget";
    private static final String DEFAULT_URL = "https://www.tradingview.com/chart/?symbol=ICMARKETS%3AUS500";
    private static final int GOOD = 0xFF53C556, BAD = 0xFFFF8A8A, TEXT = 0xFFF2F2F0, TEXT2 = 0xFF8D8D93;

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) mgr.updateAppWidget(id, build(ctx));
    }

    static void refresh(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, WidgetProvider.class));
        for (int id : ids) mgr.updateAppWidget(id, build(ctx));
    }

    static RemoteViews build(Context ctx) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget);
        String raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("data", null);
        String url = DEFAULT_URL, label = "US500";
        try {
            if (raw == null) throw new Exception("vide");
            JSONObject j = new JSONObject(raw);
            url = j.optString("url", DEFAULT_URL);
            label = j.optString("label", label);
            String cur = j.optString("currency", "€");
            boolean real = "real".equals(j.optString("account"));
            v.setTextViewText(R.id.label, label.toUpperCase(Locale.FRANCE) + "  ·  " + (real ? "RÉEL" : "DÉMO"));
            v.setTextViewText(R.id.capital, j.isNull("capital") ? "—" : money(j.getDouble("capital"), cur, false));
            setSigned(v, R.id.total, j, "totalPnl", cur, "P&L total ");
            // Couleur secondaire choisie dans l'appli
            int acc = accent(j);
            v.setTextColor(R.id.label, acc);
            v.setInt(R.id.diamond, "setColorFilter", acc);
            v.setInt(R.id.btn_add, "setColorFilter", acc);
            // Les 3 cases du bas, choisies dans les paramètres de l'appli
            JSONArray cells = j.optJSONArray("cells");
            if (cells != null && cells.length() == 3) {
                int[] lbl = {R.id.lbl1, R.id.lbl2, R.id.lbl3}, val = {R.id.week, R.id.winrate, R.id.wow};
                for (int i = 0; i < 3; i++) {
                    JSONObject c = cells.getJSONObject(i);
                    String tone = c.optString("tone");
                    v.setTextViewText(lbl[i], c.optString("l"));
                    v.setTextViewText(val[i], c.optString("v", "—"));
                    v.setTextColor(val[i], "good".equals(tone) ? GOOD : "bad".equals(tone) ? BAD : TEXT);
                }
            } else {
                setSigned(v, R.id.week, j, "lastPnl", cur, "");
                v.setTextViewText(R.id.winrate, pct(j, "weekWinRate"));
                setSigned(v, R.id.wow, j, "wowPnl", cur, "");
            }
        } catch (Exception e) {
            v.setTextViewText(R.id.label, label);
            v.setTextViewText(R.id.capital, "—");
            v.setTextViewText(R.id.total, "Ouvre l'appli pour afficher tes chiffres");
            v.setTextColor(R.id.total, TEXT2);
            v.setTextViewText(R.id.week, "—");
            v.setTextViewText(R.id.winrate, "—");
            v.setTextViewText(R.id.wow, "—");
        }
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        v.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(ctx, 1, app(ctx, "#dashboard"), flags)); // appui = accueil de l'appli
        v.setOnClickPendingIntent(R.id.btn_open, PendingIntent.getActivity(ctx, 2, app(ctx, "#dashboard"), flags));
        v.setOnClickPendingIntent(R.id.btn_add, PendingIntent.getActivity(ctx, 3, app(ctx, "#saisie"), flags));
        return v;
    }

    /** Couleur secondaire choisie dans l'appli (ambre par défaut). */
    static int accent(JSONObject j) {
        try { return android.graphics.Color.parseColor(j.optString("accent", "#F0A23A")); } catch (Exception e) { return 0xFFF0A23A; }
    }

    static int accentDeep(JSONObject j) {
        try { return android.graphics.Color.parseColor(j.optString("accentDeep", "#E0841A")); } catch (Exception e) { return 0xFFE0841A; }
    }

    private static Intent app(Context ctx, String hash) {
        return new Intent(ctx, MainActivity.class).putExtra("hash", hash)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    private static void setSigned(RemoteViews v, int id, JSONObject j, String key, String cur, String prefix) throws Exception {
        if (j.isNull(key)) { v.setTextViewText(id, prefix + "—"); v.setTextColor(id, TEXT2); return; }
        double d = j.getDouble(key);
        v.setTextViewText(id, prefix + money(d, cur, true));
        v.setTextColor(id, d > 0 ? GOOD : d < 0 ? BAD : TEXT);
    }

    private static String money(double d, String cur, boolean sign) {
        NumberFormat nf = NumberFormat.getNumberInstance(Locale.FRANCE);
        nf.setMinimumFractionDigits(2);
        nf.setMaximumFractionDigits(2);
        String s = nf.format(Math.abs(d)) + " " + cur;
        if (d < 0) return "−" + s;
        return sign && d > 0 ? "+" + s : s;
    }

    private static String pct(JSONObject j, String key) {
        if (j.isNull(key)) return "—";
        return Math.round(j.optDouble(key) * 100) + " %";
    }
}
