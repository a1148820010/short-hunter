package com.shorthunter.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

final class RiskNotifications {
    private static final String CHANNEL = "market-risk";
    private static final long COOLDOWN_MS = 30 * 60_000L;

    private RiskNotifications() {}

    static boolean allowed(Context context) {
        if (Build.VERSION.SDK_INT >= 33
                && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
        return channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    static synchronized boolean show(Context context, String code, String rule, String text) {
        if (!code.matches("(00|30|60|68)\\d{4}") || !allowed(context)) return false;
        String key = code + ":" + rule;
        SharedPreferences previous = context.getSharedPreferences("risk_cooldown", Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        long last = previous.getLong(key, 0L);
        if (now >= last && now - last < COOLDOWN_MS) return false;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        Notification.Builder notification;
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(new NotificationChannel(CHANNEL, "股票风险提醒", NotificationManager.IMPORTANCE_DEFAULT));
            notification = new Notification.Builder(context, CHANNEL);
        } else {
            notification = new Notification.Builder(context).setDefaults(Notification.DEFAULT_SOUND);
        }
        PendingIntent launch = PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            manager.notify(code, 1, notification.setSmallIcon(android.R.drawable.ic_dialog_alert)
                    .setContentTitle("超短猎手 · " + code).setContentText(text)
                    .setStyle(new Notification.BigTextStyle().bigText(text))
                    .setVisibility(Notification.VISIBILITY_PRIVATE)
                    .setContentIntent(launch).setAutoCancel(true).build());
            SharedPreferences.Editor editor = previous.edit();
            for (java.util.Map.Entry<String, ?> entry : previous.getAll().entrySet()) {
                if (entry.getValue() instanceof Long && now - (Long) entry.getValue() > 86_400_000L) {
                    editor.remove(entry.getKey());
                }
            }
            editor.putLong(key, now).apply();
            return true;
        } catch (SecurityException ignored) {
            return false;
        }
    }
}
