#!/bin/bash
# Runs on the emulator: opens the app and takes pictures while scrolling.
set -euo pipefail
cd "$(dirname "$0")"
app=io.github.sapn95.pocket
node server.mjs out/key.pem out/cert.pem > out/server.log 2>&1 &
trap 'kill %1; adb logcat -d > out/logcat.txt' EXIT
shot() { sleep "$1"; adb exec-out screencap -p > "out/$2.png"; }
adb shell cmd uimode night yes
adb install -r ../app/build/outputs/apk/debug/app-debug.apk
adb shell "run-as $app mkdir -p shared_prefs"
echo '<map><string name="server">https://10.0.2.2:8443</string></map>' |
  adb shell "run-as $app sh -c 'cat > shared_prefs/pocket.xml'"
adb shell am start -W -n "$app/.MainActivity"
shot 2 1-start
# The network of a fresh emulator comes late. The app has to notice by itself.
for _ in $(seq 30); do grep -q 'dashboard/pull-requests' out/server.log && break; sleep 2; done
shot 6 2-settled
read -r width height < <(adb shell wm size | sed -E 's/.*: ([0-9]+)x([0-9]+).*/\1 \2/')
swipe() { adb shell input swipe $((width / 2)) $((height * 7 / 10)) $((width / 2)) $((height * 3 / 10)) 200; }
swipe; shot 0 3-scrolling
swipe; swipe; shot 3 4-scrolled
adb shell input tap $((width / 2)) $((height * 94 / 100)); shot 4 5-repositories
swipe; shot 3 6-repositories-scrolled
asked=$(grep -c 'dashboard/pull-requests' out/server.log)
echo "The list was asked for $asked times"
# Once without a session and once after signing in. More means the app restarts itself.
[ "$asked" -le 3 ]
# Build states are only asked for once the list has arrived, so signing in worked.
grep -q '/commits/stats/' out/server.log
adb shell dumpsys package com.google.android.webview | sed -n '/versionName/p'
