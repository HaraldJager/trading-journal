package app.tradingjournal;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Shader;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;
import java.util.TimeZone;

/**
 * Dessin de la courbe du widget Marché, à échelle fixe pour qu'elle ne se déforme jamais :
 * - temps : un nombre fixe de dp par bougie (réglable) ; un widget plus large montre plus de bougies ;
 * - valeur : un nombre fixe de points par dp selon l'unité de temps (réglable) ; si le mouvement ne tient pas
 *   dans la hauteur, on montre moins de bougies plutôt que d'aplatir la courbe.
 * Les tailles sont en dp, converties en pixels par « scale ».
 */
final class MarketChart {
    private static final float PAD_X = 2, PAD_R = 4, PAD_Y = 6, GRID_STEP = 28, MIN_CANDLES = 12;

    private MarketChart() { }

    /** Écart entre deux bougies, en dp. */
    private static float candleDp(String setting) {
        switch (setting) {
            case "tight": return 2f;
            case "wide": return 4.5f;
            default: return 3f;
        }
    }

    /** Variation de prix (en % du cours) représentée par 100 dp de hauteur, selon l'unité de temps. */
    private static double pctPer100dp(String tf) {
        switch (tf) {
            case "1m": return 0.35;
            case "5m": return 0.7;
            case "15m": return 1.2;
            case "30m": return 1.7;
            case "1h": return 2.4;
            case "1d": return 9;
            default: return 20;
        }
    }

    private static double valueFactor(String setting) {
        switch (setting) {
            case "zoom": return 0.6;
            case "wide": return 1.7;
            default: return 1;
        }
    }

    /**
     * @param d     cours enregistré (points, heures, clôture précédente)
     * @param s     réglages de l'appli (options de la courbe, écart avec le broker)
     * @param wDp   largeur de la zone de la courbe, en dp
     * @param hDp   hauteur de la zone de la courbe, en dp
     * @param color couleur de la courbe
     */
    static Bitmap draw(JSONObject d, JSONObject s, String tf, float wDp, float hDp, float scale, int color) throws Exception {
        Bitmap bmp = Bitmap.createBitmap(Math.max(1, (int) (wDp * scale)), Math.max(1, (int) (hDp * scale)), Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(bmp);
        JSONArray pts = d.getJSONArray("points"), times = d.optJSONArray("times");
        double offset = s.optDouble("feedOffset", 0), prev = d.optDouble("prevClose", Double.NaN) + offset;
        int total = pts.length();
        double[] v = new double[total];
        for (int i = 0; i < total; i++) v[i] = pts.getDouble(i) + offset;

        // Échelle du temps : autant de bougies que la largeur en contient
        float step = candleDp(s.optString("chartTime", "normal"));
        float plotW = wDp - PAD_X - PAD_R, plotH = hDp - 2 * PAD_Y;
        int n = Math.max(1, Math.min(total, (int) (plotW / step) + 1));

        // Échelle des valeurs : fixe, ou ajustée à la hauteur (« auto »)
        String vs = s.optString("chartValue", "normal");
        double perDp = v[total - 1] * pctPer100dp(tf) / 100 / 100 * valueFactor(vs);
        double[] r = range(v, n);
        if (!"auto".equals(vs)) {
            int min = (int) Math.min(n, MIN_CANDLES);
            while (n > min && (r[1] - r[0]) / perDp > plotH) r = range(v, --n); // on cache les plus anciennes
        }
        double unit = "auto".equals(vs) || (r[1] - r[0]) / perDp > plotH ? Math.max((r[1] - r[0]) / plotH, 1e-9) : perDp;
        double mid = (r[0] + r[1]) / 2, lo = mid - plotH / 2 * unit, hi = mid + plotH / 2 * unit;

        float[] xs = new float[n], ys = new float[n];
        for (int i = 0; i < n; i++) {
            xs[i] = (PAD_X + plotW - (n - 1 - i) * step) * scale;
            ys[i] = y(v[total - n + i], mid, unit, hDp, scale);
        }

        // Grille légère : lignes de prix rondes et repères de temps (heure, jour, mois…)
        if (s.optBoolean("chartGrid", true)) {
            Paint g = new Paint();
            g.setColor(0x0FFFFFFF);
            g.setStrokeWidth(Math.max(1, scale * 0.7f));
            double gs = nice(GRID_STEP * unit);
            for (double p = Math.ceil(lo / gs) * gs; p <= hi; p += gs) {
                float yy = y(p, mid, unit, hDp, scale);
                c.drawLine(0, yy, wDp * scale, yy, g);
            }
            if (times != null && times.length() == total) {
                long prevB = bucket(times.optLong(total - n), tf);
                for (int i = 1; i < n; i++) {
                    long b = bucket(times.optLong(total - n + i), tf);
                    if (b != prevB) c.drawLine(xs[i], 0, xs[i], hDp * scale, g);
                    prevB = b;
                }
            }
        }

        // Clôture précédente en pointillés
        if (s.optBoolean("chartPrev", true) && !Double.isNaN(prev) && prev >= lo && prev <= hi) {
            Paint dash = new Paint(Paint.ANTI_ALIAS_FLAG);
            dash.setStyle(Paint.Style.STROKE);
            dash.setStrokeWidth(scale);
            dash.setColor(0xFF33333A);
            dash.setPathEffect(new DashPathEffect(new float[]{4 * scale, 4 * scale}, 0));
            float yy = y(prev, mid, unit, hDp, scale);
            c.drawLine(0, yy, wDp * scale, yy, dash);
        }

        Path line = new Path();
        line.moveTo(xs[0], ys[0]);
        for (int i = 1; i < n; i++) line.lineTo(xs[i], ys[i]);
        int rgb = color & 0x00FFFFFF;
        if (s.optBoolean("chartFill", true)) {
            Path area = new Path(line);
            area.lineTo(xs[n - 1], hDp * scale);
            area.lineTo(xs[0], hDp * scale);
            area.close();
            Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
            fill.setShader(new LinearGradient(0, 0, 0, hDp * scale, 0x40000000 | rgb, rgb, Shader.TileMode.CLAMP));
            c.drawPath(area, fill);
        }
        Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        stroke.setStyle(Paint.Style.STROKE);
        stroke.setStrokeWidth(1.2f * scale);
        stroke.setStrokeJoin(Paint.Join.ROUND);
        stroke.setStrokeCap(Paint.Cap.ROUND);
        stroke.setColor(color);
        c.drawPath(line, stroke);
        Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);
        dot.setColor(color);
        c.drawCircle(xs[n - 1], ys[n - 1], 1.6f * scale, dot); // point rond du prix actuel
        return bmp;
    }

