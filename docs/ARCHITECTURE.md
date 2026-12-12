# Architecture

## Current state

Plugi has three independent TypeScript projects (frontend/, web/, backend/) and an independent SwiftUI Xcode project in one Git repository.
The Expo React Native app provides a full-screen native map (react-native-maps / Apple Maps on iOS) with a snap-point bottom drawer for station search, filtering, and selection. Station detail shows charger cards with connector type tags and status chips. Signed-in users can photograph stations and chargers with expo-camera or pick a library image, view station and charger photos as stories, report photos, block authors, and delete their account. Auth uses a branded Airbnb-style flow (sign-in, sign-up, 2FA verify). Favorites are stored in a useSyncExternalStore external store that mirrors the iOS FavoritesStore pattern. MapPalette color tokens in src/theme.ts are shared across all screens. The Expo web target is superseded by the native screens. The API exposes GET / returning Hello World!.

The SwiftUI iPhone app uses MapKit with a draggable results drawer, station and charger pins, and inline station details. It starts in San Luis Potosi. Foreground location is requested on demand. Station and charger photos use an AVFoundation camera with a PhotosPicker alternative, on-device JPEG re-encoding, direct presigned uploads, and a story viewer with reporting and blocking. Account deletion is available in the app. The app connects to the existing authentication, charging, charger photo, proposals, and vehicle contact endpoints. Native tokens use Keychain, and private HTTP requests use an ephemeral session without a URL cache.

The Next.js web app (web/, port 3100) mirrors the SwiftUI design in the browser. Its pages call only same-origin `/api/*` route handlers, a backend-for-frontend (BFF) layer. Session route handlers exchange credentials with the API and store the opaque access and refresh tokens in httpOnly cookies, so browser JavaScript never receives them. An allowlisted proxy forwards other calls server-to-server with `Authorization: Bearer`, refreshes when the access cookie is missing or once on `401`, and checks same-origin headers on writes. The BFF forwards a client address in `X-Forwarded-For` only when `BFF_TRUSTED_PROXY_HOPS` identifies a trusted proxy in front of it, and the API uses it only when `TRUST_PROXY` names the BFF hop; otherwise rate limits see the BFF address. Refresh de-duplication assumes a single BFF instance or sticky sessions. The map uses MapLibre GL with OpenFreeMap vector tiles recolored to the MapPalette. Google sign-in uses Google Identity Services when `NEXT_PUBLIC_GOOGLE_CLIENT_ID` is set; Apple sign-in remains native-only. Messages, vehicles, driver contact and station proposals use the same proxy. Administrator routes are proxied only when listed in the BFF allowlist, and the API checks the administrator role on every request.

PostgreSQL 18 is configured locally with Docker Compose and connected to NestJS through a node-postgres pool. Startup performs SELECT 1, and db:check verifies a real connection. The backend provides first-party authentication, community charging status, station proposal review, vehicle registration, authenticated exact-match vehicle lookup, and private charging messages. The auth module also validates credentials for configured Google and Apple sign-in, issues the same app sessions, and stores identities by provider and subject. Provider enrollment and production deployment are pending.

Timed occupancy reports store their duration and report time in PostgreSQL. Station reads derive availability from the latest report and the database clock. Expo web displays the countdown and refreshes station results at the next expiration while retaining the map view.

At lower zoom levels, the web map groups nearby stations and labels each group with its charger total. At high zoom, the same viewport request can include charger details so the map can place individual chargers with known coordinates. The station pin represents chargers with no mapped position, and selecting a web marker for a single station opens its detail. When several stations still overlap at street level, the shared marker opens the corresponding station results.

New iPhone accounts can skip vehicle setup or save a private make and model with an optional plate or VIN. The backend serves a local EV catalog snapshot and stores the profile separately from driver contact registration. Saved identifiers never participate in the driver-contact lookup. See the [vehicle catalog and profile contract](api/vehicle-catalog.md).

