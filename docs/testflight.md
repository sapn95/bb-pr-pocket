# TestFlight

TestFlight is Apple's way to hand an app to testers. A build works for 90 days.
People in your own App Store Connect team
([internal testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers/))
get it without a review. For everybody else Apple reviews the first build.

## Once

1. Join the [Apple Developer Program](https://developer.apple.com/programs/enroll/).
   It costs 99 USD a year.
2. [Register the App ID](https://developer.apple.com/help/account/identifiers/register-an-app-id/)
   `io.github.sapn95.pocket`.
3. [Create the app](https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app/)
   in App Store Connect with that bundle ID.
4. Create an "Apple Distribution" certificate from a
   [signing request](https://developer.apple.com/help/account/certificates/create-a-certificate-signing-request/).
   Export it with its private key as a `.p12` with a password.
5. Create an
   [App Store provisioning profile](https://developer.apple.com/help/account/provisioning-profiles/create-an-app-store-provisioning-profile/)
   for the App ID and the certificate.
6. [Create a team key](https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api)
   with the App Manager role. Its `.p8` file downloads only once.
7. In GitHub, create the environment `testflight`, limit it to `main` and to tags
   `ios-v*`, and add these secrets to it:

| Secret | Value |
| --- | --- |
| `APPLE_TEAM_ID` | Team ID from the membership page |
| `IOS_DIST_CERT_P12_BASE64` | the `.p12` as base64 |
| `IOS_DIST_CERT_PASSWORD` | its password |
| `IOS_PROVISIONING_PROFILE_BASE64` | the profile as base64 |
| `ASC_KEY_ID` | ID of the team key |
| `ASC_ISSUER_ID` | issuer ID |
| `ASC_KEY_P8_BASE64` | the `.p8` as base64 |

Keep these files out of the repository.

## Each build

Run the workflow `ios testflight`, or push a tag such as `ios-v0.3.0`. The tag
has to match `MARKETING_VERSION` in `ios/project.yml`. The build number comes
from the run. Then add the testers in App Store Connect.
