# TEDU WiFi Collector (C-05)

A tiny Android app for the WiFi survey (backlog C-05, S-05, S-06). You type the **point label**, pick the
**floor** with + / −, press **ÖLÇ**, and the phone saves ten fresh WiFi scans. Nothing leaves the phone.

It is a plain Android app (Kotlin, one screen, no libraries). The same scan code can later move into a
Capacitor plug-in for the main app (S-14); we do not need Capacitor to collect data.

## Build and install
Android Studio: **File > Open > the `collector` folder**, wait for the sync, press Run with the phone
plugged in (USB debugging on). Command line (needs JDK 17+ and the Android SDK):

```
cd collector
gradle :app:testDebugUnitTest      # the 8 unit tests
gradle :app:assembleDebug          # app/build/outputs/apk/debug/app-debug.apk
```
(`gradle-wrapper.properties` pins Gradle 9.1.0; Android Studio downloads it by itself.)

## Phone settings (once)
1. **Location ON** (quick settings). Android hides WiFi results without it. The app does not use GPS.
2. **Developer options > "Wi-Fi scan throttling" OFF** (Turkish Samsung: "Kablosuz ağ taramasını
   sınırlandır" > kapat). Android allows only 4 scans per 2 minutes otherwise; the app then keeps
   saying "Telefon yeni sonuç vermedi". Needed on every phone used for the survey.
3. Allow the permission dialogs (Location, Nearby WiFi devices).

## At each point
1. Type the label **as on the plan**, e.g. `D0-C1`. Labels are the nodes and rooms of
   `data/seed/fake_d_block.json` plus corridor points every 3 m. Print the list with
   `python ../tools/check_survey.py --list-points` (from `backend/`) and mark them on the floor plan.
2. Pick the floor with + / − (0 = ground, -1 = basement). Hold the phone at hand height. Press **ÖLÇ**.
3. Turn around and press **ÖLÇ** again with the same label (your body blocks the signal).
4. Wrong label? **Son noktayı sil** removes the rows of the last saved point.
   If the label was already measured, the green box adds a note ("ℹ D0-C2 was measured before, now 20 scans in total").
   It only warns: measuring the same point twice (e.g. turning around) is fine, but a wrong label at another spot is not.

The screen has a **TR | EN** switch (top right); the app starts in the phone's language.
Delete asks "Are you sure?" first.

A point is saved only when all ten scans were new. The app checks this itself: Android may hand back
a stored list instead of scanning, and ten copies of one scan would be worthless.

**Stay in the app while it measures** (about 1 minute; the screen stays on by itself). If you leave the app,
Android slows the scans down and the point may take much longer or fail. Nothing half-finished is ever saved.
**Test data:** the file survives app updates. Before the real survey, clear it (Settings > Apps > TEDU WiFi
Collector > Storage > Clear data, or uninstall) so test points do not end up in the survey.

## Get the data to the computer
**Dosyayı kaydet** writes `tedu_survey_<time>.csv` into the phone's Download folder. Copy it by
USB or share it. Then, from `backend/`:

```
python ../tools/check_survey.py phone_a.csv phone_b.csv --out ../data/fingerprints/survey_d0.csv
```

The tool adds `x` and `y` from the seed and checks what S-05 asks: at least 10 scans per point, no
unknown labels, the right floor, no copied scans, no broken values. Exit code 1 means fix something.

## What is stored
`point_label,floor,x,y,ts,device,bssid,ssid,rssi,freq`: one row per access point per scan. `x`,`y` are
empty on the phone (the tool fills them). The network name (`ssid`) is **never saved**:
a name can be a person's phone hotspot, and the model only needs `bssid` and `rssi`. No other data.
The file lives in the app's private storage until you export it; uninstalling the app deletes it.
