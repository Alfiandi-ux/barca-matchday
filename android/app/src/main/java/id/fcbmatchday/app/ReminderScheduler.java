package id.fcbmatchday.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import java.util.Map;

/**
 * Penjadwal notifikasi lokal untuk pengingat laga.
 *
 * Alarm disimpan juga di SharedPreferences supaya bisa dipasang ulang
 * setelah perangkat reboot.
 */
final class ReminderScheduler {

    static final String CHANNEL_ID = "fcb_matchday_reminders";
    static final String EXTRA_ID = "reminder_id";
    static final String EXTRA_TITLE = "reminder_title";
    static final String EXTRA_BODY = "reminder_body";

    private static final String PREFS = "fcb_matchday_reminders";
    private static final String AT_PREFIX = "at:";
    private static final String TITLE_PREFIX = "title:";
    private static final String BODY_PREFIX = "body:";

    private ReminderScheduler() {
    }

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Pengingat laga",
                NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Notifikasi 30 menit sebelum kick-off FC Barcelona.");
        channel.enableVibration(true);
        manager.createNotificationChannel(channel);
    }

    static void schedule(Context context, String id, String title, String body, long triggerAt) {
        if (id == null || id.isEmpty()) return;
        long when = Math.max(System.currentTimeMillis() + 5000L, triggerAt);

        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        prefs.edit()
                .putLong(AT_PREFIX + id, when)
                .putString(TITLE_PREFIX + id, title)
                .putString(BODY_PREFIX + id, body)
                .apply();

        AlarmManager manager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (manager == null) return;
        PendingIntent pending = pendingIntent(context, id, title, body, PendingIntent.FLAG_UPDATE_CURRENT);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !manager.canScheduleExactAlarms()) {
            manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pending);
        } else {
            manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, pending);
        }
    }

    static void cancel(Context context, String id) {
        if (id == null || id.isEmpty()) return;

        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        prefs.edit()
                .remove(AT_PREFIX + id)
                .remove(TITLE_PREFIX + id)
                .remove(BODY_PREFIX + id)
                .apply();

        AlarmManager manager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (manager == null) return;
        PendingIntent pending = pendingIntent(context, id, "", "", PendingIntent.FLAG_NO_CREATE);
        if (pending != null) {
            manager.cancel(pending);
            pending.cancel();
        }
    }

    static void rescheduleAll(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        Map<String, ?> values = prefs.getAll();
        long now = System.currentTimeMillis();

        for (String key : values.keySet()) {
            if (!key.startsWith(AT_PREFIX)) continue;
            String id = key.substring(AT_PREFIX.length());
            Object raw = values.get(key);
            long at = raw instanceof Long ? (Long) raw : 0L;
            if (at <= now) {
                cancel(context, id);
                continue;
            }
            String title = prefs.getString(TITLE_PREFIX + id, "Pengingat laga FC Barcelona");
            String body = prefs.getString(BODY_PREFIX + id, "Laga segera dimulai.");
            schedule(context, id, title, body, at);
        }
    }

    private static PendingIntent pendingIntent(Context context, String id, String title, String body, int flags) {
        Intent intent = new Intent(context, ReminderReceiver.class)
                .putExtra(EXTRA_ID, id)
                .putExtra(EXTRA_TITLE, title)
                .putExtra(EXTRA_BODY, body);
        int requestCode = id.hashCode();
        return PendingIntent.getBroadcast(
                context,
                requestCode,
                intent,
                flags | PendingIntent.FLAG_IMMUTABLE
        );
    }
}
