# App privacy answers and review notes

## App privacy

Answer: **Data Not Collected**.

Apple counts data as collected when the developer or a partner can access it for
longer than it takes to serve the request
([definition](https://developer.apple.com/app-store/app-privacy-details/)).
The app has no backend, no third-party SDK and no analytics. It talks to the
server the user typed in and to its sign-in pages. Server addresses and sessions
stay on the phone.

- Tracking: no
- Privacy manifest: `ios/Sources/PrivacyInfo.xcprivacy`
- Export compliance: `ITSAppUsesNonExemptEncryption` is false, because the app
  only uses the https of the system

Check these again before you add a library or a service.

## Age rating

Every answer is "none" or "no", which gives 4+. One of them is a judgement:
"Unrestricted web access" is no, because the app is not made for browsing. It has
no address bar, and links in its interface open in the browser. But a sign-in
page may lead to any https address, and such a link opens inside the app. If Apple
sees that differently, the answer is yes, and the rating goes up
([definitions](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/)).

## Sign-in information

The user is `demo`. The password is a secret of the demo server. It belongs in
App Store Connect only, never in this repository. If it changes on the server,
change it in App Store Connect too.

## Notes for the reviewer

```text
BB PR Pocket is an independent client for Bitbucket Data Center, a server that companies host themselves. For the review we run a public demo server with invented data. It imitates the parts of Bitbucket the app uses; it is not a real Bitbucket.

1. Open the app, enter this server address and tap Save: https://bb-demo.sapn.ch
2. Sign in with the user name and password from the sign-in information of this review.
3. The list shows open pull requests. Open one to read the changes. The bar at the bottom approves it, marks it as needing work, merges it or goes on to the next one.
4. The person at the top right opens the accounts. There you can add a second account, switch, sign out and read the privacy policy.

What you change is kept only in your own session. Nothing on the server is changed.

About the design (4.2): the app does not show the website of the server. Its interface is part of the app and is made for a phone. It gets the data from the REST API of the server and builds its own lists, diffs, search and review buttons. It is drawn in a web view, because people sign in on the pages of their own server, often with single sign-on. Those sign-in pages are the only pages of the server you see. The accounts are native screens, and each account has its own separate session.

About the name (5.2): the app is not made or endorsed by Atlassian. The name, the icon and the screenshots use no Atlassian name or logo. The description names Bitbucket Data Center only to say which servers the app works with. People use their own account on their own server, with the rights that server gives them.

About sign-in (4.8): the app has no accounts of its own. It is a client for a server the user already has an account on.

There is no backend of ours, no analytics and no tracking. Source code: https://github.com/sapn95/bb-pr-pocket
```
