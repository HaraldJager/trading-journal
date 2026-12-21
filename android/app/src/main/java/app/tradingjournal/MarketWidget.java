package app.tradingjournal;

import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.os.Bundle;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Widget « Marché » : courbe du cours, prix, variation, unité de temps et bouton d'actualisation.
 * Actualisation : bouton, toutes les 15 min au minimum (limite Android), au déverrouillage (voir App)
 * et à l'ouverture de TradingView (voir OpenTv).
 */
public class MarketWidget extends AppWidgetProvider {
    static final String ACTION_REFRESH = "app.tradingjournal.MARKET_REFRESH";
    static final String ACTION_TF = "app.tradingjournal.MARKET_TF";
    static final int JOB_ID = 500;
    /** Place occupée autour de la courbe (marges, titre, prix, variation, bas du widget), en dp. */
    private static final int CHROME_W = 24, CHROME_H = 128;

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
    public void onDisabled(Context ctx) { jobs(ctx).cancel(JOB_ID); }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        String a = intent.getAction();
        if (ACTION_TF.equals(a)) MarketData.cycleTf(ctx);
        if (ACTION_REFRESH.equals(a) || ACTION_TF.equals(a)) {
            setLoading(ctx);
            refreshAsync(ctx, goAsync());
            return;
        }
        super.onReceive(ctx, intent);
    }

    // ---------- Réglages venant de l'appli ----------
    /** Appelé quand l'appli enregistre des réglages qui changent le cours affiché. */
    static void onSettingsChanged(Context ctx) {
        MarketData.clearTfOverride(ctx);
        if (ids(ctx).length == 0) return;
        schedule(ctx);
        renderAll(ctx);
        refreshAsync(ctx, null);
    }

    static void schedule(Context ctx) {
        int minutes = Store.journal(ctx).optInt("autoRefresh", 15);
        if (minutes <= 0 || ids(ctx).length == 0) { jobs(ctx).cancel(JOB_ID); return; }
        jobs(ctx).schedule(new JobInfo.Builder(JOB_ID, new ComponentName(ctx, MarketJob.class))
                .setPeriodic(Math.max(15, minutes) * 60_000L)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .build());
    }

    private static JobScheduler jobs(Context ctx) { return (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE); }

    static int[] ids(Context ctx) {
        return AppWidgetManager.getInstance(ctx).getAppWidgetIds(new ComponentName(ctx, MarketWidget.class));
    }

    // ---------- Actualisation ----------
    static void refreshAsync(Context ctx, PendingResult pr) {
        Context app = ctx.getApplicationContext();
        new Thread(() -> {
            try { MarketData.fetch(app); } catch (Exception e) { MarketData.setError(app); }
            renderAll(app);
            if (pr != null) pr.finish();
        }).start();
    }

    /** Actualise seulement si un widget est posé et si le cours date de plus de maxAgeMs. */
    static void refreshIfStale(Context ctx, long maxAgeMs) {
        if (ids(ctx).length > 0 && MarketData.age(ctx) > maxAgeMs) refreshAsync(ctx, null);
    }

    // ---------- Affichage ----------
    static void renderAll(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        for (int id : ids(ctx)) mgr.updateAppWidget(id, build(ctx, id));
    }

    private static void setLoading(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        for (int id : ids(ctx)) {
            RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_market);
            v.setTextViewText(R.id.m_time, "…");
            mgr.partiallyUpdateAppWidget(id, v);
        }
    }

    static RemoteViews build(Context ctx, int id) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget_market);
        JSONObject s = Store.journal(ctx);
        double offset = s.optDouble("feedOffset", 0);
        String tf = MarketData.tf(ctx);
        int acc = Theme.accent(s);
        v.setTextViewText(R.id.m_label, s.optString("label", "US500").toUpperCase(Locale.FRANCE));
        v.setTextColor(R.id.m_label, acc);
        v.setInt(R.id.m_diamond, "setColorFilter", acc);
        v.setInt(R.id.m_refresh, "setColorFilter", acc);
        v.setTextViewText(R.id.m_tf, MarketData.label(tf));

        JSONObject d = MarketData.cached(ctx);
        String err = MarketData.error(ctx);
        if (d == null) {
            v.setTextViewText(R.id.m_price, "—");
            v.setTextViewText(R.id.m_change, "");
            v.setTextViewText(R.id.m_time, err != null ? err : "Chargement…");
        } else {
            double price = d.optDouble("price") + offset, prev = d.optDouble("prevClose", Double.NaN) + offset;
            v.setTextViewText(R.id.m_price, Theme.num(price, 2));
            if (!Double.isNaN(prev) && prev != 0) {
                double ch = price - prev;
                v.setTextViewText(R.id.m_change, Theme.sign(ch) + Theme.num(Math.abs(ch / prev * 100), 2) + " %  " + Theme.sign(ch) + Theme.num(Math.abs(ch), 1));
                v.setTextColor(R.id.m_change, ch == 0 ? Theme.TEXT2 : Theme.tone(ch));
            }
            long t = d.optLong("marketTime", 0) * 1000;
            String time = new SimpleDateFormat("HH:mm", Locale.FRANCE).format(new Date(t > 0 ? t : d.optLong("fetchedAt")));
            v.setTextViewText(R.id.m_time, (err != null ? "hors ligne · " : "") + time);
            try {
                float[] size = chartSize(ctx, id);
                float scale = Math.min(ctx.getResources().getDisplayMetrics().density, 2.5f);
                v.setImageViewBitmap(R.id.m_chart, MarketChart.draw(d, s, tf, size[0], size[1], scale, Theme.accentDeep(s)));
            } catch (Exception ignored) { }
        }

        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        // Appui sur la courbe : actualise le widget et ouvre le marché sur TradingView (unité de temps réglable)
        v.setOnClickPendingIntent(R.id.m_root, PendingIntent.getActivity(ctx, 10,
                new Intent(ctx, OpenTv.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), flags));
        v.setOnClickPendingIntent(R.id.m_refresh, PendingIntent.getBroadcast(ctx, 11,
                new Intent(ctx, MarketWidget.class).setAction(ACTION_REFRESH), flags));
        v.setOnClickPendingIntent(R.id.m_tf, PendingIntent.getBroadcast(ctx, 12,
                new Intent(ctx, MarketWidget.class).setAction(ACTION_TF), flags));
        return v;
    }

    /** Taille réelle de la zone de la courbe en dp (en portrait : largeur mini et hauteur maxi du widget). */
    private static float[] chartSize(Context ctx, int id) {
        Bundle o = AppWidgetManager.getInstance(ctx).getAppWidgetOptions(id);
        boolean land = ctx.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        int w = o.getInt(land ? AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH : AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 170);
        int h = o.getInt(land ? AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT : AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 170);
        return new float[]{Math.max(80, w - CHROME_W), Math.max(24, h - CHROME_H)};
    }
}
