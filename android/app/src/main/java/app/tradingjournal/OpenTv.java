package app.tradingjournal;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/**
 * Écran invisible lancé par un appui sur la courbe du widget Marché :
 * actualise le widget, puis ouvre le marché sur TradingView dans l'unité de temps choisie.
 */
public class OpenTv extends Activity {
    static final String DEFAULT_URL = "https://www.tradingview.com/chart/?symbol=ICMARKETS%3AUS500";

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Context app = getApplicationContext();
        MarketWidget.refreshIfStale(app, 30_000);
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url(app))).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (Exception ignored) { }
        finish();
    }

    /** Lien TradingView avec l'unité de temps réglée (« auto » = celle affichée sur le widget). */
    static String url(Context ctx) {
        String url = Store.journal(ctx).optString("tvUrl", DEFAULT_URL);
        String iv = Store.journal(ctx).optString("tvInterval", "auto");
        if ("auto".equals(iv)) iv = MarketData.tvInterval(MarketData.tf(ctx));
        Uri u = Uri.parse(url);
        Uri.Builder b = u.buildUpon().clearQuery();
        for (String k : u.getQueryParameterNames()) if (!"interval".equals(k)) b.appendQueryParameter(k, u.getQueryParameter(k));
        return b.appendQueryParameter("interval", iv).build().toString();
    }
}
