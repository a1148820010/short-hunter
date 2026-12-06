package com.shorthunter.app;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Network;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

public class HoldingRiskJob extends JobService {
    static final int JOB_ID = 5210;
    private static final TimeZone SHANGHAI = TimeZone.getTimeZone("Asia/Shanghai");
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private JobParameters active;
    private Future<?> task;

    static SharedPreferences settings(Context context) {
        return context.getSharedPreferences("holding_risk", Context.MODE_PRIVATE);
    }

    static boolean isEnabled(Context context) {
        return context.getSystemService(JobScheduler.class).getPendingJob(JOB_ID) != null;
    }

    static boolean setEnabled(Context context, boolean enabled) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (!enabled) {
            scheduler.cancel(JOB_ID);
            return false;
        }
        if (isEnabled(context)) return true;
        JobInfo job = new JobInfo.Builder(JOB_ID, new ComponentName(context, HoldingRiskJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(15 * 60_000L)
                .setPersisted(true)
                .build();
        return scheduler.schedule(job) == JobScheduler.RESULT_SUCCESS;
    }

    static void updateSnapshot(Context context, String json, double threshold) throws Exception {
        JSONArray input = new JSONArray(json);
        if (input.length() > 30 || !Double.isFinite(threshold) || threshold < 1 || threshold > 30) {
            throw new IllegalArgumentException("监控配置无效");
        }
        JSONArray safe = new JSONArray();
        for (int i = 0; i < input.length(); i++) {
            JSONObject row = input.getJSONObject(i);
            String code = row.getString("code");
            double cost = row.getDouble("cost");
            if (!code.matches("(00|30|60|68)\\d{4}") || !Double.isFinite(cost) || cost <= 0) {
                throw new IllegalArgumentException("持仓格式无效");
            }
            safe.put(new JSONObject().put("code", code).put("cost", cost));
        }
        settings(context).edit().putString("snapshot", new JSONObject().put("holdings", safe)
                .put("threshold", threshold).toString()).apply();
    }

    private static boolean marketSession() {
        Calendar calendar = Calendar.getInstance(SHANGHAI);
        int day = calendar.get(Calendar.DAY_OF_WEEK);
        int min = calendar.get(Calendar.HOUR_OF_DAY) * 60 + calendar.get(Calendar.MINUTE);
        return day != Calendar.SATURDAY && day != Calendar.SUNDAY
                && ((min >= 570 && min < 690) || (min >= 780 && min < 900));
    }

    @Override public boolean onStartJob(JobParameters params) {
        if (!marketSession() || !RiskNotifications.allowed(this)) return false;
        active = params;
        Network network = Build.VERSION.SDK_INT >= 28 ? params.getNetwork() : null;
        task = executor.submit(() -> {
            try { scan(network); }
            finally {
                main.post(() -> {
                    if (active == params) {
                        active = null;
                        task = null;
                        jobFinished(params, false);
                    }
                });
            }
        });
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        active = null;
        if (task != null) task.cancel(true);
        task = null;
        return false;
    }

    @Override public void onDestroy() {
        executor.shutdownNow();
        super.onDestroy();
    }

    private void scan(Network network) {
        SharedPreferences settings = settings(this);
        String snapshot = settings.getString("snapshot", "{}");
        try {
            JSONObject config = new JSONObject(snapshot);
            JSONArray positions = config.optJSONArray("holdings");
            if (positions == null) return;
            double threshold = config.getDouble("threshold");
            for (int i = 0; i < positions.length(); i++) {
                if (Thread.currentThread().isInterrupted() || !marketSession()
                        || !snapshot.equals(settings.getString("snapshot", "{}"))) return;
                JSONObject holding = positions.getJSONObject(i);
                String code = holding.getString("code");
                try {
                    double price = freshPrice(code, network);
                    double cost = holding.getDouble("cost");
                    if (price > 0 && price <= cost * (1 - threshold / 100)
                            && !Thread.currentThread().isInterrupted()
                            && marketSession() && isEnabled(this)
                            && snapshot.equals(settings.getString("snapshot", "{}"))) {
                        RiskNotifications.show(this, code, "holding-loss",
                                "持仓报价达到录入成本下跌阈值 " + threshold + "%（东方财富）");
                    }
                } catch (Exception ignored) { /* A failed symbol must not stop other checks. */ }
            }
        } catch (org.json.JSONException ignored) { /* Wait for the app to sync a readable ledger. */ }
    }

    private double freshPrice(String code, Network network) throws Exception {
        String secid = (code.startsWith("6") ? "1." : "0.") + code;
        String url = "https://push2.eastmoney.com/api/qt/stock/get?fltt=2&fields=f43,f57,f86&secid=" + secid;
        JSONObject data = new JSONObject(MarketHttp.get(url, network)).optJSONObject("data");
        if (data == null || !code.equals(data.optString("f57"))) return 0;
        long age = System.currentTimeMillis() / 1000 - data.optLong("f86", 0);
        double price = data.optDouble("f43", 0);
        return age >= -60 && age <= 120 && Double.isFinite(price) ? price : 0;
    }
}