Public catalog and photo reads pass an in-memory limit per client address; authentication limits are stored in PostgreSQL. Two-factor setup requires the password or a recent provider sign-in and issues a one-time recovery code. In production the API and the web server refuse to run without explicit proxy settings, the API also requires a PostgreSQL TLS decision and separate public and private photo buckets, and the web sends a Content-Security-Policy and HSTS.

### Administration

The web panel under `/admin` gives accounts with the database administrator role an overview, users, stations, station proposals, complaints, message reports, and photo moderation. `AdminModule` serves the overview, users, contact and photo suspensions, and stations. `ComplaintsModule` stores complaints submitted from the web Support page and serves the administrator queue. Account links to the panel depend on `isAdmin` in the session profile, which is only a display hint. See the [administration contract](api/admin.md). The panel and complaint form are web-only.

### Mexico dashboard

The public Next.js page `/mexico` requests [catalog totals for Mexico](api/charging.md#mexico-dashboard) through the BFF. The stations module counts chargers per station in PostgreSQL and assigns each station to a state using its coordinates and a local index of INEGI polygons. It reuses classifications for unchanged coordinates. The browser receives only aggregate counts and state labels. Each state links to `/mexico/:code`, which lists all of that state's stations using the same classification and opens their details on the main map. Both pages draw simplified state outlines bundled with the web app, generated offline from the API's packaged polygons. Boundary updates use the offline packaging scripts and require API and web rebuilds.

### Interface language

The header opens a four-step charging guide on demand. Card navigation is local and does not request station data or camera access. SwiftUI uses ImageIO to play the original APNG files bundled from `docs/plug-onboarding-mirada/`. Next.js and Expo web serve animated WebP illustrations, and Expo native uses `expo-image` for local WebP playback. The clients show still artwork for reduced motion. The guide describes device text scanning where available. Plugi accepts typed or pasted vehicle identifiers.

Each client defaults to Spanish when there is no valid saved choice. Language selection lives under Account → Settings → Language. Guests can open Settings from the sign-in form without signing in. Switching languages updates the current view and saves the choice locally under `plugi.language` (`en` or `es`). Next.js and Expo web use browser storage per origin. Expo native uses an app-private file through Expo FileSystem. SwiftUI uses AppStorage and the locale environment. Each app owns its translations. The preference stays on the device and is independent of the signed-in account. Station names, addresses, messages, and API status codes retain their original values.

## System diagram

Solid arrows describe implemented relationships. Dashed arrows describe planned connections.

```mermaid
flowchart LR
    Scripts[Root npm scripts] --> Mobile[frontend: React Native + Expo]
    Scripts --> API[backend: NestJS]
    Scripts --> Web[web: Next.js]
    Web --> WebPages[App Router pages: map, Mexico dashboard and state pages, administration, support, drawer, detail, auth, account, messages, vehicles, contact, proposals]
    WebPages --> WebLanguage[EN/ES preference: localStorage]
    WebPages -->|Same-origin /api/*| BFF[BFF route handlers: session + allowlisted proxy]
    BFF --> Cookies[httpOnly session cookies]
    BFF -->|Viewport, details, reports, favorites, Mexico totals and state listings| Stations
    BFF -->|Sign-in, sign-up, 2FA, profile, sessions| Auth
    BFF -->|Vehicles, lookup and private conversations| Contact
    BFF -->|EV catalog and private profile| VehicleProfile
    BFF -->|Station proposals| Stations
    BFF -->|Station and charger photos, reports, blocks, terms, account deletion, photo moderation| Photos
    BFF -->|Overview, users, suspensions, station list| Admin
    BFF -->|Complaint submission and review| Complaints
    WebPages -->|Presigned PUT of re-encoded JPEG| ObjectStore
    WebPages --> OpenFreeMap[OpenFreeMap vector tiles via MapLibre GL]
    WebPages -. Pending live verification .-> GIS[Google Identity Services]
    Swift[swift: SwiftUI iPhone app] --> MapKit[Apple MapKit]
    Swift -->|Viewport, details, reports and proposals| Stations
    Swift -->|First-party account and sessions| Auth
    Swift -->|Vehicles and private conversations| Contact
    Swift -->|EV selection and private profile| VehicleProfile[AccountVehicleModule]
    Swift -->|Station and charger photos, reports, blocks, terms| Photos
    Swift -->|Account deletion| AccountDeletion
    Swift -->|Presigned PUT of re-encoded JPEG| ObjectStore
    Swift --> Keychain[Keychain token storage]
    Swift --> SwiftLanguage[EN/ES preference: AppStorage]
    ForegroundLocation[Foreground location permission] -->|User-requested position| Swift
    Swift --> GuideImageIO[Charging guide: ImageIO and bundled APNG]
    Web --> GuideWeb[Charging guide: local WebP and still images]
    Mobile --> GuideNative[Native charging guide: expo-image and local WebP]
    Mobile --> Router[Expo Router: src/app]
    Mobile --> ExpoLanguage[EN/ES preference: Expo FileSystem on native, localStorage on web]
    Router --> Explore[Explore: native map + snap drawer]
    Router --> StationDetail[Station detail: charger cards]
    Mobile -->|Station and charger photos, reports, blocks, terms| Photos
    Mobile -->|Account deletion| AccountDeletion
    Mobile -->|Presigned PUT of re-encoded JPEG| ObjectStore
    Router --> AuthScreen[Auth: sign-in / sign-up / 2FA]
    Router --> AccountScreen[Account screen]
    Explore --> MapTiles[Apple Maps / react-native-maps]
    Location[Device location permission] -->|User-requested position| Explore
    API --> Module[AppModule]
    Module --> DatabaseModule[DatabaseModule]
    DatabaseModule --> Pool[DatabaseService: pg pool]
    Pool --> Postgres[(PostgreSQL 18)]
    Postgres --> Volume[Docker named volume]
    Module --> Controller[AppController: GET /]
    Controller --> Service[AppService: Hello World!]
    Module --> Auth[AuthModule]
    Auth --> Pool
    Auth --> Email[Resend verification and recovery email]
    Auth --> ProviderAuth[Provider credential verification and identity mapping]
    ProviderAuth -. Pending live verification .-> Google[Google Identity]
    ProviderAuth -. Pending live token exchange .-> Apple[Sign in with Apple]
    AuthScreen -->|Sign-in, sign-up, verify| Auth
    AccountScreen --> Auth
    Module --> Stations[StationsModule]
    Stations --> MexicoStats[Mexico station statistics]
    MexicoStats --> Pool
    MexicoStats --> StateIndex[Local INEGI state boundary index]
    StationImport[San Luis Potosí import CLI] -->|Administrator POST| Stations
    Module --> Contact[VehicleContactModule]
    Module --> VehicleProfile
    VehicleProfile --> VehicleCatalog[Checked-in EV catalog]
    VehicleProfile --> Pool
    VehicleProfile --> Auth
    Stations --> Pool
    Module --> Photos[PhotosModule]
    Module --> AccountDeletion[AccountDeletionModule]
    Stations --> Photos
    Photos --> Pool
    Photos --> Auth
    Photos -->|Presigned uploads, WebP derivatives, deletion queue worker| ObjectStore[(MinIO local object storage)]
    Photos -. Production content filter .-> Vision[Google Cloud Vision SafeSearch]
    ObjectStore -. Production .-> R2[(Cloudflare R2: public bucket + CDN, private bucket)]
    AccountDeletion --> Auth
    AccountDeletion --> Photos
    AccountDeletion --> Pool
    AccountDeletion -. Revocation when Apple keys are configured .-> Apple
    Contact --> Pool
    Module --> Admin[AdminModule]
    Admin --> Auth
    Admin --> Photos
    Module --> Complaints[ComplaintsModule]
    Complaints --> Auth
    Stations --> Auth
    Contact --> Auth
    Explore -->|Viewport, search, favorites| Stations
    StationDetail -->|Station + charger detail, favorites toggle| Stations
    Mobile -. Planned vehicle and messaging requests .-> Contact
```

This shows logical ownership and calls. The existing API uses port 3000 by default and the Next.js web app uses port 3100; the web app reaches the API server-to-server, so it does not depend on API CORS. Local browser requests use an explicit loopback CORS origin, and access and refresh tokens live in browser memory for the life of the page. On request, the browser position centers the map and sorts stations by distance. API and tile requests use the viewed area.
A physical phone must use the PC's reachable network address rather than localhost. PostgreSQL is bound only to 127.0.0.1 (port 5433 on this workstation). The phone never receives database credentials or connects to PostgreSQL directly. Versioned migrations create the authentication, charging catalog, and vehicle contact schema. See the API contracts for [authentication](api/auth.md), [charging and station proposals](api/charging.md), and [vehicles and messages](api/vehicle-contact.md).

The web contact screen looks up a vehicle by VIN or Mexican plate through the authenticated API. For a unique plate registration, the API issues an expiring opaque token that binds the subsequent message to the requesting account and the same registration. The vehicle contact module uses the auth module's existing token encryption service for this binding.

The web registration form sends a Mexican plate and VIN. The API records the issuing region as unknown. Mexican plate registration, plate-only lookup, and token-based delivery for the same plate share a transaction lock.
The mobile app targets iOS and Android; an Android JavaScript export has passed, but this is not native/device verification.

The [station catalog import CLI](STATION_CATALOG_IMPORT.md) submits validated source listings through the administrator station route. PostgreSQL stores external listing identities in `station_sources` and links them to charging stations so retries can resolve to the original station.

## Agent workflow

```mermaid
flowchart TD
    User[User task] --> Assess[Coordinator: assess scope and risk]
    Assess --> NeedRouter{Unclear or high impact?}
    NeedRouter -->|Yes| ModelRouter[model_router: recommend model and effort]
    ModelRouter --> SelectModel[Coordinator: select available task model]
    NeedRouter -->|No| SelectModel
    SelectModel --> PolicyNeeded{Apple-sensitive task?}
    PolicyNeeded -->|Yes| IOSPolicy[ios_policy: current rules and applicability]
    IOSPolicy --> Route{Coordinator: assign role}
    PolicyNeeded -->|No| Route
    Route -->|Mobile or web| Frontend[frontend agent]
    Route -->|API| Backend[backend agent]
    Route -->|Cross-app| Contract[Agree on API contract]
    Contract --> Frontend
    Contract --> Backend
    Route -->|Root config or small docs task| Direct[Coordinator implements]
    Route -->|Information only| Answer[Answer directly]
    Frontend --> Validate[Coordinator: integrate and validate]
    Backend --> Validate
    Direct --> Validate
    Validate --> Release{App Store release or resubmission?}
    Release -->|Yes| IOSRelease[ios_policy: final iOS evidence review]
    IOSRelease --> ReviewNeeded{Substantial functional change?}
    Release -->|No| ReviewNeeded
    ReviewNeeded -->|Yes| Reviewer[reviewer: independent review]
    Reviewer --> Resolve[Coordinator: resolve findings and verify]
    ReviewNeeded -->|No| Docs[Record meaningful timeline milestone and check architecture]
    Resolve --> Docs
    Docs --> Report[Report roles, checks, documentation, and limits]
```

The coordinator automatically routes implementation tasks without requiring the user to name agents.
The coordinator assigns non-overlapping files and waits for review before closing substantial functional work.
Timeline maintenance and architecture checks are part of task completion. Diagrams change only when relationships or workflows change.
The model routing policy is documented in MODEL_ROUTING.md. Role and model selection are independent; the main chat model is unchanged. Model recommendations must be applied through supported spawn overrides and availability must be checked. ios_policy advises before Apple-sensitive changes and checks available evidence before App Store submissions; it is not a runtime component or approval guarantee. This workflow operates during active Codex tasks; it is not a background watcher or an npm command hook.

## Change rules

- Update the diagram when real modules or connections change; use actual implementation names.
- Convert a dashed connection to solid only after implementation and a successful real request.
- Add data stores or external services only when configured and implemented, and label unverified behavior.
- Record meaningful milestones in TIMELINE.md using BACKEND, FRONTEND, or SHARED.
- Keep runtime architecture separate from the agent collaboration workflow.
