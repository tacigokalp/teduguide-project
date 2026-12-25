package tr.edu.tedu.guide.livetest;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.location.LocationManager;
import android.net.wifi.ScanResult;
import android.net.wifi.WifiManager;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.security.MessageDigest;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * Live test of the WiFi position (ground floor of D block). This class only scans; the k-NN, the
 * map and the route are in assets/index.html. Same scan rules as collector/WifiScanner.kt.
 * Access-point addresses are hashed before they reach the page.
 */
public class MainActivity extends Activity implements SensorEventListener {
    private static final String FINE = "android.permission.ACCESS_FINE_LOCATION";
    private static final String COARSE = "android.permission.ACCESS_COARSE_LOCATION";
    private static final String SALT = "tedu-guide-d0:";
    private WebView web;
    private volatile boolean visible;
    private volatile boolean live;
    private Thread worker;
    private SensorManager sensors;
    // step counter: a peak of the acceleration, then back down, at least 0.3 s apart
    private double gravity = 9.81, smooth;
    private boolean armed = true;
    private long lastStep;
    private int row;
    private float azimuth = Float.NaN;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        sensors = (SensorManager) getSystemService(SENSOR_SERVICE);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setBackgroundColor(0xFF080B12);
        web.addJavascriptInterface(new Bridge(), "TG");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }

    @Override protected void onResume() { super.onResume(); visible = true; startWorker(); listen(); }
    @Override protected void onPause() { visible = false; stopWorker(); sensors.unregisterListener(this); super.onPause(); }
    @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) { startWorker(); }

    private void listen() {
        sensors.unregisterListener(this);
        if (!visible || !live) return;
        Sensor acc = sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER), rot = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (acc != null) sensors.registerListener(this, acc, SensorManager.SENSOR_DELAY_GAME);
        if (rot != null) sensors.registerListener(this, rot, SensorManager.SENSOR_DELAY_UI);
    }

    @Override public void onAccuracyChanged(Sensor s, int a) { }

    @Override public void onSensorChanged(SensorEvent e) {
        if (e.sensor.getType() == Sensor.TYPE_ROTATION_VECTOR) {
            float[] m = new float[9], o = new float[3];
            SensorManager.getRotationMatrixFromVector(m, e.values);
            SensorManager.getOrientation(m, o);
            azimuth = (float) Math.toDegrees(o[0]);
            return;
        }
        double a = Math.sqrt(e.values[0] * e.values[0] + e.values[1] * e.values[1] + e.values[2] * e.values[2]);
        gravity += 0.02 * (a - gravity);
        smooth += 0.25 * (a - gravity - smooth);
        long now = SystemClock.elapsedRealtime();
        if (smooth < 0.2) armed = true;
        if (armed && smooth > 0.9 && now - lastStep > 300) {
            armed = false;
            row = now - lastStep < 1500 ? row + 1 : 1; // one lone bump is not walking
            lastStep = now;
            if (row >= 2 && !Float.isNaN(azimuth)) js("onStep(" + azimuth + "," + (row == 2 ? 2 : 1) + ")");
        }
    }

    private synchronized void startWorker() {
        if (!visible || !live || (worker != null && worker.isAlive())) return;
        worker = new Thread(new Runnable() { @Override public void run() { loop(); } }, "wifi-scan");
        worker.start();
    }

    private synchronized void stopWorker() {
        if (worker != null) worker.interrupt();
        worker = null;
    }

    private void loop() {
        final Context app = getApplicationContext();
        final WifiManager wifi = (WifiManager) app.getSystemService(Context.WIFI_SERVICE);
        long newest = -1; // microseconds since boot, like ScanResult.timestamp
        Thread me = Thread.currentThread();
        try {
            while (visible && live && !me.isInterrupted()) {
                if (checkSelfPermission(FINE) != PackageManager.PERMISSION_GRANTED) { status("permission"); Thread.sleep(1500); continue; }
                if (!wifi.isWifiEnabled()) { status("wifi"); Thread.sleep(1500); continue; }
                if (!locationOn()) { status("location"); Thread.sleep(1500); continue; }
                long began = SystemClock.elapsedRealtime();
                List<ScanResult> found;
                try { found = scan(app, wifi); } catch (SecurityException e) { status("permission"); Thread.sleep(1500); continue; }
                long top = newest;
                if (found != null) for (ScanResult r : found) top = Math.max(top, r.timestamp);
                // Android may refuse, or hand back the old list: that is not a new scan.
                if (found == null || top <= newest || top < began * 1000) { status("throttled"); Thread.sleep(3000); continue; }
                newest = top;
                StringBuilder json = new StringBuilder("[");
                for (ScanResult r : found) {
                    if (r.BSSID == null || r.timestamp < (began - 5000) * 1000) continue; // heard at an earlier place
                    if (json.length() > 1) json.append(',');
                    json.append("[\"").append(hash(r.BSSID)).append("\",").append(r.level).append(']');
                }
                js("onScan(" + json.append(']') + "," + (SystemClock.elapsedRealtime() - began) + ")");
            }
        } catch (InterruptedException stop) {
            // the app went to the background
        }
    }

    @SuppressWarnings("deprecation")
    private static List<ScanResult> scan(Context app, WifiManager wifi) throws InterruptedException {
        final CountDownLatch done = new CountDownLatch(1);
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) { done.countDown(); }
        };
        app.registerReceiver(receiver, new IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION));
        try {
            if (!wifi.startScan()) return null;
            done.await(12, TimeUnit.SECONDS);
            return wifi.getScanResults();
        } finally {
            app.unregisterReceiver(receiver);
        }
    }

    private boolean locationOn() {
        LocationManager m = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        return m.isProviderEnabled(LocationManager.GPS_PROVIDER) || m.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
    }

    static String hash(String bssid) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest((SALT + bssid.trim().toUpperCase(Locale.ROOT)).getBytes("UTF-8"));
            StringBuilder s = new StringBuilder();
            for (int i = 0; i < 5; i++) s.append(String.format(Locale.ROOT, "%02x", d[i] & 0xFF));
            return s.toString();
        } catch (Exception e) { throw new IllegalStateException(e); }
    }

    private void status(String what) { js("onStatus('" + what + "')"); }

    private void js(final String code) {
        runOnUiThread(new Runnable() { @Override public void run() { if (visible) web.evaluateJavascript(code, null); } });
    }

    private class Bridge {
        /** The page switches live scanning on or off. */
        @JavascriptInterface public void setLive(final boolean on) {
            runOnUiThread(new Runnable() { @Override public void run() {
                live = on;
                listen();
                if (!on) { stopWorker(); return; }
                if (checkSelfPermission(FINE) != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[] {FINE, COARSE}, 1);
                startWorker();
            } });
        }
        /** Opens Android's share sheet with the test results; the person chooses where they go. */
        @JavascriptInterface public void share(final String text) {
            runOnUiThread(new Runnable() { @Override public void run() {
                startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null));
            } });
        }
    }
}
