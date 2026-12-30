# App Store release

How a build gets to App Store Connect: [docs/testflight.md](../../docs/testflight.md).
Texts: [listing.md](listing.md). Privacy answers and notes for the reviewer:
[review.md](review.md).

## Each release

1. Test the build from TestFlight on a real phone.
2. Check that <https://bb-demo.sapn.ch> is up and that the sign-in from App Store
   Connect works. It has to stay up until Apple is done.
3. Set the version in App Store Connect, choose the build, and copy texts that
   changed. Replace screenshots of screens that changed.
4. Submit.
5. After the approval, release the version by hand.

## What a review can stumble over

From the [guidelines](https://developer.apple.com/app-store/review/guidelines/):

- **2.1, access.** The reviewer needs a working sign-in. A demo mode inside the
  app would need Apple's approval first, so there is a demo server instead.
- **4.2, minimum functionality.** An app that only wraps a website is refused.
  The notes for the reviewer say what the app does itself.
- **5.1.1, privacy.** The policy has to be in the listing and in the app. In the
  app it is on the accounts screen and below the form for an account.
- **5.2.1 and 5.2.2, names and services of others.** Keep "Bitbucket" and
  "Atlassian" out of the name, the subtitle, the keywords and the icon.
  [Atlassian's rules](https://www.atlassian.com/legal/trademark) only allow its
  marks in a product name after a word such as "for", and only for its partners.
  The description says which servers the app works with, and that this is an
  independent project. If Apple asks for a permission, write to
  <trademarks@atlassian.com>.
