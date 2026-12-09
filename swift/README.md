# buscaPila for iPhone

The native client uses SwiftUI and MapKit. It opens on San Luis Potosí. Search and filter the visible stations, drag the results drawer, or select a pin to see chargers and community reports. Use My Location requests foreground access after a tap.

Use the header to open Messages or sign in. Account settings link to profile and security, registered vehicles, and station proposals. Users can register by email, verify a code, and sign in with a password and optional authenticator. Sign-in is required to register a vehicle, contact a driver, reply, report charger status, or propose a station. Outgoing verification and recovery email requires a configured Resend sender.

After a new account is confirmed by email or created with an enabled provider, the app offers an optional private EV profile. Choose a make and model from the searchable catalog or enter them manually. A Mexican plate or VIN is optional. Skip setup to continue, or use **Account → My vehicles** later to add, change, or remove the profile. Drivers who want to receive messages about a vehicle can register it separately on the same screen. [Vehicle catalog and private profile API](../docs/api/vehicle-catalog.md)

## Run in the simulator

1. Start the local PostgreSQL database and NestJS API using the [repository setup instructions](../README.md). Use the database containing the six San Luis Potosí test stations to see them on the map.
2. Open `swift/buscaPila.xcodeproj` in Xcode 16 or later and allow Swift Package Manager to resolve the Google Sign-In SDK.
3. Select the `buscaPila` scheme and an iPhone simulator running iOS 17 or later, then press Run. On Xcode 27 the simulator appears in Device Hub.

Debug builds default to `http://localhost:3000/api/v1`. The app connects to the [charging API](../docs/api/charging.md), [authentication API](../docs/api/auth.md), and [vehicle contact API](../docs/api/vehicle-contact.md). An existing local test account can exercise connected views without sending verification email.

## Use a different backend

Set the `BUSCAPILA_API_BASE_URL` build setting on the app target to a base URL ending in `/api/v1`. Debug builds allow HTTP for `localhost` and HTTPS for other hosts. On a physical iPhone, configure a reachable HTTPS backend and select a signing team in Xcode.

Release builds require an explicitly configured HTTPS URL. The URL is stored in the built app, so supply only the public API address.

## Configure Apple and Google sign-in

Both the sign-in and create-account screens read `GET /auth/providers` from the selected backend. An enabled Apple provider displays the system button and supports Hide My Email. The native app displays Google alongside Apple when the backend enables both and the three Google settings below match. Email registration and guest station browsing are available with the default build settings.

1. Configure the backend credentials described in the [authentication API](../docs/api/auth.md). Keep Apple's private key on the server.
2. For Sign in with Apple, use an Apple Developer team, enable the capability on the App ID for the app's bundle identifier, and sign with a matching provisioning profile. The Xcode target includes the Sign in with Apple entitlement. Test with an Apple Account that uses two-factor authentication. [Apple setup guidance](https://developer.apple.com/documentation/authenticationservices/implementing-user-authentication-with-sign-in-with-apple)
3. For Google, create an iOS OAuth client for that same bundle identifier and a Web application client for the backend. In the target's **Build Settings**, set the public values for each environment as shown below. The app registers the callback URL scheme and sends the ID token to the configured API. [Google iOS setup](https://developers.google.com/identity/sign-in/ios/start-integrating)

| Build setting | Value |
| --- | --- |
| `BUSCAPILA_GOOGLE_IOS_CLIENT_ID` | iOS OAuth client ID |
| `BUSCAPILA_GOOGLE_REVERSED_CLIENT_ID` | Reversed iOS OAuth client ID from the Google configuration |
| `BUSCAPILA_GOOGLE_SERVER_CLIENT_ID` | Web application client ID matching the backend's `GOOGLE_SERVER_CLIENT_ID` |

Provider sign-in returns a buscaPila session or the existing authenticator challenge. For Apple sessions, the app checks the credential on restore, foreground entry, and revocation notifications. If Apple confirms revocation, the app clears the local session and attempts to sign out that session on the backend.

## Simulator build

From the repository root:

```sh
xcodebuild -project swift/buscaPila.xcodeproj -scheme buscaPila -configuration Debug \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath swift/DerivedData build
```
