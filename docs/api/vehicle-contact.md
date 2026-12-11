# Vehicles and charging messages

The routes below use the `/api/v1` prefix and require an access token in `Authorization: Bearer <token>`. The admin routes additionally require the database administrator role.

| Method and path | Input | Successful response |
| --- | --- | --- |
| `GET /vehicles` | None | `200` with `{ vehicles }` containing only the caller's vehicles |
| `POST /vehicles` | `{ vin }`, `{ plate }`, `{ plate, plateCountry, plateRegion }`, or either plate form with `vin` | `201` with the registered vehicle |
| `DELETE /vehicles/:id` | None | `204` |
| `POST /vehicle-contact/lookup` | `{ plate }`, `{ vin }`, or `{ plate, plateCountry, plateRegion }` | `200` with `{ registered: boolean }`. A successful plate-only lookup also includes `contactToken`. |
| `POST /vehicle-contact` | `{ contactToken, message? }`, `{ vin, message? }`, or `{ plate, plateCountry, plateRegion, message? }` | `202` with `{ accepted: true }` |
| `GET /vehicle-contact/conversations` | Optional `before` UUID | `200` with `{ conversations }`, newest first and up to 50 |
| `GET /vehicle-contact/conversations/:id` | Optional `before` message UUID | `200` with `{ id, messages }`, up to 100 messages in chronological order |
| `POST /vehicle-contact/conversations/:id/replies` | `{ message }` | `201` with the message |
| `POST /vehicle-contact/conversations/:id/block` | None | `204` |
| `POST /vehicle-contact/messages/:id/report` | `{ reason: "abuse" \| "spam" \| "other" }` | `204` |
| `GET /admin/vehicle-contact/reports` | None | `200` with `{ reports }` |
| `POST /admin/vehicle-contact/reports/:id/resolve` | `{ action: "dismiss" \| "hide" \| "suspend" }` | `204` |

Each vehicle includes its UUID `id`, `vin`, `plate`, `plateCountry`, and `plateRegion`. A registration needs a VIN, a plate, or both. Omitted identifiers are stored and returned as `null`; `plate`, `plateCountry`, and `plateRegion` are either all null or all non-null. A body without a plate or VIN returns `400` with `Provide a plate or VIN.`; partial jurisdiction or invalid values also return `400`. Registration attempts are charged against the hourly budget before validation. VIN lookups and contacts match only registrations with that VIN; plate lookups, plate contact tokens, and qualified plate contacts match only registrations with a plate. The Next.js web app and iOS forms accept a Mexican-issued plate, a VIN, or both; the legacy Expo web form still requires both. When a signed-in user has a private EV profile with an identifier that is not yet registered, the clients offer to register that identifier for driver contact after an explicit confirmation; nothing is registered automatically. When a plate is sent without `plateCountry` and `plateRegion`, with or without a VIN, the API sets `plateCountry` to `MX` and `plateRegion` to an empty string for an unknown issuing region. Qualified registrations require both jurisdiction fields. A Mexican plate registered without a region conflicts with any other Mexican registration of the same plate in either order. Qualified registrations can still distinguish matching plate text by issuing region. Vehicle ownership is self-declared. Registration returns a generic `409` on an identifier conflict. A verified claim and a dispute process are pending for public use.

The web contact form accepts an exact plate or VIN entered manually. Plate-only lookup searches Mexican registrations across issuing regions. It reports unavailable when the plate is missing, matches multiple registrations, or cannot be contacted. VIN lookup supports any issuing country. A record opted out through the original API remains excluded until its owner deletes it and registers the vehicle again.

After successful plate-only lookup, send the opaque `contactToken` with the message. It expires after 10 minutes and is tied to the requesting account and the registration found by the lookup. The send route checks the match again before delivery. Invalidated matches receive the generic accepted response. Lookup responses use `Cache-Control: no-store`. Camera input is planned.

The initial message can be omitted to use the charging-time prompt. Custom messages and replies are plain text and limited to 500 characters. Sending a request needs no active charging session. The accepted response is identical whether a matching vehicle received the request or not. The sender can see the conversation after a reply. The other party's profile, identifiers, and vehicle data are private.

A conversation summary has `id`, `updatedAt`, and `latestMessage`. The preview is `{ body, mine }` for the most recent visible message or `null` when no visible message remains. The preview body contains up to 140 characters. Hidden messages are excluded, and inbox and thread responses use `Cache-Control: no-store`. A full thread message has `id`, `body`, `mine`, and `createdAt`.

Blocking prevents future messages from the blocked account. Reports go to the administrator queue. Lookup allows up to 10 attempts per account and 40 per source IP per hour. The API also allows up to 10 registration attempts, 10 initial contact attempts, and 60 replies per hour per account. The contact route suppresses repeat pending requests from the same sender to the same recipient for 24 hours and limits a recipient to 10 new requests per hour.

Clients can poll the conversation routes for messages. To fetch older pages, pass the last conversation's ID or the oldest returned message's ID as `before`.
