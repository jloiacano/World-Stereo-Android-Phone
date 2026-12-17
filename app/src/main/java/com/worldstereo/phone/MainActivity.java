package com.worldstereo.phone;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;


public class MainActivity extends Activity {

    private WebView webView;

    // "Turn off" on the playback notification.
    private final BroadcastReceiver powerOffReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (webView != null) {
                webView.evaluateJavascript("window.tvPowerOff && window.tvPowerOff()", null);
            }
        }
    };

    // Audio focus is deliberately not requested here. The WebView requests
    // and manages audio focus itself when the <audio> element plays. A second
    // focus request from the app made Android hand focus back and forth
    // between the two, and the app's AUDIOFOCUS_LOSS handler then switched the
    // radio off the moment the stream started.

    private final ExecutorService netExecutor = Executors.newCachedThreadPool();

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // The phone's volume buttons set media volume.
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        askForNotificationPermission();

        IntentFilter powerOff = new IntentFilter(PlaybackService.ACTION_POWER_OFF);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(powerOffReceiver, powerOff, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(powerOffReceiver, powerOff);
        }

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#15171c"));
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        webView.requestFocus();

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setAllowFileAccess(true);
        ws.setAllowFileAccessFromFileURLs(true);
        ws.setAllowUniversalAccessFromFileURLs(true);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(true);
        ws.setSupportZoom(false);

        webView.addJavascriptInterface(new TvBridge(), "AndroidTV");
        webView.setWebViewClient(new WebViewClient());
        webView.setWebChromeClient(new WebChromeClient());

        setContentView(webView);
        hideSystemBars();

        webView.loadUrl("file:///android_asset/index.html");
    }

    // Android 13+ hides the "now playing" notification unless the user allows
    // notifications. Without it there is no quick way back to the radio or to
    // turn it off from the notification shade.
    private void askForNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            hideSystemBars();
        }
    }

    private void hideSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            );
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int keyCode = event.getKeyCode();

        // Volume & mute buttons keep their normal system behaviour
        if (keyCode == KeyEvent.KEYCODE_VOLUME_UP
                || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN
                || keyCode == KeyEvent.KEYCODE_VOLUME_MUTE) {
            return super.dispatchKeyEvent(event);
        }

        // Route remote navigation, media, channel, number, and Back keys to JS handler
        if (webView != null) {
            String keyName = mapKeyCodeToJs(keyCode);
            // Only Back and media buttons (e.g. headphones) go to the page. Enter, arrows and digits are left alone so typing in the
            // station editor works normally.
            if (keyName != null && !isPhoneKey(keyName)) {
                keyName = null;
            }
            if (keyName != null) {
                if (event.getAction() == KeyEvent.ACTION_DOWN) {
                    int repeat = event.getRepeatCount();
                    webView.evaluateJavascript(
                            "window.tvHandleKey && window.tvHandleKey('" + keyName + "', 'down', " + repeat + ")",
                            null
                    );
                } else if (event.getAction() == KeyEvent.ACTION_UP) {
                    webView.evaluateJavascript(
                            "window.tvHandleKey && window.tvHandleKey('" + keyName + "', 'up', 0)",
                            null
                    );
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private static boolean isPhoneKey(String keyName) {
        switch (keyName) {
            case "Back":
            case "PlayPause":
            case "Stop":
            case "Next":
            case "Prev":
                return true;
            default:
                return false;
        }
    }

    private String mapKeyCodeToJs(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_UP:
                return "ArrowUp";
            case KeyEvent.KEYCODE_DPAD_DOWN:
                return "ArrowDown";
            case KeyEvent.KEYCODE_DPAD_LEFT:
                return "ArrowLeft";
            case KeyEvent.KEYCODE_DPAD_RIGHT:
                return "ArrowRight";
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
                return "Enter";
            case KeyEvent.KEYCODE_BACK:
            case KeyEvent.KEYCODE_ESCAPE:
                return "Back";
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
            case KeyEvent.KEYCODE_MEDIA_PLAY:
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
                return "PlayPause";
            case KeyEvent.KEYCODE_MEDIA_STOP:
                return "Stop";
            case KeyEvent.KEYCODE_MEDIA_NEXT:
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
            case KeyEvent.KEYCODE_CHANNEL_UP:
                return "Next";
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
            case KeyEvent.KEYCODE_MEDIA_REWIND:
            case KeyEvent.KEYCODE_CHANNEL_DOWN:
                return "Prev";
            case KeyEvent.KEYCODE_1:
            case KeyEvent.KEYCODE_NUMPAD_1:
                return "1";
            case KeyEvent.KEYCODE_2:
            case KeyEvent.KEYCODE_NUMPAD_2:
                return "2";
            case KeyEvent.KEYCODE_3:
            case KeyEvent.KEYCODE_NUMPAD_3:
                return "3";
            case KeyEvent.KEYCODE_4:
            case KeyEvent.KEYCODE_NUMPAD_4:
                return "4";
            case KeyEvent.KEYCODE_5:
            case KeyEvent.KEYCODE_NUMPAD_5:
                return "5";
            case KeyEvent.KEYCODE_6:
            case KeyEvent.KEYCODE_NUMPAD_6:
                return "6";
            default:
                return null;
        }
    }

    private void startPlaybackService(String stationLabel) {
        Intent svc = new Intent(this, PlaybackService.class);
        svc.setAction(PlaybackService.ACTION_START);
        svc.putExtra(PlaybackService.EXTRA_STATION, stationLabel);
        startForegroundService(svc);
    }

    private void stopPlaybackService() {
        Intent svc = new Intent(this, PlaybackService.class);
        svc.setAction(PlaybackService.ACTION_STOP);
        startService(svc);
    }

    @Override
    protected void onPause() {
        super.onPause();
        // Deliberately do NOT call webView.onPause() so radio continues under screensaver / Home
    }

    @Override
    protected void onDestroy() {
        try {
            unregisterReceiver(powerOffReceiver);
        } catch (IllegalArgumentException ignored) {
        }
        stopPlaybackService();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    public class TvBridge {
        @JavascriptInterface
        public void setPlaybackActive(boolean active, String stationLabel) {
            runOnUiThread(() -> {
                if (active) {
                    startPlaybackService(stationLabel);
                } else {
                    stopPlaybackService();
                }
            });
        }

        @JavascriptInterface
        public void fetchText(String reqId, String urlStr) {
            netExecutor.execute(() -> {
                String result = "";
                HttpURLConnection conn = null;
                try {
                    URL url = new URL(urlStr);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(true);
                    conn.setConnectTimeout(8000);
                    conn.setReadTimeout(8000);
                    conn.setRequestProperty("User-Agent", "WorldStereo/1.0");
                    if (conn.getResponseCode() == 200) {
                        BufferedReader br = new BufferedReader(
                                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8));
                        StringBuilder sb = new StringBuilder();
                        String line;
                        while ((line = br.readLine()) != null) {
                            sb.append(line).append('\n');
                        }
                        br.close();
                        result = sb.toString();
                    }
                } catch (Exception ignored) {
                } finally {
                    if (conn != null) conn.disconnect();
                }
                final String payload = result;
                runOnUiThread(() -> {
                    if (webView != null) {
                        String escaped = org.json.JSONObject.quote(payload);
                        webView.evaluateJavascript(
                                "window.tvOnNetResult && window.tvOnNetResult('" + reqId + "', " + escaped + ");",
                                null);
                    }
                });
            });
        }

        @JavascriptInterface
        public void fetchIcyTitle(String reqId, String urlStr) {
            netExecutor.execute(() -> {
                String title = "";
                HttpURLConnection conn = null;
                try {
                    URL url = new URL(urlStr);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(true);
                    conn.setConnectTimeout(8000);
                    conn.setReadTimeout(8000);
                    conn.setRequestProperty("Icy-MetaData", "1");
                    conn.setRequestProperty("User-Agent", "WorldStereo/1.0");
                    if (conn.getResponseCode() == 200) {
                        int metaInt = conn.getHeaderFieldInt("icy-metaint", 0);
                        InputStream is = conn.getInputStream();
                        if (metaInt > 0) {
                            int toSkip = metaInt;
                            while (toSkip > 0) {
                                long skipped = is.skip(toSkip);
                                if (skipped <= 0) {
                                    if (is.read() < 0) break;
                                    skipped = 1;
                                }
                                toSkip -= skipped;
                            }
                            int lenByte = is.read();
                            if (lenByte > 0) {
                                int metaLen = lenByte * 16;
                                byte[] buf = new byte[metaLen];
                                int read = 0;
                                while (read < metaLen) {
                                    int r = is.read(buf, read, metaLen - read);
                                    if (r < 0) break;
                                    read += r;
                                }
                                String meta = new String(buf, 0, read, StandardCharsets.UTF_8);
                                int a = meta.indexOf("StreamTitle='");
                                if (a >= 0) {
                                    int b = meta.indexOf("';", a + 13);
                                    if (b > a + 13) {
                                        title = meta.substring(a + 13, b);
                                    }
                                }
                            }
                        }
                        is.close();
                    }
                } catch (Exception ignored) {
                } finally {
                    if (conn != null) conn.disconnect();
                }
                final String payload = title;
                runOnUiThread(() -> {
                    if (webView != null) {
                        String escaped = org.json.JSONObject.quote(payload);
                        webView.evaluateJavascript(
                                "window.tvOnNetResult && window.tvOnNetResult('" + reqId + "', " + escaped + ");",
                                null);
                    }
                });
            });
        }

        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(() -> {
                stopPlaybackService();
                finishAndRemoveTask();
            });
        }
    }
}
