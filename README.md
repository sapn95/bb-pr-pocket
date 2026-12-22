# Bitbucket Pocket

A small phone client for Bitbucket Data Center, for Android and iOS. It shows
your pull requests with their diffs, and lets you look through repositories,
branches and files and search the code. Dark mode follows the phone.

You can approve a pull request, take that back, or mark it as needing work. If
the build is not green, the app asks first. If somebody has pushed since you
opened the pull request, the server refuses. You cannot comment or merge yet.

This is an independent project and has nothing to do with Atlassian.

## How it works

There is no backend and no access token. The app opens `<your server>/dashboard`
in a WebView, and you sign in the way you always do, single sign-on included.
Then it replaces that one page with its own interface, which calls the REST API
with the session you just opened. Sign-in pages are left alone.

Both apps inject the same script. All of the interface is in `ui/`; `android/`
and `ios/` only hold the WebView, the question for the server address and the
error dialogs.

The session stays in the WebView of the app. The app talks to your server and
to the pages your server sends you to for signing in, and to nothing else. Images
in descriptions and comments are therefore shown as their alternative text, and
links to other sites open in the phone's browser.

## Limits

- The server needs https with a certificate that the phone trusts.
- Some companies do not allow signing in from a WebView, or only on managed
  phones. In that case the app cannot help.
- Passkeys and security keys may not work in a WebView. Other ways to sign in do.
- Code search needs the search server that comes with Bitbucket.
- Written against the REST API of Bitbucket Data Center 9.4.

## Install

There is no release yet. The `ci` workflow keeps a debug APK for every run as
the artifact `bitbucket-pocket-android-debug`. Each run signs with a new key, so
remove the old app before you install the next one. A debug build is for trying
things out: anyone with a cable and your unlocked phone can inspect it.

For iOS, build it with Xcode and your own signing team:

```sh
cd ui && npm ci && npm run build
cd ../ios && brew install xcodegen && xcodegen generate
open BitbucketPocket.xcodeproj
```

## Releases

A tag such as `v0.2.0` on `main` runs the `release android` workflow. It builds
a signed APK for the GitHub release and an app bundle for Google Play. The setup
is in [store/android/README.md](store/android/README.md). What the app does with
data is in [PRIVACY.md](PRIVACY.md).

## Development

```sh
cd ui
npm ci
npx playwright install chromium webkit
npm run gate
```

`npm run gate` checks the format, runs the unit tests, builds `ui/dist/pocket.js`
and runs the app against a stand-in server in Chromium and WebKit, the engines
behind the two WebViews.

The Android app needs a JDK 21 and the Android SDK:

```sh
cd android && ./gradlew lintDebug testDebugUnitTest assembleDebug
```

## License

MIT
