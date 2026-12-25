#!/bin/sh
# Packages the test app without Gradle (Ubuntu: apt install aapt apksigner zipalign dalvik-exchange libandroid-23-java openjdk-21-jdk).
# First: python test-app/build.py <repo folder> <survey CSV folder>.
# Then:  KEYSTORE=/path/outside/the/repo.keystore KEYSTORE_PASS=... sh test-app/build_apk.sh
# Put this app into the real Android project with Gradle later.
set -e
: "${KEYSTORE:?set KEYSTORE to your signing key}" "${KEYSTORE_PASS:?set KEYSTORE_PASS}"
cd "$(dirname "$0")"
J=/usr/lib/android-sdk/platforms/android-23/android.jar
mkdir -p build/c
javac -nowarn -source 8 -target 8 -bootclasspath $J -d build/c src/tr/edu/tedu/guide/livetest/*.java
dalvik-exchange --dex --min-sdk-version=26 --output=build/classes.dex build/c
aapt package -f -M AndroidManifest.xml -S res -A assets -I $J -0 arsc -F build/u.apk
(cd build && aapt add u.apk classes.dex)
zipalign -f -p 4 build/u.apk build/a.apk
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYSTORE_PASS --min-sdk-version 26 --out build/TEDU_Guide_test.apk build/a.apk
