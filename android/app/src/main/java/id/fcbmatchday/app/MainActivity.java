package id.fcbmatchday.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Pembungkus Android untuk FCB Matchday.
 *
 * Antarmuka berasal dari berkas web di assets/www dan dimuat lewat file://.
 * Data live diambil lewat jembatan FCBAndroid.fetchJson(), sedangkan ekspor
 * .ics disimpan lewat MediaStore. Pengingat laga memakai AlarmManager lokal.
 */
public class MainActivity extends Activity {

    private static final String START_URL = "file:///android_asset/www/index.html";
    private static final int REQ_WRITE = 1002;
    private static final int REQ_NOTIFICATIONS = 1003;
    private static final String BG = "#05070f";

    private WebView web;
    private String pendingName;
    private String pendingMime;
    private byte[] pendingData;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.parseColor(BG));
        getWindow().setNavigationBarColor(Color.parseColor(BG));
        ReminderScheduler.ensureChannel(this);

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor(BG));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        web.addJavascriptInterface(new Bridge(), "FCBAndroid");
        web.setWebViewClient(new Client());

        setContentView(web);
        web.loadUrl(START_URL);
    }

    /* ---------------- jembatan JS ---------------- */

    private class Bridge {
        @JavascriptInterface
        public String platform() {
            return "android";
        }

        @JavascriptInterface
        public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "1.0";
            }
        }

        @JavascriptInterface
        public void saveFile(String name, String mime, String base64) {
            byte[] data;
            try {
                data = Base64.decode(base64, Base64.DEFAULT);
            } catch (Exception e) {
                toastOnUi("Gagal menyiapkan berkas");
                return;
            }
            final String safeName = safeFileName(name);
            final String safeMime = (mime == null || mime.isEmpty())
                    ? "application/octet-stream"
                    : mime.split(";")[0];
            final byte[] payload = data;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    saveBytes(safeName, safeMime, payload);
                }
            });
        }

        @JavascriptInterface
        public void toast(String message) {
            toastOnUi(message);
        }

        @JavascriptInterface
        public void scheduleReminder(String id, String title, String body, long triggerAt) {
            ReminderScheduler.schedule(MainActivity.this, id, title, body, triggerAt);
        }

        @JavascriptInterface
        public void cancelReminder(String id) {
            ReminderScheduler.cancel(MainActivity.this, id);
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFICATIONS);
                    } else {
                        toastOnUi("Notifikasi sudah aktif");
                    }
                }
            });
        }

        @JavascriptInterface
        public boolean notificationsEnabled() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                    checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
            NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (manager == null) return true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                return manager.areNotificationsEnabled();
            }
            return true;
        }

        @JavascriptInterface
        public String fetchJson(String url) {
            HttpURLConnection connection = null;
            try {
                URL target = new URL(url);
                connection = (HttpURLConnection) target.openConnection();
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(10000);
                connection.setRequestProperty("Accept", "application/json");
                connection.setRequestProperty("User-Agent", "FCB-Matchday/1.0");
                int status = connection.getResponseCode();
                if (status < 200 || status >= 300) return "";
                InputStream input = connection.getInputStream();
                ByteArrayOutputStream output = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int read;
                while ((read = input.read(buffer)) != -1) {
                    output.write(buffer, 0, read);
                }
                input.close();
                return new String(output.toByteArray(), StandardCharsets.UTF_8);
            } catch (Exception error) {
                return "";
            } finally {
                if (connection != null) connection.disconnect();
            }
        }
    }

    private void toastOnUi(final String message) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show();
            }
        });
    }

    private static String safeFileName(String name) {
        String cleaned = (name == null || name.trim().isEmpty()) ? "fcb-matchday.ics" : name.trim();
        cleaned = cleaned.replaceAll("[\\\\/:*?\"<>|]+", "-");
        return cleaned.length() > 120 ? cleaned.substring(0, 120) : cleaned;
    }

    /* ---------------- penyimpanan berkas ---------------- */

    private void saveBytes(String name, String mime, byte[] data) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                saveWithMediaStore(name, mime, data);
                return;
            }
            if (checkSelfPermission(android.Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                pendingName = name;
                pendingMime = mime;
                pendingData = data;
                requestPermissions(new String[]{android.Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_WRITE);
                return;
            }
            saveLegacy(name, data);
        } catch (Exception e) {
            toastOnUi("Gagal menyimpan: " + e.getMessage());
        }
    }

    @TargetApi(Build.VERSION_CODES.Q)
    private void saveWithMediaStore(String name, String mime, byte[] data) throws IOException {
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/FCB Matchday");
        Uri item = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (item == null) throw new IOException("folder Download tidak tersedia");
        OutputStream out = getContentResolver().openOutputStream(item);
        if (out == null) throw new IOException("berkas tidak bisa dibuka");
        try {
            out.write(data);
            out.flush();
        } finally {
            out.close();
        }
        toastOnUi("Tersimpan di Download/FCB Matchday/" + name);
    }

    private void saveLegacy(String name, byte[] data) throws IOException {
        File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "FCB Matchday");
        if (!dir.exists() && !dir.mkdirs()) throw new IOException("folder Download tidak bisa dibuat");
        File file = uniqueFile(dir, name);
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(data);
        }
        MediaScannerConnection.scanFile(this, new String[]{file.getAbsolutePath()}, null, null);
        toastOnUi("Tersimpan di Download/FCB Matchday/" + file.getName());
    }

    private static File uniqueFile(File dir, String name) {
        File file = new File(dir, name);
        if (!file.exists()) return file;
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        for (int i = 2; i < 1000; i++) {
            File candidate = new File(dir, base + " (" + i + ")" + ext);
            if (!candidate.exists()) return candidate;
        }
        return new File(dir, base + "-" + System.currentTimeMillis() + ext);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_NOTIFICATIONS) {
            boolean allowed = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            toastOnUi(allowed ? "Notifikasi pengingat diaktifkan" : "Izin notifikasi ditolak");
            return;
        }
        if (requestCode != REQ_WRITE) return;
        boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (granted && pendingData != null) {
            try {
                saveLegacy(pendingName, pendingData);
            } catch (Exception e) {
                toastOnUi("Gagal menyimpan: " + e.getMessage());
            }
        } else {
            toastOnUi("Izin penyimpanan ditolak — ekspor dibatalkan");
        }
        pendingName = null;
        pendingMime = null;
        pendingData = null;
    }

    /* ---------------- navigasi ---------------- */

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (uri == null) return false;
            String scheme = uri.getScheme() == null ? "" : uri.getScheme();
            boolean internal = "file".equals(scheme) && "android_asset".equals(uri.getAuthority());
            if (internal) return false;
            if ("http".equals(scheme) || "https".equals(scheme) || "mailto".equals(scheme) || "tel".equals(scheme)) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception e) {
                    toastOnUi("Tautan tidak bisa dibuka");
                }
                return true;
            }
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            super.onReceivedError(view, request, error);
            if (request.isForMainFrame()) {
                view.loadDataWithBaseURL(null,
                        "<html><body style=\"font-family:sans-serif;padding:32px;background:#05070f;color:#f4f6ff\">"
                                + "<h2>Aset aplikasi tidak terbaca</h2>"
                                + "<p>Pasang ulang APK FCB Matchday, lalu buka kembali.</p>"
                                + "</body></html>",
                        "text/html", "utf-8", null);
            }
        }
    }

    @Override
    public void onBackPressed() {
        if (web == null) {
            super.onBackPressed();
            return;
        }
        web.evaluateJavascript(
                "window.androidBack?window.androidBack():'exit'",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        if (value != null && value.contains("handled")) return;
                        if (web != null && web.canGoBack()) web.goBack();
                        else finish();
                    }
                });
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
