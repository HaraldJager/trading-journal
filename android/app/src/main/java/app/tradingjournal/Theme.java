package app.tradingjournal;

import android.graphics.Color;

import org.json.JSONObject;

import java.text.NumberFormat;
import java.util.Locale;

/** Couleurs et mise en forme des nombres, partagées par les widgets et la notification. */
final class Theme {
    static final int GOOD = 0xFF53C556, BAD = 0xFFFF8A8A, TEXT = 0xFFF2F2F0, TEXT2 = 0xFF8D8D93, TEXT3 = 0xFF5C5C63;
    private static final int ACCENT = 0xFFF0A23A, ACCENT_DEEP = 0xFFE0841A;

    private Theme() { }

    /** Couleur secondaire choisie dans l'appli (ambre par défaut). */
    static int accent(JSONObject s) { return parse(s.optString("accent"), ACCENT); }

    /** Version plus soutenue de la couleur secondaire, pour la courbe. */
    static int accentDeep(JSONObject s) { return parse(s.optString("accentDeep"), ACCENT_DEEP); }

    /** Vert si positif, rouge si négatif. */
    static int tone(double d) { return d > 0 ? GOOD : d < 0 ? BAD : TEXT; }

    private static int parse(String hex, int fallback) {
        try { return Color.parseColor(hex); } catch (Exception e) { return fallback; }
    }

    static String num(double d, int decimals) {
        NumberFormat nf = NumberFormat.getNumberInstance(Locale.FRANCE);
        nf.setMinimumFractionDigits(decimals);
        nf.setMaximumFractionDigits(decimals);
        return nf.format(d);
    }

    static String sign(double d) { return d > 0 ? "+" : d < 0 ? "−" : ""; }

    static String money(double d, String cur, boolean withSign) {
        String s = num(Math.abs(d), 2) + " " + cur;
        return d < 0 ? "−" + s : withSign && d > 0 ? "+" + s : s;
    }
}
