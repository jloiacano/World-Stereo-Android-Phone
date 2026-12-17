package com.worldstereo.phone;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

public class PlaybackService extends Service {
    public static final String CHANNEL_ID = "world_stereo_playback";
    public static final String ACTION_START = "com.worldstereo.phone.START";
    public static final String ACTION_STOP = "com.worldstereo.phone.STOP";
    // Sent by the notification's "Turn off" button; MainActivity switches the radio off.
    public static final String ACTION_POWER_OFF = "com.worldstereo.phone.POWER_OFF";
    public static final String EXTRA_STATION = "station";
    private static final int NOTIF_ID = 101;

    @Override
    public void onCreate() {
        super.onCreate();
        NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "World Stereo Playback",
                NotificationManager.IMPORTANCE_LOW
        );
        ch.setShowBadge(false);
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) {
            nm.createNotificationChannel(ch);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }

        String station = (intent != null && intent.hasExtra(EXTRA_STATION))
                ? intent.getStringExtra(EXTRA_STATION)
                : "World Stereo";

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(
                this, 0, openIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );

        Intent offIntent = new Intent(ACTION_POWER_OFF).setPackage(getPackageName());
        PendingIntent offPi = PendingIntent.getBroadcast(
                this, 1, offIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        Notification.Action offAction = new Notification.Action.Builder(
                null, "Turn off", offPi).build();

        Notification notification = new Notification.Builder(this, CHANNEL_ID)
                .setContentTitle("World Stereo")
                .setContentText(station)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentIntent(pi)
                .addAction(offAction)
                .setOngoing(true)
                .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIF_ID, notification);
        }
        return START_STICKY;
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
