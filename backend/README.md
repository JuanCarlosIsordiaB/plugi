# Plugi Backend

The NestJS API serves the public `GET /` health check and versioned routes under `/api/v1`. It listens on port `3000` by default. See the API contracts for [authentication](../docs/api/auth.md), [charging and station proposals](../docs/api/charging.md), and [vehicles and messages](../docs/api/vehicle-contact.md).

## Local development

Start PostgreSQL and configure `backend/.env` using the [root setup instructions](../README.md#postgresql-local-development). The API reads `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, and `PGPASSWORD`. Process environment values take precedence over the file.

For Expo web development, set `WEB_ORIGIN=http://localhost:8081` in `backend/.env` and restart the API. Match the exact browser origin, including the port, using HTTP with `localhost`, `127.0.0.1`, or `[::1]`. Omit a trailing slash. CORS is disabled when the value is unset or `NODE_ENV=production`. The configured origin can use GET, POST, DELETE and OPTIONS with the `Authorization`, `Content-Type` and `x-challenge-id` headers. Browser credentials are disabled.

Set `RESEND_API_KEY` and `RESEND_FROM_EMAIL` for a verified Resend sender. Set `AUTH_ENCRYPTION_KEY` to a stable, private 64-character hex key. This key protects authenticator secrets, email challenge codes and retained Apple refresh tokens. Existing authenticator enrollments and Apple grant revocation depend on keeping the key available. Generate it locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and store it with the backend secrets.

Google sign-in requires `GOOGLE_SERVER_CLIENT_ID`, the web OAuth client ID configured as the native SDK's server client ID. `GOOGLE_WEB_CLIENT_ID` optionally adds the web app's OAuth client ID as a second accepted token audience. The currently dispatched `/auth/providers` handlers in `AuthController` read `GOOGLE_CLIENT_ID` (iOS client ID) and `GOOGLE_WEB_CLIENT_ID` instead. Apple sign-in requires `APPLE_CLIENT_ID` (the native bundle identifier), `APPLE_TEAM_ID`, `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY` (the Sign in with Apple P-256 private key in PKCS#8 PEM format). The key accepts embedded newlines or literal `\n` characters. Configure these secrets on the server and restart it after changing provider configuration. Run migration 009 before enabling providers. The public availability endpoint reports locally configured providers. A real provider sign-in is needed to verify the credentials end to end.

Apply the same redaction to provider request bodies as to passwords. The API stores the latest Apple refresh grant encrypted with `AUTH_ENCRYPTION_KEY` for use with Apple's token revocation endpoint. Account deletion must invoke revocation before removing the stored grant. If a code was exchanged but the local transaction or response failed, start a fresh Apple authorization.

Run these commands from `backend/`.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run db:migrate
npm.cmd run start:dev
```

At startup the API checks the PostgreSQL connection with `SELECT 1` before accepting requests. It closes the connection pool on shutdown.

`db:migrate` applies versioned SQL migrations in order and skips previously applied files. New installations record their migration history in `plugi_migrations`. Databases with an existing `buscapila_migrations` table continue using that history. Both paths acquire the original advisory lock before selecting a table. Run the command explicitly on the intended database before serving API requests.

Create and verify an account before granting the administrator role. The CLI changes only the specified account on the configured database.

```powershell
npm.cmd run admin:role -- grant admin@example.com
npm.cmd run admin:role -- revoke admin@example.com
```

Production clients should connect over HTTPS. Request paths for verification and recovery contain short-lived credentials. Configure gateway access logs to redact those paths, authorization headers and challenge headers. The default Express configuration uses the connection address for per-IP limits. When deploying behind a proxy, configure trust for the specific ingress topology so the API can identify individual clients. Set `TRUST_PROXY` to `loopback`, `linklocal`, `uniquelocal`, a comma-separated list of IP addresses or CIDR ranges, or a hop count from 1 to 10. The API then applies Express `trust proxy` and reads `X-Forwarded-For` only from those hops. Startup fails on invalid values, including `true`. Use `none` when clients connect directly; a spoofed `X-Forwarded-For` header is then ignored.

Set `NODE_ENV=production` when deploying. The API then refuses to start when:

- `SKIP_EMAIL_VERIFICATION` is `true`.
- `TRUST_PROXY` is not set.
- `PGHOST` is remote and `PGSSLMODE` is neither `verify-full` nor `disable`. Use `disable` only when PostgreSQL is reachable solely over a private network. Set `NODE_EXTRA_CA_CERTS` in the process environment to trust a private certificate authority.
- A photo storage setting is missing, or `R2_PRIVATE_BUCKET` matches `R2_BUCKET`. See [photo storage](../docs/api/charger-photos.md#configuration-names).

Without `NODE_ENV=production` these checks are off and undelivered email codes are written to the log. Where possible, keep the API reachable only from the web server and your gateway, since the mobile clients and the BFF are its only callers. Apply migration 015 before starting this version.

## Build and check PostgreSQL

```powershell
npm.cmd run build
npm.cmd run db:check
```

`db:check` verifies the configured database connection without starting the HTTP server. Use `npm.cmd run start:prod` to run the compiled API.

## Validation

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run test:e2e
```

The default test runs use a mocked pool and a public-route HTTP test. To exercise authentication and the charging MVP over real HTTP sockets and PostgreSQL, point the PG settings at a **test database** whose role can create schemas, then run the following commands.

```powershell
$env:AUTH_TEST_POSTGRES = '1'
npm.cmd run test:e2e
Remove-Item Env:AUTH_TEST_POSTGRES
```

The suite creates a unique schema, provisions it from the migration, captures outgoing email in memory, and removes its own schema on completion. It covers concurrent refresh, password updates, recovery, expiry, access control, TOTP replay and rate limits. Production email delivery requires a configured Resend account.

The feature adapts the first-party flows from the Ivnoff authentication project. Its MIT notice is in [LICENSE-auth-reference](LICENSE-auth-reference).
