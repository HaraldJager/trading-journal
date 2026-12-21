package app.tradingjournal;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;

/** Appli Android : affiche la web-app Trading Journal (GitHub Pages) et lui donne accès au téléphone (pont TJBridge). */
public class MainActivity extends Activity {
    static final String BASE = "https://haraldjager.github.io/trading-journal/";
    private static final String NOTIF = "android.permission.POST_NOTIFICATIONS";
    private static final int FILE_REQUEST = 42;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;

    /** Intention qui ouvre l'appli sur un onglet (#dashboard, #saisie…). */
    static Intent open(Context ctx, String hash) {
        return new Intent(ctx, MainActivity.class).putExtra("hash", hash)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        web.setBackgroundColor(0xFF0A0A0B);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setSupportMultipleWindows(false);
        // Agent de navigateur de bureau : la connexion cTrader via Google le demande dans une WebView
        s.setUserAgentString("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");
        web.addJavascriptInterface(new Bridge(), "TJBridge");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                if (!req.isForMainFrame()) return false;
                Uri uri = req.getUrl();
                if (uri.toString().startsWith(BASE)) return false;
                String host = uri.getHost();
                // Connexion cTrader : reste dans l'appli pour revenir ensuite sur le journal avec le code
                if ("id.ctrader.com".equals(host) || "accounts.google.com".equals(host)) return false;
                if (host != null && host.endsWith("tradingview.com")) MarketWidget.refreshIfStale(getApplicationContext(), 30_000);
                openExternal(uri); // TradingView, broker, articles : appli ou navigateur
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                try {
                    startActivityForResult(params.createIntent(), FILE_REQUEST);
                } catch (Exception e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        if (saved != null) web.restoreState(saved);
        else web.loadUrl(BASE + hashOf(getIntent()));

        // Rappel du vendredi 20 h : autorisation des notifications (Android 13+), puis programmation
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(NOTIF) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{NOTIF}, 77);
        Reminder.schedule(this);
    }

    private static String hashOf(Intent i) {
        String h = i == null ? null : i.getStringExtra("hash");
        return h == null ? "" : h;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String h = hashOf(intent);
        if (!h.isEmpty()) web.evaluateJavascript("location.hash='" + h.replace("'", "") + "'", null);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == FILE_REQUEST && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileCallback = null;
            return;
        }
        super.onActivityResult(request, result, data);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception e) {
            Toast.makeText(this, "Impossible d'ouvrir ce lien", Toast.LENGTH_SHORT).show();
        }
    }

    /** Pont appelé par la web-app (window.TJBridge, voir js/bridge.js). */
    class Bridge {
        /** Résumé et réglages pour les widgets ; retélécharge le cours seulement si la source a changé. */
        @JavascriptInterface
        public void updateWidget(String json) {
            Context app = getApplicationContext();
            boolean marketChanged = !MarketData.key(json).equals(MarketData.key(Store.journalRaw(app)));
            Store.saveJournal(app, json);
            WidgetProvider.refresh(app);
            if (marketChanged) MarketWidget.onSettingsChanged(app);
            else MarketWidget.renderAll(app);
        }

        @JavascriptInterface
        public void clearWidget() {
            Store.clearJournal(getApplicationContext());
            WidgetProvider.refresh(getApplicationContext());
        }

        /** Enregistre une sauvegarde (.json / .csv) dans le dossier Téléchargements. */
        @JavascriptInterface
        public boolean saveFile(String name, String content, String mime) {
            try {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
                cv.put(MediaStore.Downloads.MIME_TYPE, mime);
                cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (uri == null) return false;
                try (OutputStream o = getContentResolver().openOutputStream(uri)) {
                    o.write(content.getBytes(StandardCharsets.UTF_8));
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        /** Échange ou renouvellement du jeton cTrader (l'API n'autorise pas cet appel depuis une page web). */
        @JavascriptInterface
        public String ctraderToken(String query) {
            try {
                HttpURLConnection c = Net.open("https://openapi.ctrader.com/apps/token?" + query, 15000, 20000);
                c.setRequestProperty("Accept", "application/json");
                String body = Net.body(c);
                return body != null ? body : "{\"errorCode\":\"HTTP " + c.getResponseCode() + "\"}";
            } catch (Exception e) {
                return "{\"errorCode\":\"NETWORK\",\"description\":\"Connexion à cTrader impossible\"}";
            }
        }

        /** Numéro de build installé (comparé à la dernière version publiée sur GitHub). */
        @JavascriptInterface
        public int appVersion() { return Updater.currentVersion(MainActivity.this); }

        /** Télécharge le nouvel APK et l'installe par-dessus (données conservées). */
        @JavascriptInterface
        public void installUpdate(String url) {
            if (url == null || !url.startsWith("https://github.com/HaraldJager/trading-journal/")) return;
            Updater.install(MainActivity.this, url);
        }

        /** Ouvre la fenêtre Android de désinstallation de l'appli (après effacement des données). */
        @JavascriptInterface
        public void uninstallApp() {
            runOnUiThread(() -> startActivity(new Intent(Intent.ACTION_DELETE, Uri.parse("package:" + getPackageName()))));
        }
    }
}
