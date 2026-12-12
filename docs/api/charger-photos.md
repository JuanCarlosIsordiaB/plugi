# Charger photos, photo moderation, and account deletion

Status: IMPLEMENTED in the API, Next.js, SwiftUI, and Expo native clients. The backend is verified against PostgreSQL and MinIO. Expo native runtime and physical cameras remain unverified.

Charger photos show what a charger looks like. They belong to a charger (not to the station gallery), stay until the author deletes them or moderation removes them, and are presented newest first in a story-style viewer. Photos publish immediately after an automatic content filter. Users can report photos and block authors; administrators can hide photos and suspend uploads.

All routes use the `/api/v1` prefix. "Signed in" means `Authorization: Bearer <accessToken>`. Errors use the standard `{ statusCode, message, error }` body.

## Photo object

```json
{
  "id": "uuid",
  "chargerId": "uuid",
  "stationId": "uuid",
  "status": "published",
  "imageUrl": "https://…/photos/<id>/1600.webp",
  "thumbnailUrl": "https://…/photos/<id>/400.webp",
  "width": 1600,
  "height": 1200,
  "createdAt": "ISO 8601",
  "mine": false
}
```

`status` is `processing`, `published`, `held`, `blocked`, or `hidden`. Non-authors only ever receive `published` photos. Authors also see their own `processing`, `held`, and `blocked` photos. `imageUrl` and `thumbnailUrl` are public CDN URLs for published photos and short-lived signed URLs otherwise; both are `null` while `processing`. The API never exposes another user's ID, name, or email in photo responses.

## Routes

| Method and path | Access and input | Successful response |
| --- | --- | --- |
| `GET /stations/:id/chargers/:chargerId/photos` | Public; signed-in viewers also get their own non-published photos and exclude authors they blocked. Optional `?before=<photoId>`, page size 30 | `200`, `{ photos: Photo[] }`, newest first |
| `GET /stations/:id` (existing) | unchanged contract plus, per charger, `photoCount` (published, excluding blocked authors for signed-in viewers) and `latestPhotoThumbnailUrl` (nullable) | `200` |
| `POST /stations/:id/chargers/:chargerId/photos/uploads` | Signed in. `{ contentType: "image/jpeg" \| "image/png" \| "image/webp", bytes: 1..10485760 }` (`image/heic` returns `400` until the server image library can decode HEVC; clients re-encode to JPEG) | `201`, `{ photoId, uploadUrl, uploadHeaders, expiresAt }`. The client must `PUT` the exact bytes to `uploadUrl` with `uploadHeaders` (signed `Content-Type` and `Content-Length`) within 5 minutes |
| `POST /stations/:id/chargers/:chargerId/photos/:photoId/complete` | Signed in, author only | `200`, Photo (`published`, `held`, or `blocked`) |
| `DELETE /stations/:id/chargers/:chargerId/photos/:photoId` | Signed in, author only | `204` |
| `POST /stations/:id/chargers/:chargerId/reports` (existing) | Existing body plus optional `photoId` (an uploaded, completed photo by the same author for the same charger) | `201`, existing response plus `photoId` (nullable) |
| `POST /photos/:photoId/reports` | Signed in. `{ reason: "abuse" \| "spam" \| "inappropriate" \| "privacy" \| "other" }` | `204`; repeating is idempotent per reporter |
| `POST /photos/:photoId/block-author` | Signed in, not the author | `204`; the author's photos disappear for this viewer |
| `GET /account/blocked-users` | Signed in | `200`, `{ blocked: [{ id, label, blockedAt }] }` where `id` is an opaque block ID and `label` is a non-identifying description such as "Photo author" |
| `DELETE /account/blocked-users/:blockId` | Signed in | `204` |
| `POST /account/terms` | Signed in. `{ version: "photos-2026-12" }` | `204` |
| `POST /account/delete` | Signed in. `{ password }` for password accounts, plus `{ code }` (6-digit authenticator code) when two-factor authentication is enabled; provider-only accounts send `{}` and must have signed in within the last 10 minutes | `204`; every session is revoked |
| `GET /admin/photos` | Administrator. `?status=held\|blocked\|hidden\|published&reported=true` | `200`, `{ photos: [Photo + authorLabel + reportCount] }`, newest first, at most 100, never `processing`. `authorLabel` is a pseudonym such as `Author 1a2b3c4d`; `reportCount` counts open reports |
| `POST /admin/photos/:photoId/review` | Administrator. `{ action: "publish" \| "hide" \| "suspend_author", note? }` | `200`, Photo |
| `GET /admin/photo-reports` | Administrator | `200`, `{ reports: [{ id, reason, createdAt, photo }] }` |
| `POST /admin/photo-reports/:reportId/resolve` | Administrator. `{ action: "dismiss" \| "hide" \| "suspend_author" }` | `204` |

