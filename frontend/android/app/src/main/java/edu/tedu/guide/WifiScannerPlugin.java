package edu.tedu.guide;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.wifi.ScanResult;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;

/**
 * C-13: one WiFi scan for the positioning on the phone. The web app (WifiScannerBridge.ts) asks,
 * this class only listens; nothing is stored or sent from here.
 *
 * The radio map holds the real access-point ids of the building, so it is not in Git and not on
 * the public server: it is put into the demo APK as assets/radio-map.json before building.
 *
 * checkPermissions() / requestPermissions() come from Capacitor, using the alias below.
 */
@CapacitorPlugin(
    name = "WifiScanner",
    permissions = @Permission(
        alias = "location",
        strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }
    )
)
public class WifiScannerPlugin extends Plugin {

    private static final String MAP_ASSET = "radio-map.json";
    private static final long WAIT_MS = 12000;

    /** {json: "..."} with the radio map, or {} if this APK was built without one. */
    @PluginMethod
    public void radioMap(PluginCall call) {
        JSObject out = new JSObject();
        try (InputStream in = getContext().getAssets().open(MAP_ASSET)) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int n = in.read(buffer); n > 0; n = in.read(buffer)) bytes.write(buffer, 0, n);
            out.put("json", bytes.toString("UTF-8"));
        } catch (IOException missing) {
            // no map in this build: the app uses QR or manual positioning
        }
        call.resolve(out);
    }

    /** {results: [{bssid, rssi}]}. The list is empty when Android refused to scan again so soon. */
    @PluginMethod
    public void scan(final PluginCall call) {
        final Context app = getContext().getApplicationContext();
        final WifiManager wifi = (WifiManager) app.getSystemService(Context.WIFI_SERVICE);
        if (wifi == null || !wifi.isWifiEnabled()) {
            call.reject("WiFi is off");
            return;
        }
        final long began = SystemClock.elapsedRealtime();
        final Handler main = new Handler(Looper.getMainLooper());
        final boolean[] done = { false };
        final BroadcastReceiver[] receiver = new BroadcastReceiver[1];
        final Runnable finish = new Runnable() {
            @Override
            public void run() {
                if (done[0]) return;
                done[0] = true;
                main.removeCallbacks(this);
                app.unregisterReceiver(receiver[0]);
                answer(call, wifi, began);
            }
        };
        receiver[0] = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                finish.run();
            }
        };
        main.post(new Runnable() {
            @Override
            @SuppressWarnings("deprecation")
            public void run() {
                app.registerReceiver(receiver[0], new IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION));
                if (wifi.startScan()) main.postDelayed(finish, WAIT_MS);
                else finish.run(); // throttled: only old results, which answer() drops
            }
        });
    }

    private static void answer(PluginCall call, WifiManager wifi, long began) {
        JSArray results = new JSArray();
        try {
            for (ScanResult r : wifi.getScanResults()) {
                // timestamp: microseconds since boot. Older ones were heard at an earlier place.
                if (r.BSSID == null || r.timestamp < (began - 5000) * 1000) continue;
                JSObject one = new JSObject();
                one.put("bssid", r.BSSID);
                one.put("rssi", r.level);
                results.put(one);
            }
        } catch (SecurityException denied) {
            call.reject("Location permission is missing");
            return;
        }
        JSObject out = new JSObject();
        out.put("results", results);
        call.resolve(out);
    }
}
