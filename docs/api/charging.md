# Charging map and station proposals

The routes below use the `/api/v1` prefix. Write requests and proposal reads require an access token in `Authorization: Bearer <token>`. Administrator routes additionally require the database administrator role.

| Method and path | Access and input | Successful response |
| --- | --- | --- |
| `GET /connector-types` | Public | `200`, array of `{ id, label }` |
| `GET /stations` | Public. Optional viewport `south`, `west`, `north`, `east`, optional `limit` from 1 to 200, and optional `includeChargers=true` or `false` | `200`, array of station summaries, with `chargers` when requested |
| `GET /stations/statistics/mexico` | Public, no input | `200`, national and state catalog counts described below. `503` if the state boundaries are unavailable. |
| `GET /stations/statistics/mexico/:code` | Public. Two-digit INEGI state `code` | `200`, state counts and all of its station summaries, described below. `400` for a malformed code, `404` for an unknown state, `503` if the state boundaries are unavailable. |
| `GET /stations/favorites` | Signed in | `200`, station summaries favorited by the signed-in user, newest first, `Cache-Control: no-store` |
| `GET /stations/:id` | Public | `200`, station summary with individual chargers |
| `POST /stations/:id/favorite` | Signed in. UUID v4 `id`, no body | `201` with `{}`; idempotent |
| `DELETE /stations/:id/favorite` | Signed in. UUID v4 `id` | `204` without body; idempotent |
| `POST /stations` | Administrator. Station input with optional source metadata and confirmed station ID | `201`, station detail |
| `POST /stations/:id/chargers/:chargerId/reports` | Signed in. `{ status, durationMinutes? }` | `201` with `{ id, chargerId, status, reportedAt, occupiedUntil }` |
| `POST /station-proposals` | Signed in. Station input below | `201`, proposal |
| `GET /station-proposals` | Signed in | `200`, proposals belonging to the signed-in user |
| `GET /station-proposals/:id` | Signed in, proposal author | `200`, proposal |
| `GET /admin/station-proposals` | Administrator | `200`, pending proposals |
| `POST /admin/station-proposals/:id/review` | Administrator. `{ decision: "approve" }` or `{ decision: "reject" }` | `200`, reviewed proposal |

Public reads, including the photo lists and `GET /vehicle-catalog`, return `429` with `Retry-After` above 300 requests per minute and client address. National statistics allow 30 and state statistics 60. Counts are kept in memory per API process and module.

Favorites are private to the signed-in account. List items use the station summary shape without `chargers`. A malformed `id` returns `400`, a missing or expired access token returns `401`, and favoriting an unknown station returns `404`.

A station input contains `name`, `address`, numeric `latitude` and `longitude`, and `chargers`. Each charger has a `label`, a `connectorTypes` array of catalog IDs, and optional `latitude` and `longitude` together.

The administrator creation route also accepts `source: { provider, externalId, sourceUrl }`. The provider uses 1–32 lowercase ASCII letters, digits, or underscores. The external ID is case-sensitive and has a limit of 300 characters. The source URL is an absolute HTTP(S) URL without credentials and has a limit of 2,048 characters. Repeating the same provider and external ID returns the existing station detail with `201`. When supplying a source, an administrator can send an `existingStationId` UUID v4 to attach a confirmed match. Linking and replaying preserve station and charger data. Invalid input returns `400`, missing or insufficient authentication returns `401` or `403` respectively, a missing target returns `404`, and a source already linked to a different explicit target returns `409`.

A station summary contains `id`, `name`, `address`, `latitude`, `longitude`, `latestReportAt`, `nextStatusChangeAt`, `statusAsOf`, and `counts`. The counts group each charger's current status as `available`, `occupied`, `out_of_service`, or `unreported`. Detail responses add `chargers` with their individual status, latest report timestamp, and `occupiedUntil`. Timestamps use ISO 8601. `statusAsOf` is the database time used to evaluate expiration in that response. Clients can anchor countdowns to it to account for device clock skew. Reports are community observations and retain their displayed age until superseded.

