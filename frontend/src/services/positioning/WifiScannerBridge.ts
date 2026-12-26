/**
 * B-15 / C12: the bridge between the web app and Area C's native WiFi plugin.
 *
 * Browsers cannot read WiFi signal strengths (Project.md §8), so WiFi positioning only works
 * inside the Android app (Capacitor). Everything here is safe to import on the website:
 * on the web `isAndroidApp()` is false and `wifiScanner()` returns null, so the app falls back
 * to QR / manual positioning.
 *
 * Contract with the native side (WifiScannerPlugin.java, C-13):
 *   plugin name  "WifiScanner"
 *   scan()                 -> { results: [{ bssid, rssi, ssid?, frequency? }] }
 *   checkPermissions()     -> { location: 'granted' | 'denied' | 'prompt' | ... }
 *   requestPermissions()   -> same shape
 * Permissions are already declared in android/app/src/main/AndroidManifest.xml.
 */
import { Capacitor, registerPlugin, type PermissionState } from '@capacitor/core';

export interface WifiReading {
  bssid: string;
  rssi: number;
  ssid?: string;
  frequency?: number;
}

export interface WifiScannerPlugin {
  scan(): Promise<{ results: WifiReading[] }>;
  checkPermissions?(): Promise<{ location: PermissionState }>;
  requestPermissions?(): Promise<{ location: PermissionState }>;
  /** The radio map packed into this APK, if any (C-13). */
  radioMap?(): Promise<{ json?: string }>;
}

/** Registered lazily by Capacitor; calling it on the web throws "not implemented", which we never do. */
const WifiScanner = registerPlugin<WifiScannerPlugin>('WifiScanner');

/** True only inside the Android APK. */
export function isAndroidApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/** The plugin, or null on the web / if Area C's plugin is not in this APK yet. */
export function wifiScanner(): WifiScannerPlugin | null {
  if (!isAndroidApp()) return null;
  if (!Capacitor.isPluginAvailable('WifiScanner')) return null;
  return WifiScanner;
}

/** Ask for location permission (needed by Android to return scan results). */
export async function ensureWifiPermission(plugin: WifiScannerPlugin): Promise<boolean> {
  if (!plugin.checkPermissions || !plugin.requestPermissions) return true;
  const now = await plugin.checkPermissions();
  if (now.location === 'granted') return true;
  const asked = await plugin.requestPermissions();
  return asked.location === 'granted';
}

/** Keep only well-formed readings and the fields the server needs (no SSIDs leave the phone). */
export function cleanReadings(results: WifiReading[]): { bssid: string; rssi: number }[] {
  return results
    .filter((r) => typeof r.bssid === 'string' && /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(r.bssid) && Number.isFinite(r.rssi))
    .map((r) => ({ bssid: r.bssid.toLowerCase(), rssi: Math.round(r.rssi) }));
}
