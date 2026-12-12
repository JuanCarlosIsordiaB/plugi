# Mobile authentication API

The base path is `/api/v1`. Requests with a body use JSON. Mobile clients send access and refresh tokens in the `Authorization: Bearer <token>` header on their respective routes. Treat both tokens as opaque and store persisted credentials using operating-system secure storage.

| Method and path | Authentication and input | Successful response |
| --- | --- | --- |
| `POST /auth/sign-up` | `{ name, email, password }` | `201` with `{ challengeId }`, also when the email is already registered |
| `POST /auth/verify-email/:code` | Six-digit email code and `x-challenge-id` | `201` with `{ accessToken, refreshToken, newAccount: true }` |
| `GET /auth/verify-email/challenge` | `x-challenge-id` | `200` with challenge metadata |
| `POST /auth/sign-in` | `{ email, password }` | `200` with a token pair or `{ requiresTwoFactor: true, challengeId }` |
| `GET /auth/providers` | Public | `200` with `{ google, apple }` configuration flags |
| `POST /auth/providers/google` | `{ identityToken }` | `200` with the sign-in response |
| `POST /auth/providers/apple` | `{ identityToken, authorizationCode, nonce, name? }` | `200` with the sign-in response |
| `POST /auth/2fa/sign-in/:code` | Authenticator code and `x-challenge-id` | `200` with a token pair |
| `POST /auth/2fa/recover` | `{ code }` with the recovery code, and `x-challenge-id` | `200` with a token pair after turning TOTP off |
| `GET /auth/2fa/challenge` | `x-challenge-id` | `200` with challenge metadata |
| `GET /auth/session` | Access token | `200` with `{ id, createdAt, lastUsedAt, user }` |
| `POST /auth/refresh` | Refresh token | `201` with a new token pair |
| `POST /auth/logout` | Access token | `201` after revoking the current session |
| `GET /account/profile` | Access token | `200` with the profile |
| `PUT /account/profile` | Access token and one or more of `name`, `lastName`, `avatar`, `country`, or `language` | `200` with the updated profile |
| `PUT /account/profile/password` | Access token and `{ currentPassword, newPassword }` | `200` after changing the password and revoking existing sessions |
| `POST /auth/forgot-password` | `{ email }` | `201` with `{ id, type: "password_reset" }` |
| `GET /auth/reset-password/challenge` | `x-challenge-id` | `200` with challenge metadata |
| `GET /auth/reset-password/verify/:token` | Hexadecimal email recovery token and `x-challenge-id` | `200` with `{ challengeId, type: "password_reset" }` |
| `POST /auth/reset-password/:token` | Email recovery token, `x-challenge-id`, and `{ password }` | `201` with the account ID as plain text after changing the password and revoking existing sessions |
| `GET /account/sessions` | Access token | `200` with the active sessions |
| `DELETE /account/sessions/:sessionId` | Access token | `200` with `{ count }` |
| `POST /account/sessions/delete-all` | Access token | `201` with `{ count }` |
| `POST /account/2fa/enable` | Access token and `{ password }` | `201` with `{ secret, qrCode }`. The QR code is a data URL. |
| `POST /account/2fa/verify/:code` | Access token and authenticator code | `201` with `{ recoveryCode }` after confirming setup |
| `POST /account/2fa/disable/:code` | Access token and authenticator code | `201` after disabling TOTP |

The session user and profile contain `id`, `email`, `name`, `emailConfirm`, `canChangePassword`, `twoFactorEnabled`, `isAdmin`, `createdAt`, `updatedAt`, and the nullable fields `lastName`, `avatar`, `country`, and `language`. `canChangePassword` is false for accounts that authenticate only through a provider. `isAdmin` lets clients show administration links; the API checks the role itself on every [administrator route](admin.md). Session lists return `id`, `userId`, `userAgent` (nullable), `createdAt`, and `lastUsedAt`. Timestamps in session and profile responses are ISO 8601 strings. Challenge metadata contains `id`, `type`, `issuedAt`, and `expiresAt`, with timestamps in epoch milliseconds.

Access tokens last up to 15 minutes, and sessions have a seven-day limit measured from sign-in. Use one refresh request at a time per session and save the new token pair before retrying pending requests. A used or revoked refresh token returns `401`. A password change or recovery requires the user to sign in again. Invalid input returns `400`, invalid or expired credentials return `401`, and a reached attempt limit returns `429`. Redact path parameters for verification, recovery, and TOTP routes in any proxy or access logging because these paths carry credentials.

Sign-up does not reveal whether an address has an account. A registered address receives an email saying so instead of a code, and its challenge can never create a session. Provider sign-in still returns `409` for a registered email because the provider has already verified that the caller owns it.

