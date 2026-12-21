package app.tradingjournal;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/**
 * Widget « Résultats » : capital, P&L total et 3 cases réglables dans l'appli.
 * Les valeurs sont calculées et mises en forme par la web-app (voir publishWidget dans js/widget.js).
 * Appui : accueil de l'appli.
 */
public class WidgetProvider extends AppWidgetProvider {
    private static final int[] LABELS = {R.id.lbl1, R.id.lbl2, R.id.lbl3}, VALUES = {R.id.week, R.id.winrate, R.id.wow};

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) mgr.updateAppWidget(id, build(ctx));
    }

    static void refresh(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        for (int id : mgr.getAppWidgetIds(new ComponentName(ctx, WidgetProvider.class))) mgr.updateAppWidget(id, build(ctx));
    }

    static RemoteViews build(Context ctx) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), R.layout.widget);
        JSONObject j = Store.journal(ctx);
        String label = j.optString("label", "US500");
        int acc = Theme.accent(j);
        v.setTextColor(R.id.label, acc);
        v.setInt(R.id.diamond, "setColorFilter", acc);
        v.setInt(R.id.btn_add, "setColorFilter", acc);
        JSONArray cells = j.optJSONArray("cells");
        if (j.length() == 0 || cells == null) {
            v.setTextViewText(R.id.label, label);
            v.setTextViewText(R.id.capital, "—");
            v.setTextViewText(R.id.total, "Ouvre l'appli pour afficher tes chiffres");
            v.setTextColor(R.id.total, Theme.TEXT2);
            for (int id : VALUES) v.setTextViewText(id, "—");
        } else {
            String cur = j.optString("currency", "€");
            boolean real = "real".equals(j.optString("account"));
            v.setTextViewText(R.id.label, label.toUpperCase(Locale.FRANCE) + "  ·  " + (real ? "RÉEL" : "DÉMO"));
            v.setTextViewText(R.id.capital, j.isNull("capital") ? "—" : Theme.money(j.optDouble("capital"), cur, false));
            if (j.isNull("totalPnl")) {
                v.setTextViewText(R.id.total, "P&L total —");
                v.setTextColor(R.id.total, Theme.TEXT2);
            } else {
                double t = j.optDouble("totalPnl");
                v.setTextViewText(R.id.total, "P&L total " + Theme.money(t, cur, true));
                v.setTextColor(R.id.total, Theme.tone(t));
            }
            for (int i = 0; i < 3; i++) {
                JSONObject c = cells.optJSONObject(i);
                if (c == null) continue;
                String tone = c.optString("tone");
                v.setTextViewText(LABELS[i], c.optString("l"));
                v.setTextViewText(VALUES[i], c.optString("v", "—"));
                v.setTextColor(VALUES[i], "good".equals(tone) ? Theme.GOOD : "bad".equals(tone) ? Theme.BAD : Theme.TEXT);
            }
        }
        int flags = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
        v.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(ctx, 1, MainActivity.open(ctx, "#dashboard"), flags));
        v.setOnClickPendingIntent(R.id.btn_open, PendingIntent.getActivity(ctx, 2, MainActivity.open(ctx, "#dashboard"), flags));
        v.setOnClickPendingIntent(R.id.btn_add, PendingIntent.getActivity(ctx, 3, MainActivity.open(ctx, "#saisie"), flags));
        return v;
    }
}
