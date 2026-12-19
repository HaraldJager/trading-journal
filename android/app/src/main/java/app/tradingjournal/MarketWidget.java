package app.tradingjournal;

import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Shader;
import android.net.Uri;
import android.os.Bundle;
import android.util.DisplayMetrics;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.text.NumberFormat;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Widget « Marché » : courbe du cours, prix actuel, P&L de la position ouverte,
 * bouton d'actualisation et actualisation automatique (JobScheduler, 15 min minimum).
 */
public class MarketWidget extends AppWidgetProvider {
    static final String ACTION_REFRESH = "app.tradingjournal.MARKET_REFRESH";
    static final String ACTION_TF = "app.tradingjournal.MARKET_TF";
    static final String PREFS = "market";
    static final int JOB_ID = 500;
    private static final String[] TFS = {"1m", "5m", "15m", "30m", "1h", "1d", "1wk"};
    private static final int ACCENT = 0xFFE0841A, GOOD = 0xFF53C556, BAD = 0xFFFF8A8A, TEXT = 0xFFF2F2F0, TEXT2 = 0xFF8D8D93, TEXT3 = 0xFF5C5C63;

    // ---------- Cycle de vie ----------
    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        renderAll(ctx);
        schedule(ctx);
        refreshAsync(ctx, goAsync());
    }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager mgr, int id, Bundle opts) {
        mgr.updateAppWidget(id, build(ctx, id)); // redessine la courbe à la nouvelle taille
    }

    @Override
    public void onEnabled(Context ctx) { schedule(ctx); }

    @Override
    public void onDisabled(Context ctx) {
        ((JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE)).cancel(JOB_ID);
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        String a = intent.getAction();
        if (ACTION_REFRESH.equals(a) || ACTION_TF.equals(a)) {
            if (ACTION_TF.equals(a)) {
                SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
                String cur = tf(ctx);
                int i = 0;
                for (int k = 0; k < TFS.length; k++) if (TFS[k].equals(cur)) i = k;
                p.edit().putString("tfOverride", TFS[(i + 1) % TFS.length]).apply();
            }
            setLoading(ctx);
            PendingResult pr = goAsync();
            refreshAsync(ctx, pr);
            return;
        }
        super.onReceive(ctx, intent);
    }

    // ---------- Réglages venant de l'appli ----------
    static JSONObject settings(Context ctx) {
        try {
            String raw = ctx.getSharedPreferences(WidgetProvider.PREFS, Context.MODE_PRIVATE).getString("data", null);
            return raw == null ? new JSONObject() : new JSONObject(raw);
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    static String tf(Context ctx) {
        String o = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("tfOverride", null);
        return o != null ? o : settings(ctx).optString("chartTf", "5m");
    }

    /** Réglages qui demandent de recharger le cours (source, unité de temps, écart, actualisation, position). */
    static String marketKey(String json) {
        try {
            JSONObject j = new JSONObject(json);
            return j.optString("feedSymbol") + "|" + j.optString("chartTf") + "|" + j.optDouble("feedOffset", 0) + "|"
                    + j.optInt("autoRefresh") + "|" + j.optString("position") + "|" + j.optString("tvUrl");
        } catch (Exception e) {
            return "";
        }
    }

    /** Appelé quand l'appli enregistre de nouveaux réglages. */
    static void onSettingsChanged(Context ctx) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove("tfOverride").apply();
        if (ids(ctx).length == 0) return;
        schedule(ctx);
        renderAll(ctx);
        refreshAsync(ctx, null);
    }

    static void schedule(Context ctx) {
        JobScheduler js = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        int minutes = settings(ctx).optInt("autoRefresh", 15);
        if (minutes <= 0 || ids(ctx).length == 0) { js.cancel(JOB_ID); return; }
        JobInfo job = new JobInfo.Builder(JOB_ID, new ComponentName(ctx, MarketJob.class))
                .setPeriodic(Math.max(15, minutes) * 60_000L)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .build();
        js.schedule(job);
    }

    static int[] ids(Context ctx) {
        return AppWidgetManager.getInstance(ctx).getAppWidgetIds(new ComponentName(ctx, MarketWidget.class));
    }

    // ---------- Données (Yahoo Finance, gratuit, sans clé) ----------
    static void refreshAsync(Context ctx, PendingResult pr) {
        Context app = ctx.getApplicationContext();
        new Thread(() -> {
            try { fetch(app); } catch (Exception e) {
                app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("error", "Cours indisponible").apply();
            }
            renderAll(app);
            if (pr != null) pr.finish();
        }).start();
    }

    static void fetch(Context ctx) throws Exception {
        JSONObject s = settings(ctx);
        String sym = s.optString("feedSymbol", "ES=F"), tf = tf(ctx);
        String range;
        switch (tf) {
            case "1m": case "5m": range = "1d"; break;
            case "15m": case "30m": range = "5d"; break;
            case "1h": range = "1mo"; break;
            case "1d": range = "6mo"; break;
            default: range = "2y";
        }
        URL url = new URL("https://query1.finance.yahoo.com/v8/finance/chart/" + URLEncoder.encode(sym, "UTF-8")
                + "?interval=" + tf + "&range=" + range);
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setConnectTimeout(8000);
        c.setReadTimeout(8000);
        c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) TradingJournal");
        if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (InputStream in = c.getInputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }
        JSONObject r = new JSONObject(out.toString("UTF-8")).getJSONObject("chart").getJSONArray("result").getJSONObject(0);
        JSONObject meta = r.getJSONObject("meta");
        JSONArray closes = r.getJSONObject("indicators").getJSONArray("quote").getJSONObject(0).getJSONArray("close");
        JSONArray pts = new JSONArray();
        for (int i = 0; i < closes.length(); i++) if (!closes.isNull(i)) pts.put(closes.getDouble(i));
        if (pts.length() == 0) throw new Exception("vide");
        JSONObject data = new JSONObject()
                .put("price", meta.optDouble("regularMarketPrice", pts.getDouble(pts.length() - 1)))
                .put("prevClose", meta.optDouble("chartPreviousClose", meta.optDouble("previousClose", Double.NaN)))
                .put("marketTime", meta.optLong("regularMarketTime", 0))
                .put("symbol", sym).put("tf", tf).put("points", pts)
                .put("fetchedAt", System.currentTimeMillis());
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("data", data.toString()).remove("error").apply();
    }

    // ---------- Affichage ----------
    static void renderAll(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        for (int id : ids(ctx)) mgr.updateAppWidget(id, build(ctx, id));
    }

    static void setLoading(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        for (int id : ids(ctx)) {
            RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_market);
            v.setTextViewText(R.id.m_time, "…");
            mgr.partiallyUpdateAppWidget(id, v);
        }
    }

    static RemoteViews build(Context ctx, int id) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_market);
        JSONObject s = settings(ctx);
        SharedPreferences mp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String cur = s.optString("currency", "€");
        double offset = s.optDouble("feedOffset", 0);
        String tf = tf(ctx);
        v.setTextViewText(R.id.m_label, s.optString("label", "US500").toUpperCase(Locale.FRANCE));
        v.setTextViewText(R.id.m_tf, tfLabel(tf));

        JSONObject d = null;
        try { String raw = mp.getString("data", null); if (raw != null) d = new JSONObject(raw); } catch (Exception ignored) { }
        String err = mp.getString("error", null);

        if (d == null) {
            v.setTextViewText(R.id.m_price, "—");
            v.setTextViewText(R.id.m_change, "");
            v.setTextViewText(R.id.m_bottom_l, err != null ? err.toUpperCase(Locale.FRANCE) : "CHARGEMENT");
            v.setTextViewText(R.id.m_bottom_v, "");
            v.setTextViewText(R.id.m_time, "");
        } else {
            double price = d.optDouble("price") + offset;
            double prev = d.optDouble("prevClose") + offset;
            v.setTextViewText(R.id.m_price, num(price, 2));
            if (!Double.isNaN(prev) && prev != 0) {
                double ch = price - prev;
                v.setTextViewText(R.id.m_change, sign(ch) + num(Math.abs(ch), 2) + "  " + sign(ch) + num(Math.abs(ch / prev * 100), 2) + " %");
                v.setTextColor(R.id.m_change, ch > 0 ? GOOD : ch < 0 ? BAD : TEXT2);
            }
            JSONObject pos = s.optJSONObject("position");
            Double entry = null;
            if (pos != null) {
                entry = pos.optDouble("entry");
                boolean lng = !"short".equals(pos.optString("side"));
                double pnl = (price - entry) * (lng ? 1 : -1) * pos.optDouble("perPoint", 1);
                v.setTextViewText(R.id.m_bottom_l, (lng ? "ACHAT" : "VENTE") + " @ " + num(entry, 2));
                v.setTextViewText(R.id.m_bottom_v, sign(pnl) + num(Math.abs(pnl), 2) + " " + cur);
                v.setTextColor(R.id.m_bottom_v, pnl > 0 ? GOOD : pnl < 0 ? BAD : TEXT);
            } else {
                v.setTextViewText(R.id.m_bottom_l, "AUCUNE POSITION");
                v.setTextViewText(R.id.m_bottom_v, "Clôture préc. " + (Double.isNaN(prev) ? "—" : num(prev, 2)));
                v.setTextColor(R.id.m_bottom_v, TEXT2);
            }
            long t = d.optLong("marketTime", 0) * 1000;
            String time = new SimpleDateFormat("HH:mm", Locale.FRANCE).format(new Date(t > 0 ? t : d.optLong("fetchedAt")));
            v.setTextViewText(R.id.m_time, (err != null ? "hors ligne · " : "") + time);
            try {
                JSONArray pts = d.getJSONArray("points");
                v.setImageViewBitmap(R.id.m_chart, chart(ctx, id, pts, offset, entry, prev));
            } catch (Exception ignored) { }
        }

        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        String tv = s.optString("tvUrl", "https://www.tradingview.com/chart/?symbol=ICMARKETS%3AUS500");
        v.setOnClickPendingIntent(R.id.m_root, PendingIntent.getActivity(ctx, 10,
                new Intent(Intent.ACTION_VIEW, Uri.parse(tv)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), flags));
        v.setOnClickPendingIntent(R.id.m_refresh, PendingIntent.getBroadcast(ctx, 11,
                new Intent(ctx, MarketWidget.class).setAction(ACTION_REFRESH), flags));
        v.setOnClickPendingIntent(R.id.m_tf, PendingIntent.getBroadcast(ctx, 12,
                new Intent(ctx, MarketWidget.class).setAction(ACTION_TF), flags));
        v.setOnClickPendingIntent(R.id.m_bottom, PendingIntent.getActivity(ctx, 13,
                new Intent(ctx, MainActivity.class).putExtra("hash", "#position")
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP), flags));
        return v;
    }

    /** Dessine la courbe (ligne ambre + dégradé, ligne d'entrée de la position, clôture précédente). */
    static Bitmap chart(Context ctx, int id, JSONArray pts, double offset, Double entry, double prev) throws Exception {
        DisplayMetrics dm = ctx.getResources().getDisplayMetrics();
        Bundle o = AppWidgetManager.getInstance(ctx).getAppWidgetOptions(id);
        int wDp = Math.max(160, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 300));
        int hDp = Math.max(160, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 180));
        float scale = Math.min(dm.density, 2.5f);
        int w = (int) ((wDp - 28) * scale), h = (int) (Math.max(40, hDp - 128) * scale);
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        int n = pts.length();
        double lo = Double.MAX_VALUE, hi = -Double.MAX_VALUE;
        for (int i = 0; i < n; i++) { double y = pts.getDouble(i) + offset; lo = Math.min(lo, y); hi = Math.max(hi, y); }
        if (entry != null && !entry.isNaN()) { lo = Math.min(lo, entry); hi = Math.max(hi, entry); }
        double span = hi - lo == 0 ? 1 : hi - lo;
        float pad = 4 * scale;
        float[] xs = new float[n], ys = new float[n];
        for (int i = 0; i < n; i++) {
            xs[i] = n == 1 ? w / 2f : pad + (w - 2 * pad - 6 * scale) * i / (float) (n - 1);
            ys[i] = (float) (pad + (h - 2 * pad) * (1 - (pts.getDouble(i) + offset - lo) / span));
        }
        Paint dash = new Paint(Paint.ANTI_ALIAS_FLAG);
        dash.setStyle(Paint.Style.STROKE);
        dash.setStrokeWidth(1 * scale);
        dash.setPathEffect(new DashPathEffect(new float[]{4 * scale, 4 * scale}, 0));
        if (!Double.isNaN(prev) && prev >= lo && prev <= hi) {
            float y = (float) (pad + (h - 2 * pad) * (1 - (prev - lo) / span));
            dash.setColor(0xFF33333A);
            c.drawLine(0, y, w, y, dash);
        }
        Path line = new Path();
        for (int i = 0; i < n; i++) { if (i == 0) line.moveTo(xs[i], ys[i]); else line.lineTo(xs[i], ys[i]); }
        Path area = new Path(line);
        area.lineTo(xs[n - 1], h);
        area.lineTo(xs[0], h);
        area.close();
        Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        fill.setShader(new LinearGradient(0, 0, 0, h, 0x40E0841A, 0x00E0841A, Shader.TileMode.CLAMP));
        c.drawPath(area, fill);
        Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeWidth(2 * scale);
        stroke.setStrokeJoin(Paint.Join.ROUND);
        stroke.setColor(ACCENT);
        c.drawPath(line, stroke);
        if (entry != null && !entry.isNaN()) {
            float y = (float) (pad + (h - 2 * pad) * (1 - (entry - lo) / span));
            dash.setColor(TEXT2);
            c.drawLine(0, y, w, y, dash);
        }
        Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
        dot.setColor(ACCENT);
        float r = 3.5f * scale;
        c.drawRect(xs[n - 1] - r, ys[n - 1] - r, xs[n - 1] + r, ys[n - 1] + r, dot);
        return bmp;
    }

    private static String tfLabel(String tf) {
        switch (tf) {
            case "1m": return "1 MIN";
            case "5m": return "5 MIN";
            case "15m": return "15 MIN";
            case "30m": return "30 MIN";
            case "1h": return "1 H";
            case "1d": return "1 J";
            default: return "1 SEM";
        }
    }

    private static String num(double d, int dec) {
        NumberFormat nf = NumberFormat.getNumberInstance(Locale.FRANCE);
        nf.setMinimumFractionDigits(dec);
        nf.setMaximumFractionDigits(dec);
        return nf.format(d);
    }

    private static String sign(double d) { return d > 0 ? "+" : d < 0 ? "−" : ""; }
}
