#!/bin/bash
# Makes a throwaway certificate and lets the debug build, and only that, trust it.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p smoke/out app/src/debug/res/raw app/src/debug/res/xml
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=10.0.2.2" \
  -addext "subjectAltName=IP:10.0.2.2" -keyout smoke/out/key.pem -out smoke/out/cert.pem 2>/dev/null
cp smoke/out/cert.pem app/src/debug/res/raw/smoke.pem
cat > app/src/debug/res/xml/smoke.xml <<'XML'
<network-security-config>
  <base-config><trust-anchors><certificates src="@raw/smoke" /></trust-anchors></base-config>
</network-security-config>
XML
cat > app/src/debug/AndroidManifest.xml <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application android:networkSecurityConfig="@xml/smoke" />
</manifest>
XML