    private static float y(double value, double mid, double unit, float hDp, float scale) {
        return (float) ((hDp / 2 - (value - mid) / unit) * scale);
    }

    /** Plus bas et plus haut des n dernières valeurs. */
    private static double[] range(double[] v, int n) {
        double lo = Double.MAX_VALUE, hi = -Double.MAX_VALUE;
        for (int i = v.length - n; i < v.length; i++) { lo = Math.min(lo, v[i]); hi = Math.max(hi, v[i]); }
        return new double[]{lo, hi};
    }

    /** Pas « rond » (1, 2, 2,5 ou 5 × 10^k) le plus proche au-dessus de x. */
    private static double nice(double x) {
        double p = Math.pow(10, Math.floor(Math.log10(x))), f = x / p;
        return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
    }

    /** Période (heure locale) d'une bougie : une ligne verticale marque chaque changement de période. */
    private static long bucket(long epochSec, String tf) {
        long ms = epochSec * 1000L;
        long local = (ms + TimeZone.getDefault().getOffset(ms)) / 1000L;
        switch (tf) {
            case "1m": return local / 900;      // 15 min
            case "5m": return local / 3600;     // 1 h
            case "15m": return local / 14400;   // 4 h
            case "30m": return local / 21600;   // 6 h
            case "1h": return local / 86400;    // 1 jour
            default:
                Calendar cal = Calendar.getInstance();
                cal.setTimeInMillis(ms);
                int month = cal.get(Calendar.YEAR) * 12 + cal.get(Calendar.MONTH);
                return "1d".equals(tf) ? month : month / 3; // mois, ou trimestre en hebdomadaire
        }
    }
}
