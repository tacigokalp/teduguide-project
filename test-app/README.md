# Test app: live WiFi position in D block

A small Android app used on campus to try the position method on floors -1, 0 and 1: WiFi scan,
Gaussian-process map, steps and compass (particle filter), route across floors, and a log of checks.
It is separate from the main app and serves as the demo backup.

| File | What it is |
|---|---|
| `src/.../MainActivity.java` | WiFi scan, step counter, compass. Hashes access-point addresses before the page sees them. |
| `template.html` | Map, position on 1 m cells, `Tracker` (particle filter), route, Turkish/English screen |
| `positioning.py` | The method in plain Python; `build.py` uses it |
| `build.py` | Puts the radio map and the floor plans into the page |
| `build_apk.sh` | Packages the APK without Gradle (Ubuntu) |

## Not in this repository

The survey CSVs, the signing key and everything built from the CSVs (`assets/`, `web.html`, the APK).
The repository is public and the CSVs hold real access-point addresses. Ask the team for the CSVs.

## Build

Needs Python with `numpy` and `Pillow`. From the repository root:

```sh
python test-app/build.py . <folder with the three survey CSVs>
```

The CSV file names are listed in `positioning.py` (`FILES`). They need the `x`, `y` columns filled in,
in the same metre coordinates as `data/seed/d_block.json`.

Then package on Ubuntu with your own signing key (see the top of `build_apk.sh` for the packages):

```sh
KEYSTORE=<key outside the repo> KEYSTORE_PASS=<password> sh test-app/build_apk.sh
```

On the phone, "Wi-Fi scan throttling" must be off in Developer options. The app has no INTERNET
permission.

## Limits

- The accuracy figures of the method are in `docs/positioning-eval.md`; they are for recorded scans.
- No claim is made for walking accuracy: it was only simulated.
- The position method is also in `backend/app/positioning/` and `frontend/src/services/positioning/`;
  the copy here is what the test app was built with.
