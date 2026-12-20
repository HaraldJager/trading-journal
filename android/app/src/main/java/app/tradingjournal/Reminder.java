package app.tradingjournal;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import java.util.Calendar;

/** Rappel hebdomadaire : chaque vendredi à 20 h, une notification pour remplir le bilan de la semaine. */
public class Reminder extends BroadcastReceiver {
    static final String ACTION_FIRE = "app.tradingjournal.WEEKLY_REMINDER";
    private static final String CHANNEL = "weekly";
    private static final int NOTIF_ID = 700;

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (ACTION_FIRE.equals(intent.getAction())) show(ctx);
        schedule(ctx); // démarrage du téléphone, mise à jour de l'appli ou rappel affiché : on programme le suivant
    }

    /** Programme le prochain vendredi 20 h (heure du téléphone), sans permission d'alarme exacte. */
    static void schedule(Context ctx) {
        Calendar c = Calendar.getInstance();
        c.set(Calendar.HOUR_OF_DAY, 20);
        c.set(Calendar.MINUTE, 0);
        c.set(Calendar.SECOND, 0);
        c.set(Calendar.MILLISECOND, 0);
        int days = (Calendar.FRIDAY - c.get(Calendar.DAY_OF_WEEK) + 7) % 7;
        c.add(Calendar.DAY_OF_YEAR, days);
        if (c.getTimeInMillis() <= System.currentTimeMillis() + 60_000) c.add(Calendar.DAY_OF_YEAR, 7);
        AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        PendingIntent pi = PendingIntent.getBroadcast(ctx, NOTIF_ID,
                new Intent(ctx, Reminder.class).setAction(ACTION_FIRE),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        am.setWindow(AlarmManager.RTC_WAKEUP, c.getTimeInMillis(), 5 * 60_000L, pi); // entre 20 h 00 et 20 h 05
    }

    static void show(Context ctx) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Bilan de la semaine", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("Rappel du vendredi soir pour remplir ton bilan");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        Intent open = new Intent(ctx, MainActivity.class).putExtra("hash", "#saisie")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, NOTIF_ID, open,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new Notification.Builder(ctx, CHANNEL)
                .setSmallIcon(R.drawable.ic_notif)
                .setColor(WidgetProvider.accent(MarketWidget.settings(ctx)))
                .setContentTitle("Bilan de la semaine")
                .setContentText("Quelques réponses pour clore ta semaine.")
                .setContentIntent(pi)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER)
                .build();
        nm.notify(NOTIF_ID, n);
    }
}
