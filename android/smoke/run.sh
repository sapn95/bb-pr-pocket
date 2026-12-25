#!/bin/bash
# Runs on the emulator: opens the app and takes pictures while scrolling.
set -euo pipefail
cd "$(dirname "$0")"
app=io.github.sapn95.pocket
mkdir -p out && : > out/server.log
# For a second server: a certificate that the app was not built to trust.
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=10.0.2.2" \
  -addext "subjectAltName=IP:10.0.2.2" -keyout out/other-key.pem -out out/other-cert.pem 2>/dev/null
node server.mjs out/key.pem out/cert.pem >> out/server.log 2>&1 &
node server.mjs out/other-key.pem out/other-cert.pem 8444 > out/other.log 2>&1 &
trap 'kill %1 %2; adb logcat -d > out/logcat.txt' EXIT
shot() { sleep "$1"; adb exec-out screencap -p > "out/$2.png"; }
adb shell cmd uimode night yes
adb install -r ../app/build/outputs/apk/debug/app-debug.apk
adb shell "run-as $app mkdir -p shared_prefs"
echo '<map><string name="server">https://10.0.2.2:8443</string></map>' |
  adb shell "run-as $app sh -c 'cat > shared_prefs/pocket.xml'"
adb shell am start -W -n "$app/.MainActivity"
shot 2 1-start
# The network of a fresh emulator comes late. The app has to notice by itself.
wait_for() {
  for _ in $(seq 60); do grep -q "$1" out/server.log && return; sleep 1; done
  echo "The app never asked for $1"
  return 1
}
wait_for 'dashboard/pull-requests'
# Another text size makes Android rebuild the app. The page from before has to end with it.
adb shell settings put system font_scale 1.1
wait_for '/commits/stats/'
shot 6 2-settled
read -r width height < <(adb shell wm size | sed -E 's/.*: ([0-9]+)x([0-9]+).*/\1 \2/')
swipe() { adb shell input swipe $((width / 2)) $((height * 7 / 10)) $((width / 2)) $((height * 3 / 10)) 200; }
swipe; shot 0 3-scrolling
swipe; swipe; shot 3 4-scrolled
adb shell input tap $((width / 2)) $((height * 94 / 100)); shot 4 5-repositories
swipe; shot 3 6-repositories-scrolled
asked=$(grep -c 'dashboard/pull-requests' out/server.log)
rebuilt=$(adb logcat -b events -d | grep -c 'wm_relaunch.*pocket' || true)
logins=$(grep -c 'GET /login' out/server.log || true)
echo "The list was asked for $asked times, Android rebuilt the app $rebuilt times, $logins sign-ins"
[ "$rebuilt" -ge 1 ]
# Two pages at the same time would both sign in.
[ "$logins" -eq 1 ]
# Once without a session, once after signing in, and once per rebuild. More means the app
# restarts itself.
[ "$asked" -le $((2 + rebuilt)) ]
# Build states are only asked for once the list has arrived, so signing in worked.
grep -q '/commits/stats/' out/server.log

# Two accounts on the same server. The first one is the account from above.
logins() { grep -c 'GET /login' out/server.log || true; }
stops() { adb logcat -b events -d | grep -c 'wm_on_stop_called.*pocket' || true; }
stop_app() {
  # Leaving the app writes the cookies down. A hard stop alone would lose the latest ones.
  before=$(stops)
  adb shell input keyevent KEYCODE_HOME
  for _ in $(seq 30); do [ "$(stops)" -gt "$before" ] && break; sleep 1; done
  [ "$(stops)" -gt "$before" ]
  sleep 1
  adb shell am force-stop "$app"
}
start_app() {
  : > out/server.log
  adb shell am start -W -n "$app/.MainActivity"
  wait_for '/commits/stats/'
}
open_account() {
  stop_app
  adb shell "run-as $app sh -c 'cat > shared_prefs/pocket.xml'" <<XML
<map><string name="current">$1</string><string name="accounts">default&#9;https://10.0.2.2:8443&#9;First
second&#9;https://10.0.2.2:8443&#9;Second</string></map>
XML
  start_app
}
# Taps what carries this text or description.
tap() {
  for _ in $(seq 10); do
    adb exec-out uiautomator dump /dev/tty > out/screen.txt 2>/dev/null || true
    at=$(python3 - "$1" <<'PY'
import re, sys
nodes = re.findall(r"<node [^>]*>", open("out/screen.txt", encoding="utf-8").read())
for node in nodes:
    names = re.findall(r'(?:text|content-desc)="([^"]*)"', node)
    if any(name.split("&#10;")[0].lower() == sys.argv[1].lower() for name in names):
        a, b, c, d = map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', node).groups())
        print((a + c) // 2, (b + d) // 2)
        break
PY
)
    # shellcheck disable=SC2086 # two numbers
    [ -n "$at" ] && adb shell input tap $at && return
    sleep 1
  done
  echo "Nothing on the screen is called $1"
  return 1
}
open_account second
# It has a session of its own, so it had to sign in.
[ "$(logins)" -eq 1 ]
shot 3 7-second-account
# WebView keeps the second session in a folder of its own.
adb shell "run-as $app ls app_webview"
open_account default
# The first one is still signed in.
[ "$(logins)" -eq 0 ]
sleep 3
tap Accounts; shot 2 8-accounts
: > out/server.log
tap Second; wait_for '/commits/stats/'
# Changing by hand keeps the session as well.
[ "$(logins)" -eq 0 ]
sleep 3
tap Accounts; tap 'Edit Second'; shot 2 9-edit
tap Delete; shot 2 10-delete
: > out/server.log
tap Delete
# The first account takes over, still signed in.
wait_for '/commits/stats/'
[ "$(logins)" -eq 0 ]
adb shell "run-as $app cat shared_prefs/pocket.xml" > out/after-delete.txt
grep -q First out/after-delete.txt
[ "$(grep -c Second out/after-delete.txt || true)" -eq 0 ]
# Nothing of the deleted session is left: the same account, put back, has to sign in.
stop_app
start_app
open_account second
[ "$(logins)" -eq 1 ]
# Signing out ends the session and asks for a new one.
sleep 3
tap Accounts; tap 'Edit Second'
: > out/server.log
tap 'Sign out'
wait_for '/commits/stats/'
[ "$(logins)" -eq 1 ]

# A server whose certificate the phone does not trust. The app answers for its own page itself,
# so the first request that fails is one of the interface, and the app has to say why.
shows() {
  for _ in $(seq 10); do
    adb exec-out uiautomator dump /dev/tty > out/screen.txt 2>/dev/null || true
    grep -qF "$1" out/screen.txt && return
    sleep 1
  done
  echo "::error::The screen never said: $1"
  return 1
}
stop_app
adb shell "run-as $app sh -c 'cat > shared_prefs/pocket.xml'" <<XML
<map><string name="current">default</string><string name="accounts">default&#9;https://10.0.2.2:8444&#9;First</string></map>
XML
adb shell am start -W -n "$app/.MainActivity"
shows 'The phone does not trust the certificate of this server.'
shot 0 11-certificate
# OK leaves the page where it is. The interface asks again every few seconds, and closed once, the
# message has to stay away.
tap OK
sleep 15
shows 'No connection to the server.'
adb shell dumpsys package com.google.android.webview | sed -n '/versionName/p'
