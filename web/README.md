# buscaPila web

Next.js web client for buscaPila. It mirrors the native SwiftUI app in `swift/buscaPila/` and talks to the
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
- `src/app/api/[...path]` proxies an allowlist of API routes (`src/lib/server/allowlist.ts`). Admin and token
  routes are not reachable. Mutating requests must be same-origin (`Sec-Fetch-Site` or `Origin`) and JSON.
- `src/lib/server/backend.ts` attaches the access token and refreshes once on `401`, rotating both cookies.
  Cookies are cleared only when the API rejects the refresh token; a rate-limited or unavailable refresh
  returns `429`/`503` and keeps the session. It forwards `User-Agent` and, when trusted, the client address.
- Refresh de-duplication (one exchange per refresh token, kept for 30 seconds) lives in process memory.
  Run one instance, or route each browser to the same instance (sticky sessions); otherwise concurrent
  requests on different instances can rotate the same refresh token twice and sign the user out.
- Client address and host: Next.js route handlers expose no socket address. Next.js copies it into
  `X-Forwarded-For` (and the `Host` into `X-Forwarded-Host`) only when the request lacks those headers, so a
  client reaching `next start` directly can forge them. `BFF_TRUSTED_PROXY_HOPS` (default `0`) controls trust:
  - `0`: no client address is forwarded and the same-origin check uses `Host`. The API sees the BFF's address,
    so all users share one rate-limit bucket.
  - `N >= 1`: the N-th `X-Forwarded-For` entry from the right is sent to the API, and the nearest
    `X-Forwarded-Host` entry is used for the same-origin check. Use this only when `next start` is reachable
    solely through those N proxies.
  - The API must run with `TRUST_PROXY` set to trust exactly the BFF hop so it uses the forwarded address.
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

`/messages`, `/vehicles`, `/proposals`, `/proposals/new` and `/contact` are linked but delivered in a later phase.
