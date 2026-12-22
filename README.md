# BB PR Pocket

A small phone client for Bitbucket Data Center, for Android and iOS. It shows
your pull requests with their diffs, and lets you look through repositories,
branches and files and search the code. Dark mode follows the phone.

You can approve a pull request, take that back, or mark it as needing work. If
the build is not green, the app asks first. If somebody has pushed since you
opened the pull request, the server refuses. You cannot comment or merge yet.

This is an independent project, not affiliated with or endorsed by Atlassian.
Bitbucket is a trademark of Atlassian.

## How it works

There is no backend and no access token. You sign in on your server's own pages
in a WebView, the way you always do, single sign-on included. The interface then
calls the REST API with the session you just opened. Sign-in pages are left alone.

On Android the app answers for the page `<your server>/dashboard?pocket` itself,
so Bitbucket's own dashboard is not loaded. On iOS it replaces the dashboard.

Both apps run the same script. All of the interface is in `ui/`; `android/`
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
- Stuck on a sign-in page? Go back on Android, or shake the iPhone, to enter
  another server.
- Passkeys and security keys may not work in a WebView. Other ways to sign in do.
- Code search needs the search server that comes with Bitbucket.
- Written against the REST API of Bitbucket Data Center 9.4.

## Install

Android: install [Obtainium](https://github.com/ImranR98/Obtainium) and add
`https://github.com/sapn95/bb-pr-pocket`. It installs the signed APK from the
latest release and tells you about updates. You can also download the APK from
the [releases](https://github.com/sapn95/bb-pr-pocket/releases) yourself.

The `ci` workflow also keeps a debug APK for every run. It is signed with a
different key, so remove it before you install a release.

For iOS, build it with Xcode and your own signing team:

```sh
cd ui && npm ci && npm run build
cd ../ios && brew install xcodegen && xcodegen generate
open BBPRPocket.xcodeproj
```

## Releases

A tag such as `v0.2.0` on `main` builds a signed APK and puts it on a GitHub
release. The setup is in [docs/release.md](docs/release.md). What the app does
with data is in [PRIVACY.md](PRIVACY.md).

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
