# Android releases

## The key, once

Phones only accept an update that is signed with the same key. Keep a backup
outside GitHub: without the key, everybody has to remove the app and install it
again.

```sh
keytool -genkeypair -keystore release.p12 -storetype PKCS12 \
  -alias pocket -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=BB PR Pocket"
```

The GitHub environment `release` accepts only tags `v*` and holds these secrets:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | `release.p12` as base64 |
| `ANDROID_KEYSTORE_PASSWORD` | its password |
| `ANDROID_KEY_ALIAS` | `pocket` |
| `ANDROID_KEY_PASSWORD` | the same password |

## A release

```sh
git tag v0.1.0 origin/main && git push origin v0.1.0
```

The workflow checks that the tag is on `main`, builds and signs the APK, and
adds it to the GitHub release. The version code follows from the version: 1.2.3
is 1002003.
