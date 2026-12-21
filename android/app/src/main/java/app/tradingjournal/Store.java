package app.tradingjournal;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONObject;

/**
 * Données enregistrées sur le téléphone côté Android.
 * - « widget » : résumé et réglages envoyés par la web-app (chiffres, couleurs, options des widgets)
 * - « market » : dernier cours téléchargé et unité de temps choisie sur le widget
 * (noms historiques conservés pour ne pas perdre les données déjà enregistrées)
 */
final class Store {
    private static final String JOURNAL = "widget", MARKET = "market";

    private Store() { }

    static SharedPreferences journalPrefs(Context ctx) { return ctx.getSharedPreferences(JOURNAL, Context.MODE_PRIVATE); }

    static SharedPreferences marketPrefs(Context ctx) { return ctx.getSharedPreferences(MARKET, Context.MODE_PRIVATE); }

    /** Résumé et réglages envoyés par la web-app (objet vide si l'appli n'a jamais été ouverte). */
    static JSONObject journal(Context ctx) { return parse(journalPrefs(ctx).getString("data", null)); }

    static String journalRaw(Context ctx) { return journalPrefs(ctx).getString("data", ""); }

    static void saveJournal(Context ctx, String json) { journalPrefs(ctx).edit().putString("data", json).apply(); }

    static void clearJournal(Context ctx) { journalPrefs(ctx).edit().clear().apply(); }

    static JSONObject parse(String raw) {
        try { return raw == null ? new JSONObject() : new JSONObject(raw); } catch (Exception e) { return new JSONObject(); }
    }
}
