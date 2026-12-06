package com.shorthunter.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;
import android.webkit.WebResourceRequest;
import android.graphics.Insets;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.FrameLayout;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final String HOME = "file:///android_asset/index.html";
    private WebView webView;
    private final ExecutorService executor = Executors.newFixedThreadPool(6);

    @Override public void onCreate(Bundle b) {
        super.onCreate(b);
        webView = new WebView(this);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setAllowContentAccess(false);
        webView.addJavascriptInterface(new MarketBridge(), "NativeMarket");
        webView.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !HOME.equals(request.getUrl().toString());
            }
        });
        webView.setWebChromeClient(new WebChromeClient());
        webView.loadUrl(HOME);
        FrameLayout content = new FrameLayout(this);
        content.addView(webView, new FrameLayout.LayoutParams(-1, -1));
        if (Build.VERSION.SDK_INT >= 35) {
            content.setBackgroundColor(0xfff3f7f6);
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars != null) bars.setSystemBarsAppearance(WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS,
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
            content.setOnApplyWindowInsetsListener((view, windowInsets) -> {
                Insets insets = windowInsets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(content);
    }

    private void evaluate(String script) {
        if (webView != null && !isDestroyed()) webView.evaluateJavascript(script, null);
    }

    private void refreshRiskStatus() {
        evaluate("window.waveNativeStatus?.()");
    }

    @Override protected void onResume() {
        super.onResume();
        refreshRiskStatus();
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        refreshRiskStatus();
    }

    public class MarketBridge {
        @JavascriptInterface public String versionName() { return BuildConfig.VERSION_NAME; }

        @JavascriptInterface public boolean notificationsAllowed() { return RiskNotifications.allowed(MainActivity.this); }

        @JavascriptInterface public void requestNotifications() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 && !getPreferences(MODE_PRIVATE).getBoolean("asked", false)
                        && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    getPreferences(MODE_PRIVATE).edit().putBoolean("asked", true).apply();
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 200);
                } else if (Build.VERSION.SDK_INT >= 26 && !notificationsAllowed()) {
                    startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
                } else refreshRiskStatus();
            });
        }

        @JavascriptInterface public boolean backgroundEnabled() { return HoldingRiskJob.isEnabled(MainActivity.this); }

        @JavascriptInterface public boolean setBackgroundEnabled(boolean enabled) {
            return HoldingRiskJob.setEnabled(MainActivity.this, enabled);
        }

        @JavascriptInterface public boolean syncRiskHoldings(String json, double threshold) {
            try {
                HoldingRiskJob.updateSnapshot(MainActivity.this, json, threshold);
                return true;
            } catch (Exception e) { return false; }
        }

        @JavascriptInterface public boolean notifyRisk(String code, String rule, String message) {
            if (!rule.matches("[a-z0-9-]{1,32}") || message.length() > 160) return false;
            return RiskNotifications.show(MainActivity.this, code, rule, message);
        }

        @JavascriptInterface public void get(final String requestId, final String url) {
            executor.execute(() -> {
                String result;
                try { result = MarketHttp.get(url, null); }
                catch (Exception e) { result = "__ERROR__" + e.getClass().getSimpleName() + ": " + e.getMessage(); }
                final String js = "window.__nativeResult(" + JSONObject.quote(requestId) + "," + JSONObject.quote(result) + ");";
                runOnUiThread(() -> evaluate(js));
            });
        }

        @JavascriptInterface public void post(final String requestId, final String target, final String headersJson, final String body) {
            executor.execute(() -> {
                String result;
                try { result = httpPost(target, headersJson, body); }
                catch (Exception e) { result = "__ERROR__" + e.getClass().getSimpleName() + ": " + e.getMessage(); }
                final String js = "window.__nativeResult(" + JSONObject.quote(requestId) + "," + JSONObject.quote(result) + ");";
                runOnUiThread(() -> evaluate(js));
            });
        }
    }

    private String httpPost(String target, String headersJson, String body) throws Exception {
        URL url = new URL(target);
        if (!"https".equalsIgnoreCase(url.getProtocol())) throw new SecurityException("仅允许HTTPS接口");
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(65000);
        conn.setDoOutput(true);
        conn.setUseCaches(false);
        conn.setInstanceFollowRedirects(false);
        conn.setRequestProperty("User-Agent", "ShortHunter/5.0 Android");
        JSONObject headers = new JSONObject(headersJson);
        java.util.Iterator<String> keys = headers.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            String value = headers.optString(key, "");
            if (!"host".equalsIgnoreCase(key) && !"content-length".equalsIgnoreCase(key)) conn.setRequestProperty(key, value);
        }
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        conn.setFixedLengthStreamingMode(bytes.length);
        try (java.io.OutputStream out = conn.getOutputStream()) { out.write(bytes); }
        int code = conn.getResponseCode();
        InputStream in = code >= 200 && code < 400 ? conn.getInputStream() : conn.getErrorStream();
        if (in == null) { conn.disconnect(); throw new RuntimeException("HTTP " + code); }
        BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder();
        String line;
        while ((line = reader.readLine()) != null) sb.append(line).append('\n');
        reader.close(); conn.disconnect();
        if (sb.length() == 0) throw new RuntimeException("AI服务返回空数据，HTTP " + code);
        if (code < 200 || code >= 400) throw new RuntimeException("AI服务HTTP " + code + ": " + sb.substring(0, Math.min(500, sb.length())));
        return sb.toString();
    }

    @Override protected void onDestroy() {
        executor.shutdownNow();
        if (webView != null) {
            webView.removeJavascriptInterface("NativeMarket");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
