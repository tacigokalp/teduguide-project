# Android app (B-15)

The Android app is the **same React frontend** wrapped by [Capacitor 6](https://capacitorjs.com/).
It exists because only a native app can read WiFi signal strengths (Project.md §8).
The website keeps working as before; nothing changes for browser users.

## Get the APK without Android Studio
1. Open the repository's **Actions** tab → workflow **Android APK** → the latest green run.
2. Download the artifact **tedu-guide-debug-apk** and unzip it.
3. Copy `app-debug.apk` to an Android phone, open it and allow "Install unknown apps".

The workflow runs on every change under `frontend/` and can also be started by hand (**Run workflow**).

## Which data the APK uses
| Repository variable `VITE_API_URL` | APK uses |
|---|---|
| not set (today) | the built-in test data (same as `npm run build:mock`) |
| `https://<backend>/api/v1` | the real backend (Area A). The backend must allow the origin `https://localhost` (CORS), because that is the page's address inside the app. |

`VITE_LIVE_ENDPOINTS` works the same way as on the website (hybrid mode).

## Build it yourself (optional)
Needs Node 22, JDK 17 and the Android SDK (Android Studio installs both).
```bash
cd frontend
npm ci
npm run build:android          # or build:android:live with VITE_API_URL set
cd android && ./gradlew assembleDebug   # APK: android/app/build/outputs/apk/debug/app-debug.apk
# or: npx cap open android   (opens Android Studio; Run ▶ with a phone connected by USB)
```

## For Area C: adding the WifiScanner plugin (C9 / C12)
The web side is ready: `frontend/src/services/positioning/WifiScannerBridge.ts`.
It turns WiFi positioning on only when **all** of these hold: the app runs on Android, a native plugin named
**`WifiScanner`** is registered, the user gave consent, and location permission is granted.
Otherwise the app falls back to QR / manual positioning, so the APK works before the plugin exists.

Contract the Kotlin plugin should follow:
```
@CapacitorPlugin(name = "WifiScanner", permissions = [Permission(alias = "location", strings = [ACCESS_FINE_LOCATION])])
scan()               -> { results: [ { bssid: "aa:bb:cc:dd:ee:ff", rssi: -61, ssid?: "...", frequency?: 2412 } ] }
checkPermissions()   -> { location: "granted" | "denied" | "prompt" }   (Capacitor provides these from the annotation)
requestPermissions() -> same
```
- Put the plugin class in `frontend/android/app/src/main/java/edu/tedu/guide/` and register it in
  `MainActivity.java` with `registerPlugin(WifiScannerPlugin.class);` **before** `super.onCreate(...)`.
- The permissions (`ACCESS_FINE_LOCATION`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_STATE`, `NEARBY_WIFI_DEVICES`)
  are already in `AndroidManifest.xml`.
- The bridge drops SSIDs and malformed BSSIDs before anything is sent to `/position` (KVKK, NFR-06).
- An empty scan (Android throttles to 4 scans / 2 min) is skipped, not treated as an error.
  On collection phones, turn off **Developer options → Wi-Fi scan throttling**.

## Known limits
- Voice input uses the browser's speech recognition, which Android's WebView does not provide;
  in the app the microphone button falls back to typing. Voice output (read-aloud) works.
- iOS is not supported for WiFi scanning (Apple does not allow it), so there is no iOS build.
