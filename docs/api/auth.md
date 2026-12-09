# Mobile authentication API

The base path is `/api/v1`. Requests with a body use JSON. Mobile clients send access and refresh tokens in the `Authorization: Bearer <token>` header on their respective routes. Treat both tokens as opaque and store persisted credentials using operating-system secure storage.

| Method and path | Authentication and input | Successful response |
| --- | --- | --- |
| `POST /auth/sign-up` | `{ name, email, password }` | `201` with `{ challengeId }` |
| `POST /auth/verify-email/:code` | Six-digit email code and `x-challenge-id` | `201` with `{ accessToken, refreshToken, newAccount: true }` |
| `GET /auth/verify-email/challenge` | `x-challenge-id` | `200` with challenge metadata |
| `POST /auth/sign-in` | `{ email, password }` | `200` with a token pair or `{ requiresTwoFactor: true, challengeId }` |
| `GET /auth/providers` | Public | `200` with `{ google, apple }` configuration flags |
| `POST /auth/providers/google` | `{ identityToken }` | `200` with the sign-in response |
| `POST /auth/providers/apple` | `{ identityToken, authorizationCode, nonce, name? }` | `200` with the sign-in response |
| `POST /auth/2fa/sign-in/:code` | Authenticator code and `x-challenge-id` | `200` with a token pair |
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
| `POST /account/2fa/enable` | Access token | `201` with `{ secret, qrCode }`. The QR code is a data URL. |
| `POST /account/2fa/verify/:code` | Access token and authenticator code | `201` after confirming setup |
| `POST /account/2fa/disable/:code` | Access token and authenticator code | `201` after disabling TOTP |

The session user and profile contain `id`, `email`, `name`, `emailConfirm`, `canChangePassword`, `twoFactorEnabled`, `createdAt`, `updatedAt`, and the nullable fields `lastName`, `avatar`, `country`, and `language`. `canChangePassword` is false for accounts that authenticate only through a provider. Session lists return `id`, `userId`, `userAgent` (nullable), `createdAt`, and `lastUsedAt`. Timestamps in session and profile responses are ISO 8601 strings. Challenge metadata contains `id`, `type`, `issuedAt`, and `expiresAt`, with timestamps in epoch milliseconds.

Access tokens last up to 15 minutes, and sessions have a seven-day limit measured from sign-in. Use one refresh request at a time per session and save the new token pair before retrying pending requests. A used or revoked refresh token returns `401`. A password change or recovery requires the user to sign in again. Invalid input returns `400`, invalid or expired credentials return `401`, and a reached attempt limit returns `429`. Redact path parameters for verification, recovery, and TOTP routes in any proxy or access logging because these paths carry credentials.

For local setup, configure PostgreSQL, `AUTH_ENCRYPTION_KEY`, `RESEND_API_KEY`, and `RESEND_FROM_EMAIL` in `backend/.env`. Generate a stable 32-byte encryption key in hexadecimal and keep it private. Run the backend build and then `npm run db:migrate` from `backend` before using the auth routes.

The provider endpoints accept credentials from the native sign-in flows. For Apple, `nonce` contains the original random value, and the request to Apple uses its SHA-256 digest. `name` is optional because Apple may only return it on the first authorization. Send provider credentials over HTTPS outside local development and redact them from logs.

Provider sign-in identifies returning users by the verified provider and subject. A new Google account requires an authoritative verified Gmail or Google Workspace address. A new Apple account requires a verified Apple-provided address, including a private relay address. An email collision with an existing account returns `409`. An unavailable provider returns `503`. Each successful exchange consumes the provider credential, so begin a new provider authorization if the credential is rejected as used. Use the same two-factor challenge and app session handling as email sign-in.

The first successful provider registration includes `newAccount: true` with the token pair, like email confirmation. Returning sign-in, second-factor verification, and refresh do not include the flag. The iPhone app uses the flag to offer optional [vehicle setup](vehicle-catalog.md) after creating the session.

Set `GOOGLE_SERVER_CLIENT_ID` to the Google Web application client ID. For Apple, configure `APPLE_CLIENT_ID` with the native bundle identifier, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, and the private signing key in `APPLE_PRIVATE_KEY`. The backend encrypts retained Apple refresh tokens with the existing server-side `AUTH_ENCRYPTION_KEY`. Configuration key names are in `backend/.env.example`. Keep the Apple private key and encryption key in server-side secret storage.

Before releasing iOS registration, users must be able to initiate account deletion within the app, including Apple grant revocation when applicable. [Apple account deletion guidance](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion)
