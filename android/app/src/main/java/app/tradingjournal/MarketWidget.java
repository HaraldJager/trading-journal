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
 * Widget « Marché » : courbe du cours, prix actuel, clôture précédente,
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

    /** Réglages qui demandent de recharger le cours (source, unité de temps, écart, actualisation). */
    static String marketKey(String json) {
        try {
            JSONObject j = new JSONObject(json);
            return j.optString("feedSymbol") + "|" + j.optString("chartTf") + "|" + j.optDouble("feedOffset", 0) + "|"
                    + j.optInt("autoRefresh") + "|" + j.optString("tvUrl");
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
        int acc = WidgetProvider.accent(s);
        v.setTextColor(R.id.m_label, acc);
        v.setInt(R.id.m_diamond, "setColorFilter", acc);
        v.setInt(R.id.m_refresh, "setColorFilter", acc);
        v.setTextViewText(R.id.m_tf, tfLabel(tf));

        JSONObject d = null;
        try { String raw = mp.getString("data", null); if (raw != null) d = new JSONObject(raw); } catch (Exception ignored) { }
        String err = mp.getString("error", null);

        if (d == null) {
            v.setTextViewText(R.id.m_price, "—");
            v.setTextViewText(R.id.m_change, "");
            v.setTextViewText(R.id.m_time, err != null ? err : "Chargement…");
        } else {
            double price = d.optDouble("price") + offset;
            double prev = d.optDouble("prevClose") + offset;
            v.setTextViewText(R.id.m_price, num(price, 2));
            if (!Double.isNaN(prev) && prev != 0) {
                double ch = price - prev;
                v.setTextViewText(R.id.m_change, sign(ch) + num(Math.abs(ch / prev * 100), 2) + " %  " + sign(ch) + num(Math.abs(ch), 1));
                v.setTextColor(R.id.m_change, ch > 0 ? GOOD : ch < 0 ? BAD : TEXT2);
            }
            long t = d.optLong("marketTime", 0) * 1000;
            String time = new SimpleDateFormat("HH:mm", Locale.FRANCE).format(new Date(t > 0 ? t : d.optLong("fetchedAt")));
            v.setTextViewText(R.id.m_time, (err != null ? "hors ligne · " : "") + time);
            try {
                JSONArray pts = d.getJSONArray("points");
                v.setImageViewBitmap(R.id.m_chart, chart(ctx, id, pts, offset, prev, WidgetProvider.accentDeep(s)));
            } catch (Exception ignored) { }
        }

        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        // Appui sur la courbe : cours du marché sur TradingView
        String tv = s.optString("tvUrl", "https://www.tradingview.com/chart/?symbol=ICMARKETS%3AUS500");
        v.setOnClickPendingIntent(R.id.m_root, PendingIntent.getActivity(ctx, 10,
                new Intent(Intent.ACTION_VIEW, Uri.parse(tv)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), flags));
        v.setOnClickPendingIntent(R.id.m_refresh, PendingIntent.getBroadcast(ctx, 11,
                new Intent(ctx, MarketWidget.class).setAction(ACTION_REFRESH), flags));
        v.setOnClickPendingIntent(R.id.m_tf, PendingIntent.getBroadcast(ctx, 12,
                new Intent(ctx, MarketWidget.class).setAction(ACTION_TF), flags));
        return v;
    }

    /** Dessine la courbe (ligne ambre + dégradé, clôture précédente en pointillés). */
    static Bitmap chart(Context ctx, int id, JSONArray pts, double offset, double prev, int color) throws Exception {
        DisplayMetrics dm = ctx.getResources().getDisplayMetrics();
        Bundle o = AppWidgetManager.getInstance(ctx).getAppWidgetOptions(id);
        int wDp = Math.max(110, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 170));
        int hDp = Math.max(110, o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 170));
        float scale = Math.min(dm.density, 2.5f);
        int w = (int) ((wDp - 24) * scale), h = (int) (Math.max(24, hDp - 112) * scale);
        Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        // Seulement les dernières bougies : environ 1 pour 2,5 dp de largeur (≈ 58 en 2x2), le trait fin reste lisible
        int keep = Math.max(40, Math.min(140, (int) ((wDp - 24) / 2.5f)));
        int total = pts.length(), first = Math.max(0, total - keep);
        JSONArray tail = new JSONArray();
        for (int i = first; i < total; i++) tail.put(pts.getDouble(i));
        pts = tail;
        int n = pts.length();
        double lo = Double.MAX_VALUE, hi = -Double.MAX_VALUE;
        for (int i = 0; i < n; i++) { double y = pts.getDouble(i) + offset; lo = Math.min(lo, y); hi = Math.max(hi, y); }
        double span = hi - lo == 0 ? 1 : hi - lo;
        float pad = 4 * scale;
        float[] xs = new float[n], ys = new float[n];
        for (int i = 0; i < n; i++) {
            xs[i] = n == 1 ? w / 2f : pad + (w - 2 * pad - 2 * scale) * i / (float) (n - 1);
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
        int rgb = color & 0x00FFFFFF;
        fill.setShader(new LinearGradient(0, 0, 0, h, 0x40000000 | rgb, rgb, Shader.TileMode.CLAMP));
        c.drawPath(area, fill);
        Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeWidth(1.2f * scale);
        stroke.setStrokeCap(Paint.Cap.ROUND);
        stroke.setStrokeJoin(Paint.Join.ROUND);
        stroke.setColor(color);
        c.drawPath(line, stroke);
        Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
        dot.setColor(color);
        c.drawCircle(xs[n - 1], ys[n - 1], 1.6f * scale, dot); // point rond, à peine plus épais que la courbe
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