When `includeChargers=true`, the list includes the same charger records as station detail. A station can match the viewport through its own point or a geocoded charger's point. The limit still counts stations. Charger coordinates are nullable. The map uses those coordinates for individual pins and keeps a station marker for chargers without a mapped point.

`durationMinutes` is optional and accepts an integer from 1 to 720 only when `status` is `occupied`. Invalid combinations return `400`. A timed report returns its expected end as `occupiedUntil`, computed from the database report time and duration. When that deadline passes, reads derive `available` from the expired latest report and keep its original `reportedAt`. A newer manual report always takes precedence. Occupied reports without a duration remain occupied until superseded. Detail `occupiedUntil` is `null` when there is no active timer, and summary `nextStatusChangeAt` is the earliest active deadline or `null`. Detail charger `availableByTimer` is true when an expired estimate accounts for the available status.

Proposals return `id`, `status`, the proposed `station`, `stationId` if approved, `createdAt`, and `reviewedAt` when decided. An approved proposal creates a station and its chargers atomically. Duplicate review attempts return `409`. The API allows three proposals per account in 24 hours, 30 reports per account per hour, and one report per account per charger per minute.

To grant or revoke the administrator role for a verified account, run `npm run admin:role -- grant <email>` or `npm run admin:role -- revoke <email>` from `backend` after building and running the migrations against the intended database.

Station responses also include `access_type` (public, private, restricted, unknown) and `pricing_type` (free, paid, mixed, unknown). These fields are maintained in PostgreSQL. The initial San Luis Potosi access classifications are venue-based estimates.

## Mexico dashboard

The public Next.js page `/mexico` reads `GET /api/stations/statistics/mexico` through the same-origin proxy. The API returns `{ chargerCount, stationCount, states }`. Each of the 32 entries in `states` contains a two-digit INEGI `code`, a Spanish display `name`, and integer `chargerCount` and `stationCount` values. Entries include zero counts and are ordered by descending charger count, then by name in Spanish.

National totals sum the state counts across the Plugi catalog, independent of map bounds and the map's 200-station limit. Each station's coordinates determine the entity for that station and all its chargers. A point on a shared border belongs to the entity with the lower INEGI code. Each charger counts once regardless of connectors or reports. Access and pricing classifications do not filter the totals. Stations outside the polygons and proposals that have not become stations do not contribute. Zero means no matching records in Plugi.

The page `/mexico/:code` reads `GET /api/stations/statistics/mexico/:code`, which returns `{ code, name, chargerCount, stationCount, stations }`. The counts match the state's entry in the national response. `stations` lists every station in the state as a station summary without `chargers`, ordered by descending charger count, then name in Spanish, then `id`. It has no 200-station limit or pagination. A state without stations returns zero counts and an empty array.

### Boundary source and refresh

Source: INEGI, Marco Geoestadístico, December 2025, [state GeoJSON service](https://www.inegi.org.mx/servicios/catalogoUnico.html). Plugi retains the geographic coordinates, islands and polygon holes, removes unrelated census attributes, and shortens selected display names. The data is packaged with the API. No runtime request to INEGI is needed.

To refresh from the repository root, download a fresh source file, verify its edition, then run the generator and rebuild the API.

```sh
curl -fsSL https://gaia.inegi.org.mx/wscatgeo/v2/geo/mgee/ -o /tmp/plugi-inegi-mgee.json
python3 scripts/build-mexico-states.py /tmp/plugi-inegi-mgee.json
npm run build:backend
```

The December 2025 source file has SHA-256 `170c3ea5ff472f08ece97970dc90ad4ba8c6f503e33859655f315091c105cc91`. The web map outlines in `web/src/data/mexico-map` are simplified drawings of the same packaged polygons, without remote islands. They never determine a station's state. After refreshing the boundaries, regenerate them with `python3 scripts/build-mexico-map.py` and rebuild the web app.

When refreshing the boundary edition, update the dashboard credit and this record and rerun the geography tests.
