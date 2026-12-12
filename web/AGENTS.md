<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Plugi web ownership and conventions

This is the Next.js (App Router, TypeScript strict) web client. Follow the root AGENTS.md and use English for
code, identifiers, filenames, comments, documentation, and new UI text. Preserve the Plugi brand.

- Check the versioned docs in `node_modules/next/dist/docs/` before using Next.js APIs. Request APIs such as
  `cookies()`, `headers()` and route `params` are async; Cache Components is enabled.
- Write within `web/`. Read `backend/` (controllers and `docs/api/*.md`) to verify every contract; read
  `swift/Plugi/` for the design source of truth. Do not invent endpoints.
- BFF rule: the browser calls only same-origin `/api/*`. Session tokens live in httpOnly cookies and must never
  reach client JavaScript, responses, logs, or `NEXT_PUBLIC_*`. Put server-only code in `src/lib/server/` and never
  import it from client components.
- Add a backend route to `src/lib/server/allowlist.ts` only after confirming it in a controller. Never proxy admin
  routes, except the photo-moderation routes listed in `allowlist.ts`; the API enforces administrator access. Keep the same-origin check on mutating requests. Do not log paths that carry codes or tokens.
- Refresh de-duplication is per process: deploy one instance or sticky sessions. Clear cookies only when the API
  rejects the refresh token. Trust `X-Forwarded-*` only through `BFF_TRUSTED_PROXY_HOPS`. Validate every `next=`
  with `safeReturnPath`.
- Keep route files in `src/app/`; components in `src/components/`; hooks in `src/hooks/`; shared logic in `src/lib/`.
- Styling uses CSS variables in `src/styles/tokens.css` (from MapPalette) and CSS modules. No Tailwind.
- Cover loading, empty, error, retry, keyboard, focus, safe-area, reduced-motion, and accessibility states.
- Add dependencies only with a concrete need. MapLibre must stay browser-only.
- Run `npm run typecheck`, `npm run lint`, and `npm run build` from `web/` after code changes. A build is not a
  browser test; report what was actually exercised.
- Return proposed WEB timeline and architecture updates to the coordinator rather than editing shared docs.