### Status codes

Route-specific details:

- `428` bodies include `termsVersion: "photos-2026-12"`.
- `complete`: `400` "Upload the photo before completing it." when the object is missing (the photo stays retryable), `400` when the uploaded size differs from the declared size or the bytes do not match the declared type, `409` "Photo is already completed." when the photo was already completed or another completion is running (the claim expires after 2 minutes), `404` for hidden photos.
- `complete` returns `403` "Photo uploads are suspended for this account." when the author was suspended while the photo was processing; the photo becomes `hidden`.
- Report and block-author: `403` on your own photo, `404` for unknown or non-published photos.
- Report `photoId` accepts the author's own `published`, `held`, or `blocked` photo for the same charger; anything else is `400`.
- `POST /account/delete`: wrong or missing password, or wrong or missing two-factor code, `400`; provider-only accounts whose sign-in is older than 10 minutes `403`; concurrent deletion `409`; more than 5 attempts per 5 minutes per IP `429`. `401` only means a missing or invalid access token.
- Public reads (`GET /stations/:id`, photo list) treat a malformed or expired bearer token as anonymous; `GET /stations/:id` responds with `Cache-Control: no-store`. Station list routes do not carry photo fields.
- `?before=` must be the UUID v4 of a photo in the same list; an unknown cursor returns `400`. Unknown query fields return `400`.
- Administrator `hide` and `suspend_author` resolve every open report on that photo.

General:

- `400` invalid input, invalid image bytes, or a `photoId` that cannot be attached to the report.
- `401` missing or expired token; `403` upload suspension, non-author action, or non-administrator.
- `404` unknown station, charger, photo, or block.
- `409` completing an already completed photo; account deletion while a deletion is already running.
- `413` declared or uploaded size above 10 MiB.
- `428` the current photo terms version has not been accepted.
- `429` more than 20 uploads per account in 24 hours or 5 photo reports per minute.
- `503` storage unavailable. A content filter outage does not fail the request; the photo becomes `held`.

## Processing and moderation

1. `uploads` creates a `processing` row and an object key under `uploads/<photoId>` with a presigned `PUT` bound to the declared type and size. A storage lifecycle rule deletes `uploads/` objects after 24 hours: local MinIO configures it in `compose.yaml`; Cloudflare R2 needs the same rule configured manually before release.
2. `complete` reads the original, rejects non-images by sniffing bytes, decodes HEIC/JPEG/PNG/WebP, applies orientation, strips all metadata, writes `photos/<photoId>/1600.webp` and `photos/<photoId>/400.webp`, and deletes the original.
3. The 1600px derivative is sent to the content filter (Google Cloud Vision SafeSearch in production; a deterministic local stub in development and tests). `LIKELY` or `VERY_LIKELY` adult, violence, or racy content sets `blocked`; otherwise `published`. Filter errors or timeouts set `held` for administrator review. Photos are never published without a filter decision or an administrator action.
4. Clients re-encode images before upload so original EXIF and GPS data never leave the device; the server strips metadata again.
5. Published derivatives live under the public `photos/<id>/{1600,400}.webp` prefix; held, blocked, and hidden derivatives live under the private `held/<id>/` prefix and are served with 15-minute signed URLs. Moderation moves objects between the prefixes before the database change commits. Public derivatives are cached for 600 seconds; there is no CDN purge yet. Hidden and blocked photos are removed from the public prefix immediately. Database rows for hidden and blocked photos are kept 90 days for moderation audit, then purged.
6. Suspended authors receive `403` on `uploads` and their published photos become `hidden`.

## Account deletion

`POST /account/delete` deletes the user and associated data in one transaction: sessions, auth challenges, provider identities, station proposals, favorites, private vehicle, contact vehicles and conversations they own, photos, photo reports and complaints they filed, blocks in both directions, and terms acceptances. Charger status reports keep their history with `reporter_id = NULL` (existing `ON DELETE SET NULL`). Object deletions are queued in `storage_deletions` and retried until R2 confirms; the API responds after the database commit. For Sign in with Apple accounts the backend revokes the stored Apple refresh token through the Sign in with Apple REST API; this requires exchanging `authorizationCode` at sign-in and storing the encrypted refresh token.

## Configuration names

`R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `PHOTOS_PUBLIC_BASE_URL`, `PHOTO_FILTER` (`google` or `stub`), `GOOGLE_VISION_API_KEY` (or service-account credentials), and the existing `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `APPLE_BUNDLE_ID` for Apple token exchange and revocation. Local development uses MinIO from `compose.yaml`.
