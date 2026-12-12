# Administration and complaints

The routes use the `/api/v1` prefix and require `Authorization: Bearer <accessToken>`. Every `admin/*` route also requires the database administrator role (`auth_users.is_admin`), checked by the API on each request. Responses use `Cache-Control: no-store`. Errors use the standard `{ statusCode, message, error }` body.

| Method and path | Input | Successful response |
| --- | --- | --- |
| `POST /complaints` | Signed in. `{ category, message, stationId? }` | `201` with `{ id, createdAt }` |
| `GET /admin/overview` | None | `200`, overview below |
| `GET /admin/users` | `q?`, `before?` | `200` with `{ users, nextCursor }`, newest accounts first |
| `GET /admin/users/:id` | None | `200`, user detail |
| `POST /admin/users/:id/suspensions` | `{ scope: "contact" \| "photos", suspended: boolean }` | `200`, updated user detail |
| `GET /admin/stations` | `q?`, `before?` | `200` with `{ stations, nextCursor }`, ordered by name, then ID |
| `GET /admin/complaints` | `status=open\|resolved` (default `open`), `before?` | `200` with `{ complaints, nextCursor }`; open complaints oldest first, resolved complaints most recently resolved first |
| `POST /admin/complaints/:id/resolve` | `{ note? }` | `204` |

The panel also uses the existing [station proposal](charging.md), [message report](vehicle-contact.md), and [photo moderation](charger-photos.md) administrator routes.

## Shapes

Timestamps are ISO 8601 strings. IDs are UUID v4.

```ts
interface Overview {
  users: { total: number; newLast7Days: number; suspended: number }; // suspended: distinct accounts with any suspension
  stations: number;
  chargers: number;
  statusReportsLast24Hours: number;
  pending: {
    proposals: number;
    complaints: number;
    messageReports: number;
    photoReports: number;
    heldPhotos: number;
  };
}

interface AdminUserSummary {
  id: string;
  name: string;
  lastName: string | null;
  email: string;
  isAdmin: boolean;
  createdAt: string;
  lastActiveAt: string | null; // latest use of a session that has not expired
  suspensions: { contact: boolean; photos: boolean };
}

interface AdminUserDetail extends AdminUserSummary {
  country: string | null;
  language: string | null;
  twoFactorEnabled: boolean;
  signInMethods: ("password" | "google" | "apple")[];
  counts: {
    activeSessions: number;
    statusReports: number;
    proposals: number;
    photos: number;
    contactVehicles: number;
    complaints: number;
  };
}

interface AdminStation {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  accessType: "public" | "private" | "restricted" | "unknown";
  pricingType: "free" | "paid" | "mixed" | "unknown";
  chargerCount: number;
  counts: { available: number; occupied: number; out_of_service: number; unreported: number };
  latestReportAt: string | null;
  sources: { provider: string; sourceUrl: string }[];
  openComplaints: number;
}

interface AdminComplaint {
  id: string;
  category: "station" | "account" | "app" | "other";
  message: string;
  createdAt: string;
  author: { id: string; name: string; email: string };
  station: { id: string; name: string } | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
}
```

## Rules

- **Pagination:** pages hold 50 items. Send `nextCursor` (the last item's ID, or `null` on the last page) as `before` with the same filters. An unknown cursor returns `400`.
- **Search:** `q` is trimmed, limited to 100 characters, case-insensitive, and matched literally, so `%` and `_` are ordinary characters. Users match by name, last name, full name, or email. Stations match by name or address. A blank `q` means no filter.
- **Suspensions:** `contact` stops the account from sending and receiving driver messages. `photos` stops uploads and hides the account's published photos, as the photo moderation action does. Lifting a photo suspension restores uploads; hidden photos stay hidden until they are reviewed. Repeating a request is idempotent. Suspending your own account or another administrator returns `400`. Lifting is always allowed, because the photo and message queues do not identify authors and can suspend an administrator.
- **Complaints:** `message` is plain text from 1 to 2,000 characters after trimming; line breaks are allowed and other control characters are rejected. `stationId` is accepted with any category; an unknown station returns `404`. The limit is 5 per account in 24 hours, then `429`.
- **Resolution:** the optional `note` has the same text rules, with a limit of 500 characters. It is internal and the author is not notified. Resolving twice returns `409`.
- Unknown fields and malformed values return `400`, a missing or expired token `401`, a non-administrator `403`, and an unknown user or complaint `404`.

## Privacy

Administrator responses never include password hashes, two-factor secrets, tokens, license plates, VINs, or conversations. Vehicles appear only as a count. Photo moderation keeps its author pseudonyms. Complaints are deleted with their author's account. If a station is removed, its complaints remain without the station reference.
