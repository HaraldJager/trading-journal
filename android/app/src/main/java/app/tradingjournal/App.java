package app.tradingjournal;

import android.app.Application;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;

/**
 * Point d'entrée de l'appli Android, lancé dès que le système réveille l'appli
 * (ouverture, widget, actualisation automatique, rappel).
 * Tant qu'elle reste en mémoire, chaque déverrouillage du téléphone actualise le widget Marché.
 * Android ne permet pas de déclarer cet événement à l'avance : c'est donc « au mieux ».
 */
public class App extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        BroadcastReceiver unlock = new BroadcastReceiver() {
            @Override
            public void onReceive(Context ctx, Intent intent) {
                if (Store.journal(ctx).optBoolean("refreshOnUnlock", true)) MarketWidget.refreshIfStale(ctx, 60_000);
            }
        };
        IntentFilter f = new IntentFilter(Intent.ACTION_USER_PRESENT);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(unlock, f, Context.RECEIVER_EXPORTED);
        else registerReceiver(unlock, f);
    }
}
