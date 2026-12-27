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
| `https://<backend>/api/v1` | hybrid, like the website: the endpoints in `VITE_LIVE_ENDPOINTS` (e.g. `health,search,query,route,nav-graph`) come from the real backend (Area A), the rest (position, admin) from the built-in test data, because the backend has no `/position`. The workflow sets `VITE_USE_MOCK=1` for this. The backend must allow the origin `https://localhost` (CORS), because that is the page's address inside the app. |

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

## Demo APK with live WiFi positioning (C-13)
The GitHub Actions APK has **no WiFi map**, so it starts from QR / manual positioning. The map holds
real access point addresses: build the demo APK on a team laptop, do not commit the map and do not
share the APK file.

1. Copy the map made by `tools/train_positioning.py` (the **GP** one) to
   `frontend/android/app/src/main/assets/radio-map.json` (git ignores this file):
   ```powershell
   New-Item -ItemType Directory -Force frontend\android\app\src\main\assets
   Copy-Item data\positioning\out\radio_map_gp.json frontend\android\app\src\main\assets\radio-map.json
   ```
2. Build the APK against the live backend (PowerShell, from the repository root; in Git Bash use
   `export NAME=value` and `./gradlew`):
   ```powershell
   cd frontend
   npm ci
   $env:VITE_API_URL = "https://teduguide-api.onrender.com/api/v1"
   $env:VITE_LIVE_ENDPOINTS = "health,search,query,route,nav-graph"
   $env:VITE_USE_MOCK = "1"
   npm run build:android:live
   cd android
   .\gradlew.bat assembleDebug
   ```
   The APK is `frontend/android/app/build/outputs/apk/debug/app-debug.apk`.
3. The backend's `CORS_ORIGINS` (Render) must contain `https://localhost`, or the app cannot reach it.
4. On the phone: allow location, turn WiFi and location on, and turn off
   **Developer options → Wi-Fi scan throttling**.

## The WifiScanner plugin (C-13)
The plugin is `WifiScannerPlugin.java`; the web side is `frontend/src/services/positioning/`.
The app turns WiFi positioning on only when **all** of these hold: the app runs on Android, a native plugin named
**`WifiScanner`** is registered, the user gave consent, and location permission is granted.
Otherwise the app falls back to QR / manual positioning.

Plugin contract:
```
@CapacitorPlugin(name = "WifiScanner", permissions = [Permission(alias = "location", strings = [ACCESS_FINE_LOCATION])])
scan()               -> { results: [ { bssid: "aa:bb:cc:dd:ee:ff", rssi: -61, ssid?: "...", frequency?: 2412 } ] }
checkPermissions()   -> { location: "granted" | "denied" | "prompt" }   (Capacitor provides these from the annotation)
requestPermissions() -> same
radioMap()           -> { json: "<contents of assets/radio-map.json>" }
```
- The permissions (`ACCESS_FINE_LOCATION`, `ACCESS_WIFI_STATE`, `CHANGE_WIFI_STATE`, `NEARBY_WIFI_DEVICES`)
  are in `AndroidManifest.xml`.
- The position is computed on the phone (`LocalGpEstimator.ts`); the WiFi list is not sent anywhere
  (KVKK, NFR-06).
- An empty scan (Android throttles to 4 scans / 2 min) is skipped, not treated as an error.

## Known limits
- Voice input uses the browser's speech recognition, which Android's WebView does not provide;
  in the app the microphone button falls back to typing. Voice output (read-aloud) works.
- iOS is not supported for WiFi scanning (Apple does not allow it), so there is no iOS build.