Setting up two-factor authentication needs fresh proof of identity. Password accounts send `password` (`400` when missing or wrong); provider-only accounts must have signed in within the last 10 minutes (`403` otherwise). Confirming setup returns a one-time `recoveryCode` such as `7Q2MX-4T9AB-KC3ZD-81HNW`. The API keeps only its digest, so clients must show it once and ask the user to store it. `POST /auth/2fa/recover` accepts it in any letter case, with or without separators, spends it, and turns TOTP off so the user can enroll a new device. Accounts that enabled TOTP before migration 015 have no recovery code until they disable it and enable it again. The web app implements recovery sign-in; the iOS app shows the code and directs users to the website.

Authenticator codes are limited to 10 attempts per hour and account across sign-in, setup, disabling, and account deletion, in addition to the per-address and per-challenge limits. The limit answers `429` even for a correct code; the recovery code still works. Per-address limits group IPv6 clients by /64.

For local setup, configure PostgreSQL, `AUTH_ENCRYPTION_KEY`, `RESEND_API_KEY`, and `RESEND_FROM_EMAIL` in `backend/.env`. Generate a stable 32-byte encryption key in hexadecimal and keep it private. Run the backend build and then `npm run db:migrate` from `backend` before using the auth routes.

The provider endpoints accept credentials from the native sign-in flows. For Apple, `nonce` contains the original random value, and the request to Apple uses its SHA-256 digest. `name` is optional because Apple may only return it on the first authorization. Send provider credentials over HTTPS outside local development and redact them from logs.

Provider sign-in identifies returning users by provider and subject, without relying on the email claim. A new account requires an email the provider vouches for: a verified Gmail address or a verified Google Workspace address (`hd` claim) for Google, or a verified Apple-provided address, including a private relay address, for Apple. Otherwise the API returns `401`. Provider sign-in never links to an existing account: an already registered email returns `409`, and the user signs in with the original method. Accounts with two-factor authentication receive `{ requiresTwoFactor, challengeId }` and finish with `POST /auth/2fa/sign-in/:code`, like email sign-in. Provider-only accounts have no password, so `canChangePassword` is `false` and password recovery does not send a code. An unavailable provider returns `503`. Provider sign-in is limited to 5 attempts per minute per client IP. The served Apple handler does not yet exchange `authorizationCode` or store a revocable grant, and provider tokens are not yet single-use.

The first successful provider registration includes `newAccount: true` with the token pair, like email confirmation. Returning sign-in, second-factor verification, and refresh do not include the flag. The iPhone app uses the flag to offer optional [vehicle setup](vehicle-catalog.md) after creating the session.

Set `GOOGLE_SERVER_CLIENT_ID` to the Google Web application client ID. For Apple, configure `APPLE_CLIENT_ID` with the native bundle identifier, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, and the private signing key in `APPLE_PRIVATE_KEY`. The backend encrypts retained Apple refresh tokens with the existing server-side `AUTH_ENCRYPTION_KEY`. Configuration key names are in `backend/.env.example`. Keep the Apple private key and encryption key in server-side secret storage.

The served provider routes are currently those of `AuthController`, which verifies Google ID tokens against `GOOGLE_CLIENT_ID` or `GOOGLE_WEB_CLIENT_ID` and Apple identity tokens against `APPLE_BUNDLE_ID`. `ProviderController` defines the same paths with the configuration above but does not receive requests; which controller should own these routes is an open decision. Until it is resolved, configure both sets of keys as needed.

The web app (`web/`) signs users in with Google through its server-side BFF and posts the Google ID token to `POST /auth/providers/google` like the native app. Set `GOOGLE_WEB_CLIENT_ID` to the web OAuth client ID. The API accepts tokens whose `aud` is either the native or the web client ID; empty values are ignored, any other audience returns `401`, and `GET /auth/providers` reports `google: true` when any Google client ID is configured. The BFF calls the API server-to-server with `Authorization: Bearer <accessToken>` and keeps tokens in httpOnly cookies, so CORS is unchanged.

Per-IP auth rate limits use the connection address unless `TRUST_PROXY` is set. When the BFF or a reverse proxy forwards the client address in `X-Forwarded-For`, set `TRUST_PROXY` to that hop: `loopback` for a BFF on the same host, `linklocal`, `uniquelocal`, a comma-separated IP or CIDR list, or a hop count from 1 to 10. `true` is rejected at startup. `none`, or no value outside production, ignores `X-Forwarded-For`. With `NODE_ENV=production` the API refuses to start until `TRUST_PROXY` is set.

Before releasing iOS registration, users must be able to initiate account deletion within the app, including Apple grant revocation when applicable. [Apple account deletion guidance](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion)
