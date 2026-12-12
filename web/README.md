# Plugi web

Next.js web client for Plugi. It mirrors the native SwiftUI app in `swift/Plugi/` and talks to the
NestJS API in `backend/` through a backend-for-frontend (BFF) layer.

## Requirements

- Node 24 LTS (project reference 24.22.3).
- The backend running locally (`npm run dev:backend` from the repository root, which needs PostgreSQL).

## Run

```bash
cd web
npm install
cp .env.example .env.local   # optional; defaults point at http://localhost:3000/api/v1
npm run dev                  # http://localhost:3100
```

`predev` and `prebuild` copy MapLibre's worker into `public/maplibre/` (ignored by Git).

## Google sign-in

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), use an OAuth client of type
   **Web application**. Add `http://localhost` and `http://localhost:3100` to its authorized JavaScript
   origins for local development. Add the public HTTPS origin for a deployed instance.
2. Put the same public client ID in `web/.env.local` as `NEXT_PUBLIC_GOOGLE_CLIENT_ID` and in
   `backend/.env` as `GOOGLE_WEB_CLIENT_ID`. The existing button uses the Google Identity Services popup
   callback and requires only the client ID.
3. Restart both development servers. For a production deploy, set the web variable before building
   Next.js and the backend variable before starting NestJS.
4. Open `/login` or `/signup`. The Google button appears when the web client ID is set and the API
   reports Google as available. Verify sign-in by selecting a Google account and opening `/account`.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Development server on port 3100 |
| `npm run build` | Production build |
| `npm run start` | Serve the production build on port 3100 |
| `npm run typecheck` | Generate route types and run `tsc --noEmit` |
| `npm run lint` | ESLint |

## Architecture

- The browser only calls same-origin `/api/*` routes.
- `src/app/api/session/*` exchanges credentials with the API and stores the access and refresh tokens in
  httpOnly cookies (`bp_at`, `bp_rt`; `__Host-` prefixed in production). Tokens are never returned to client JavaScript.
- `src/app/api/[...path]` proxies an allowlist of API routes (`src/lib/server/allowlist.ts`). Token routes are not
  reachable. Only the exact admin routes used by the administration panel are proxied: overview, users and their
  suspensions, stations, complaints, station proposals, message reports, and photo moderation. The API enforces
  administrator access on every request and the panel shows a forbidden state on `403`. Mutating requests must be same-origin (`Sec-Fetch-Site` or `Origin`) and JSON.
- `src/lib/server/backend.ts` attaches the access token and refreshes once on `401`, rotating both cookies.
  Cookies are cleared only when the API rejects the refresh token; a rate-limited or unavailable refresh
  returns `429`/`503` and keeps the session. It forwards `User-Agent` and, when trusted, the client address.
- Refresh de-duplication (one exchange per refresh token, kept for 30 seconds) lives in process memory.
  Run one instance, or route each browser to the same instance (sticky sessions); otherwise concurrent
  requests on different instances can rotate the same refresh token twice and sign the user out.
- Client address and host: Next.js route handlers expose no socket address. Next.js copies it into
  `X-Forwarded-For` (and the `Host` into `X-Forwarded-Host`) only when the request lacks those headers, so a
  client reaching `next start` directly can forge them. `BFF_TRUSTED_PROXY_HOPS` controls trust. It is required in
  production: without a valid value every request returns `500` and the log names the setting:
  - `0`: no client address is forwarded and the same-origin check uses `Host`. The API sees the BFF's address,
    so all users share one rate-limit bucket.
  - `N >= 1`: the N-th `X-Forwarded-For` entry from the right is sent to the API, and the nearest
    `X-Forwarded-Host` entry is used for the same-origin check. Use this only when `next start` is reachable
    solely through those N proxies.
  - The API must run with `TRUST_PROXY` set to trust exactly the BFF hop so it uses the forwarded address.
