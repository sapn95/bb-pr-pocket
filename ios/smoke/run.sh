#!/bin/bash
# Opens the app in an iPhone simulator against the stand-in server and takes pictures.
set -euo pipefail
phone=$1
cd "$(dirname "$0")"
mkdir -p out && : > out/server.log
app=io.github.sapn95.pocket
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=127.0.0.1" \
  -addext "subjectAltName=IP:127.0.0.1" -addext "extendedKeyUsage=serverAuth" \
  -keyout out/key.pem -out out/cert.pem 2>/dev/null
node ../../android/smoke/server.mjs out/key.pem out/cert.pem >> out/server.log 2>&1 &
# After a failure, what the app was doing says more than a blank picture.
finish() {
  code=$?
  if [ "$code" -ne 0 ]; then
    pid=$(pgrep -f 'BBPRPocket.app/BBPRPocket' | head -1 || true)
    [ -z "$pid" ] || sample "$pid" 2 -file out/sample.log >/dev/null 2>&1 || true
    xcrun simctl spawn "$phone" log show --last 3m \
      --predicate 'process == "BBPRPocket" OR process CONTAINS "WebKit"' > out/device.log 2>&1 || true
  fi
  kill %1
  exit "$code"
}
trap finish EXIT

xcrun simctl bootstatus "$phone" -b
xcrun simctl keychain "$phone" add-root-cert out/cert.pem
xcrun simctl ui "$phone" appearance dark
# Settings live in two places: what the app saved itself, and what a run of this script wrote.
xcrun simctl uninstall "$phone" "$app"
xcrun simctl spawn "$phone" defaults delete "$app" 2>/dev/null || true
xcrun simctl install "$phone" "$(find ../DerivedData/Build/Products -name '*.app' -type d | head -1)"
xcrun simctl spawn "$phone" defaults write "$app" server https://127.0.0.1:8443
curl --silent --show-error --output /dev/null --retry 20 --retry-delay 1 --retry-connrefused \
  --cacert out/cert.pem https://127.0.0.1:8443/
xcrun simctl launch "$phone" "$app"
sleep 3
xcrun simctl io "$phone" screenshot out/1-start.png
for _ in $(seq 30); do grep -q '/commits/stats/' out/server.log && break; sleep 2; done
sleep 5
xcrun simctl io "$phone" screenshot out/2-settled.png
sleep 20
xcrun simctl io "$phone" screenshot out/3-later.png

cat out/server.log
# Build states are only asked for once the list has arrived, so signing in worked.
grep -q '/commits/stats/' out/server.log
# Once without a session and once after signing in. More means the app restarts itself.
[ "$(grep -c 'dashboard/pull-requests' out/server.log)" -le 3 ]

# Two accounts on the same server. The first one is the account from above.
first=00000000-0000-0000-0000-000000000001
second=00000000-0000-0000-0000-000000000002
open_account() {
  xcrun simctl terminate "$phone" "$app"
  xcrun simctl spawn "$phone" defaults write "$app" accounts -string \
    "[$(printf '{"id":"%s","name":"%s","server":"https://127.0.0.1:8443"},' \
      $first First $second Second | sed 's/,$//')]"
  xcrun simctl spawn "$phone" defaults write "$app" current -string "$1"
  : > out/server.log
  xcrun simctl launch "$phone" "$app"
  for _ in $(seq 30); do grep -q '/commits/stats/' out/server.log && break; sleep 2; done
  grep -q '/commits/stats/' out/server.log
}
open_account $second
xcrun simctl io "$phone" screenshot out/4-second-account.png
# It has a session of its own, so it had to sign in.
grep -q 'GET /login' out/server.log
sleep 5
open_account $first
# The first one is still signed in.
[ "$(grep -c 'GET /login' out/server.log || true)" -eq 0 ]
