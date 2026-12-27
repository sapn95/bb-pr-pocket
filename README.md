# BB PR Pocket

Review pull requests from Bitbucket Data Center on your phone.

| To review | Pull request | Changes | Repositories |
| --- | --- | --- | --- |
| ![List of pull requests with their build state](docs/images/inbox.png) | ![Description, files, reviewers and the buttons to approve and merge](docs/images/pull-request.png) | ![Changes in one file](docs/images/diff.png) | ![Recent projects and repositories](docs/images/repositories.png) |

- See what waits for your review, and read the changes.
- See what you have already said, and show only what you have not reviewed yet.
- Approve, take it back, or mark a pull request as needing work.
- Go straight on to the next one with **Next PR**, without going back to the list.
- Merge, or see what still stands in the way.
- Look through repositories, branches and files, and search the code.
- Keep several accounts and change between them with a tap.
- Light and dark mode follow the phone.

You cannot comment yet. Bitbucket Cloud (bitbucket.org) does not work.

## Install on Android

1. Open the [latest release](https://github.com/sapn95/bb-pr-pocket/releases/latest)
   on your phone and tap the file that ends in `.apk`.
2. Open the downloaded file. If Android asks, allow your browser to install apps.
3. Tap **Install**.

**Updates:** with [Obtainium](https://github.com/ImranR98/Obtainium) the app
stays up to date. Tap **Add App** there and enter
`https://github.com/sapn95/bb-pr-pocket`.

You need Android 11 or newer.

## iPhone

There is no download for the iPhone yet. If you have a Mac with Xcode, you can
[build the app yourself](docs/development.md#ios).

## First start

1. Enter the address of your Bitbucket server, for example
   `bitbucket.example.com`.
2. Sign in the way you always do, single sign-on included.
3. Your pull requests appear.

## Several accounts

Tap the person at the top right. There you add an account, switch to another
one, change its name or server, sign out or delete it. Each account has a
sign-in of its own, so two accounts on the same server work too. On Android this
needs a current Android System WebView. An old one signs you out when you switch.

## If something does not work

| What you see | What to do |
| --- | --- |
| No connection to the server | Check the network. Does your company need a VPN? The app tries again by itself. If a message asks, tap **Try again**. |
| The sign-in page leads nowhere | Go back on Android, or tap **Accounts** above the page on the iPhone (a shake works too). There you can change the address. |
| A passkey or security key does not work | Choose another way to sign in. They often do not work inside an app. |
| Your company refuses the sign-in | Some companies only allow managed phones or their own apps. The app cannot change that. |
| The phone does not trust the certificate | Check the network or the VPN first. Then ask your IT department: the server needs https with a certificate your phone knows. On Android, a certificate authority that you or your company installed on the phone does not count. |
| Code search is not available | Your server runs without Bitbucket's search server. |
| Android refuses an update | An app from another source is installed. Remove it, then install again. |

Something else? [Open an issue](https://github.com/sapn95/bb-pr-pocket/issues).
Issues are public, so leave out names and data of your company.

## Your data

The app talks to your server and its sign-in pages, and to nobody else. There is
no account, no tracking and no server in between. Your session stays on the
phone. More in the [privacy policy](PRIVACY.md).

## For developers

[How it works and how to build it](docs/development.md) ·
[How to make a release](docs/release.md)

BB PR Pocket is an independent project, not affiliated with or endorsed by
Atlassian. Bitbucket is a trademark of Atlassian. License: [MIT](LICENSE).