- Request bodies above 64 KiB are rejected while they are read, before they are buffered.
- `next.config.ts` sends a Content-Security-Policy and, in production builds, HSTS for one year. Pages are prerendered,
  so inline scripts stay allowed (`'unsafe-inline'`): the policy restricts script origins, connections, frames, and
  form targets, but does not stop an injected inline script. A map style in `NEXT_PUBLIC_MAP_STYLE_URL` must load its
  tiles, glyphs, and sprites from its own origin, or `connect-src` needs the others. `PHOTO_UPLOAD_ORIGIN` names the
  storage endpoint. All of these values are fixed at build time.
- `next=` return paths go through `safeReturnPath` (`src/lib/client.ts`), which rejects control characters,
  whitespace, backslashes, other origins and `/api/` paths.

## Routes

| Route | Screen |
| --- | --- |
| `/` | Map, station drawer, search and filters; `/?station=<id>` opens station detail |
| `/login`, `/signup`, `/forgot-password` | Authentication (`?next=` returns after sign-in) |
| `/account` | Account home |
| `/account/profile` | Profile and security |
| `/account/profile/edit`, `/account/password`, `/account/two-factor`, `/account/sessions` | Account settings |
| `/account/blocked-users`, `/account/delete` | Blocked photo authors; permanent account deletion |
| `/support`, `/privacy` | Placeholder pages (contact `support@plugi.example`); replace before release. `/support` also has the complaint form for signed-in users; `?station=<id>` attaches a station |
| `/admin` | Administration overview: totals and pending queues (administrators only, enforced by the API) |
| `/admin/users`, `/admin/users/<id>` | User search; profile, activity, and message or photo suspensions |
| `/admin/stations`, `/admin/proposals` | Station catalog; proposal review |
| `/admin/complaints` | Complaints; `?tab=messages` shows reported driver messages |
| `/admin/photos`, `/admin/photo-reports` | Photo moderation |

`/messages`, `/vehicles`, `/proposals`, `/proposals/new` and `/contact` are linked but delivered in a later phase.

## Administration and complaints

Contract: `docs/api/admin.md`. `src/app/admin/layout.tsx` provides the shared shell and `noindex` for every `/admin` route.
The Administration entry in `/account` depends on `isAdmin` in the profile; it is a shortcut, not an access check.

## Charger and station photos

Contract: `docs/api/charger-photos.md`.

- Each charger has its own stories, and the station has separate ones opened from the ring beside its name. Both use
  the same components: a `PhotoSubject` with `chargerId: null` selects the `/stations/:id/photos` routes.
- The camera (`src/components/photos/CameraSheet.tsx`) uses `getUserMedia`, which needs a secure context (HTTPS or
  `localhost`); elsewhere it falls back to file inputs. `next.config.ts` sets `Permissions-Policy: camera=(self)`.
- Images are re-encoded on the device to JPEG (max 2048 px long edge, quality 0.85) through a canvas, so EXIF and
  GPS metadata never leave the browser.
- Upload: `POST …/photos/uploads` (BFF) → `PUT` the bytes directly to the presigned `uploadUrl` with
  `uploadHeaders` → `POST …/photos/:photoId/complete` (BFF). The direct `PUT` is the one browser call that does not go
  through the BFF; the presigned URL authorizes a single object and carries no session token. The browser computes
  `Content-Length` itself (script cannot set it), so it is skipped from `uploadHeaders`.
- A `428` from `uploads` shows the photo rules; agreeing sends `POST /account/terms { version: "photos-2026-12" }`
  and resumes the upload.

### Storage CORS (required for uploads)

Because the browser `PUT`s straight to R2 or MinIO, the bucket must allow the web origin. Development example:

```json
[
  {
    "AllowedOrigins": ["http://localhost:3100"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type"],
    "MaxAgeSeconds": 3000
  }
]
```

Add the production web origin before release. Without this rule the upload fails with "The photo could not be
uploaded" (CORS failures are indistinguishable from network errors in script). Public photo URLs are loaded with
plain `<img>` tags and need no CORS.
