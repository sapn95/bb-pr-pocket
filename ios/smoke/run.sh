#!/bin/bash
# Opens the app in an iPhone simulator against the stand-in server and takes pictures.
set -euo pipefail
phone=$1
cd "$(dirname "$0")"
mkdir -p out
app=io.github.sapn95.pocket
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=127.0.0.1" \
  -addext "subjectAltName=IP:127.0.0.1" -addext "extendedKeyUsage=serverAuth" \
  -keyout out/key.pem -out out/cert.pem 2>/dev/null
node ../../android/smoke/server.mjs out/key.pem out/cert.pem > out/server.log 2>&1 &
trap 'kill %1' EXIT

xcrun simctl bootstatus "$phone" -b
xcrun simctl keychain "$phone" add-root-cert out/cert.pem
xcrun simctl ui "$phone" appearance dark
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
