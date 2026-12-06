package com.shorthunter.app;

import android.app.Activity;
import android.app.Instrumentation;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.WebView;

import org.json.JSONObject;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

public class ReleaseSmoke extends Instrumentation {
    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        start();
    }

    @Override public void onStart() {
        Bundle report = new Bundle();
        Activity activity = null;
        int resultCode = Activity.RESULT_CANCELED;
        try {
            Context context = getTargetContext();
            activity = startActivitySync(new Intent(Intent.ACTION_MAIN)
                    .setClassName(context.getPackageName(), "com.shorthunter.app.MainActivity")
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            Activity launched = activity;
            AtomicReference<WebView> view = new AtomicReference<>();
            runOnMainSync(() -> {
                ViewGroup root = launched.findViewById(android.R.id.content);
                view.set((WebView) ((ViewGroup) root.getChildAt(0)).getChildAt(0));
            });
            WebView web = view.get();
            for (int i = 0; i < 40; i++) {
                if ("true".equals(eval(web, "typeof waveToggleBackgroundRisk==='function' && !!NativeMarket.versionName()"))) break;
                Thread.sleep(250);
            }
            require("true".equals(eval(web, "document.getElementById('appVersion').textContent==='v'+NativeMarket.versionName()")),
                    "WebView and native version bridge");
            JSONObject ledger = new JSONObject(eval(web, "(()=>{"
                    + "document.getElementById('workspaceTab').click();waveSection('ledger');"
                    + "const set=(id,val)=>document.getElementById(id).value=val;"
                    + "set('holdCode','000001');set('holdQty','100');set('holdCost','10');waveAddHolding();"
                    + "set('tradeCode','000001');set('tradeQty','100');set('tradePrice','12');"
                    + "set('tradeFee','5');set('tradeDate',shDate(new Date()));window.waveRecordTrade();"
                    + "return JSON.parse(localStorage.getItem('shortHunterLedgerV2'));})()"));
            require(ledger.getJSONArray("journal").length() == 1
                    && ledger.getJSONArray("holdings").getJSONObject(0).getInt("qty") == 200
                    && Math.abs(ledger.getJSONArray("holdings").getJSONObject(0).getDouble("cost") - 11.025) < .0001,
                    "Same-day ledger linkage via WebView");
            require("true".equals(eval(web, "(()=>{const el=id=>document.getElementById(id);"
                    + "el('tradeQty').value=1000;el('tradeSide').value='sell';waveRecordTrade();"
                    + "return JSON.parse(localStorage.getItem('shortHunterLedgerV2')).journal.length===1"
                    + " && el('journalStatus').textContent.includes('卖出数量超过');})()")),
                    "Oversell is rejected atomically");
            require("true".equals(eval(web, "(()=>{waveSection('risk');waveToggleBackgroundRisk();"
                    + "return NativeMarket.backgroundEnabled() && !document.querySelector('[data-page=risk]').hidden;})()")),
                    "Android scheduled background checks");
            require("true".equals(eval(web, "NativeMarket.notifyRisk('000001','holding-loss','Short Hunter smoke')"
                    + " && !NativeMarket.notifyRisk('000001','holding-loss','Short Hunter duplicate')")),
                    "Android posts one notification with a cooldown");
            NotificationManager notifications = context.getSystemService(NotificationManager.class);
            // Posting crosses a Binder boundary and NotificationManager publishes it asynchronously.
            boolean delivered = false;
            for (int attempt = 0; attempt < 50 && !delivered; attempt++) {
                for (android.service.notification.StatusBarNotification alert : notifications.getActiveNotifications()) {
                    if ("000001:holding-loss".equals(alert.getTag())) {
                        delivered = "Short Hunter smoke".contentEquals(
                                alert.getNotification().extras.getCharSequence(android.app.Notification.EXTRA_TEXT, ""));
                        break;
                    }
                }
                if (!delivered) Thread.sleep(100);
            }
            require(delivered, "NotificationManager contains the original alert after the duplicate was suppressed");
            require("true".equals(eval(web, "(()=>{waveToggleBackgroundRisk();return !NativeMarket.backgroundEnabled();})()")),
                    "Android cancels background checks");
            report.putString("stream", "\nPASS: WebView/version, ledger linkage, oversell, job schedule/cancel, notification/cooldown.\n");
            resultCode = Activity.RESULT_OK;
        } catch (Throwable failure) {
            report.putString("stream", "\nFAIL: " + android.util.Log.getStackTraceString(failure));
        } finally {
            if (activity != null) {
                Activity launched = activity;
                runOnMainSync(launched::finish);
            }
            finish(resultCode, report);
        }
    }

    private String eval(WebView web, String script) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        AtomicReference<String> result = new AtomicReference<>();
        runOnMainSync(() -> web.evaluateJavascript(script, value -> {
            result.set(value);
            done.countDown();
        }));
        require(done.await(10, TimeUnit.SECONDS), "WebView evaluation timed out");
        return result.get();
    }

    private static void require(boolean pass, String message) {
        if (!pass) throw new AssertionError(message);
    }
}
