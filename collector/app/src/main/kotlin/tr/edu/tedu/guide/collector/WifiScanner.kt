package tr.edu.tedu.guide.collector

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.wifi.ScanResult
import android.net.wifi.WifiManager
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Asks the phone for one WiFi scan and waits for the answer. Call it from a background thread. */
class WifiScanner(context: Context) {
    private val app = context.applicationContext
    private val wifi = app.getSystemService(Context.WIFI_SERVICE) as WifiManager

    val isWifiOn: Boolean get() = wifi.isWifiEnabled

    /** What the phone remembers from earlier scans (may be empty or stale). */
    @Suppress("MissingPermission")
    fun cached(): List<ScanResult> = wifi.scanResults.orEmpty()

    /**
     * Starts a scan and returns the list when the phone says it is ready.
     * Returns null when Android refuses the scan: it allows only 4 scans per 2 minutes in
     * the foreground unless "Wi-Fi scan throttling" is switched off in Developer options.
     */
    @Suppress("DEPRECATION", "MissingPermission")
    fun scanOnce(timeoutMs: Long = 12_000): List<ScanResult>? {
        val done = CountDownLatch(1)
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) = done.countDown()
        }
        app.registerReceiver(receiver, IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION))
        try {
            if (!wifi.startScan()) return null
            done.await(timeoutMs, TimeUnit.MILLISECONDS)
            return wifi.scanResults.orEmpty()
        } finally {
            app.unregisterReceiver(receiver)
        }
    }
}
