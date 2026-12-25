# Development

## How it works

There is no backend and no access token. You sign in on your server's own pages
in a WebView. The interface then calls the REST API with that session. Sign-in
pages are left alone.

- `ui/` holds the whole interface. Both apps run the same script.
- `android/` and `ios/` hold the WebView, the accounts and the error dialogs. The
  interface opens the accounts with a link to `pocket://accounts`.

Each account has its own cookies and storage: a WebView profile on Android, a
`WKWebsiteDataStore` on iOS. The account from before there were several keeps
the default one. Neither system deletes a store that is in use, so the app
clears it at once and removes what is left after the next start.

On Android the app answers for the page `<your server>/dashboard?pocket` itself,
so Bitbucket's own dashboard is not loaded. On iOS it replaces the dashboard.

Images in descriptions and comments are not loaded, because that would tell
their server who reads them. Links to other sites open in the phone's browser.

The app is written against the REST API of Bitbucket Data Center 9.4.

## Interface

Every block of commands on this page starts in the root of the repository.

```sh
cd ui
npm ci
npx playwright install chromium webkit
npm run gate
```

`npm run gate` checks the format, runs the unit tests, builds `ui/dist/pocket.js`
and tests the interface against a stand-in server in Chromium and WebKit, the
engines behind the two WebViews. Both apps need `ui/dist/pocket.js`, so run it
or `npm run build` first.

## Demo server

`ui/demo/` holds a small stand-in for Bitbucket with invented people,
repositories and pull requests. It answers what the app asks for and nothing
more.

```sh
cd ui
npm run build
DEMO_PASSWORD=choose-something-long npm run demo
```

Then open <http://localhost:8080> and sign in as `demo` with that password. The
interface runs right there in the browser. Never commit the password of a demo
that others can reach. The apps only take an https address, so put a proxy in front to use
the demo from a phone, and start it with `PUBLIC_HTTPS=1`. The demo speaks plain
http and listens on this computer only. If the proxy runs somewhere else, name
the address to listen on in `LISTEN_HOST`.

The server keeps nothing. What someone approves or merges is in that person's
own signed cookie and gone after a day. A new password ends all sessions. The tests in `ui/test/demo.spec.mjs` run the
interface against it.

A tag such as `demo-v1.0.0` builds `ui/demo/Dockerfile` and pushes it as
`ghcr.io/sapn95/bb-pr-pocket-demo:1.0.0`. The image speaks http on port 8080, on
every IPv4 address of its container (`LISTEN_HOST=0.0.0.0`), and
expects a proxy with https in front and `DEMO_PASSWORD` in its environment.
If the proxy always sets a header with the address of the visitor, name it in
`ADDRESS_HEADER`; wrong passwords are then counted per visitor.

## Android

You need a JDK 21 and the Android SDK.

```sh
cd android && ./gradlew lintDebug testDebugUnitTest assembleDebug
```

CI also opens the app on an emulator and takes pictures while it scrolls. The
scripts are in `android/smoke/`. Every CI run keeps a debug APK. It is signed
with a different key, so remove it before you install a release.

## iOS

You need Xcode, [Homebrew](https://brew.sh) and, for a real iPhone, an Apple ID.
With a free one the app stops after seven days and has to be installed again.

```sh
cd ui && npm ci && npm run build
cd ../ios && brew install xcodegen && xcodegen generate
open BBPRPocket.xcodeproj
```

Choose a simulator and press **Run**. For an iPhone, first choose your team
under **Signing & Capabilities**.
