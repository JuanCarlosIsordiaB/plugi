// Backend routes the browser may reach through /api/*. Anything else, including token-issuing auth routes
// (handled by /api/session/*) and every admin route not listed below, is rejected before it reaches the API.
// Administrator access is enforced by the API on each request (non-administrators get 403).

type Method = "GET" | "POST" | "PUT" | "DELETE";

export interface ProxyRule {
  pattern: RegExp;
  methods: readonly Method[];
  /** Send the session's access token (and refresh it on expiry). */
  session: boolean;
  /** A public read that only personalizes for signed-in viewers: if the session can't be refreshed, ask anonymously. */
  publicRead?: boolean;
  /** Forward the x-challenge-id request header. */
  challenge?: boolean;
  /** A successful call revokes the current session, so clear the session cookies afterwards. */
  endsSession?: boolean;
}

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

const rules: ProxyRule[] = [
  { pattern: /^connector-types$/, methods: ["GET"], session: false },
  { pattern: /^stations$/, methods: ["GET"], session: false },
  { pattern: /^stations\/statistics\/mexico$/, methods: ["GET"], session: false },
  { pattern: /^stations\/statistics\/mexico\/\d{2}$/, methods: ["GET"], session: false },
  { pattern: /^stations\/favorites$/, methods: ["GET"], session: true },
  // Signed-in viewers get their own photo counts and exclude blocked authors; signed-out calls send no token.
  { pattern: new RegExp(`^stations/${uuid}$`), methods: ["GET"], session: true, publicRead: true },
  { pattern: new RegExp(`^stations/${uuid}/favorite$`), methods: ["POST", "DELETE"], session: true },
  { pattern: new RegExp(`^stations/${uuid}/chargers/${uuid}/reports$`), methods: ["POST"], session: true },
  { pattern: new RegExp(`^stations/${uuid}/chargers/${uuid}/photos$`), methods: ["GET"], session: true, publicRead: true },
  { pattern: new RegExp(`^stations/${uuid}/chargers/${uuid}/photos/uploads$`), methods: ["POST"], session: true },
  { pattern: new RegExp(`^stations/${uuid}/chargers/${uuid}/photos/${uuid}/complete$`), methods: ["POST"], session: true },
  { pattern: new RegExp(`^stations/${uuid}/chargers/${uuid}/photos/${uuid}$`), methods: ["DELETE"], session: true },
  { pattern: new RegExp(`^stations/${uuid}/photos$`), methods: ["GET"], session: true, publicRead: true },
  { pattern: new RegExp(`^stations/${uuid}/photos/uploads$`), methods: ["POST"], session: true },
  { pattern: new RegExp(`^stations/${uuid}/photos/${uuid}/complete$`), methods: ["POST"], session: true },
  { pattern: new RegExp(`^stations/${uuid}/photos/${uuid}$`), methods: ["DELETE"], session: true },
  { pattern: new RegExp(`^photos/${uuid}/(reports|block-author)$`), methods: ["POST"], session: true },
  { pattern: /^station-proposals$/, methods: ["GET", "POST"], session: true },
  { pattern: new RegExp(`^station-proposals/${uuid}$`), methods: ["GET"], session: true },
  { pattern: /^account\/profile$/, methods: ["GET", "PUT"], session: true },
  { pattern: /^account\/profile\/password$/, methods: ["PUT"], session: true, endsSession: true },
  { pattern: /^account\/sessions$/, methods: ["GET"], session: true },
  { pattern: /^account\/sessions\/delete-all$/, methods: ["POST"], session: true, endsSession: true },
  { pattern: new RegExp(`^account/sessions/${uuid}$`), methods: ["DELETE"], session: true },
  { pattern: /^account\/2fa\/enable$/, methods: ["POST"], session: true },
  { pattern: /^account\/2fa\/(verify|disable)\/\d{6}$/, methods: ["POST"], session: true },
  { pattern: /^account\/blocked-users$/, methods: ["GET"], session: true },
  { pattern: new RegExp(`^account/blocked-users/${uuid}$`), methods: ["DELETE"], session: true },
  { pattern: /^account\/terms$/, methods: ["POST"], session: true },
  { pattern: /^account\/delete$/, methods: ["POST"], session: true, endsSession: true },
  { pattern: /^account\/vehicle$/, methods: ["GET", "PUT", "DELETE"], session: true },
  { pattern: /^vehicle-catalog$/, methods: ["GET"], session: false },
  { pattern: /^vehicles$/, methods: ["GET", "POST"], session: true },
  { pattern: new RegExp(`^vehicles/${uuid}$`), methods: ["DELETE"], session: true },
  { pattern: /^vehicle-contact(\/lookup)?$/, methods: ["POST"], session: true },
  { pattern: /^vehicle-contact\/conversations$/, methods: ["GET"], session: true },
  { pattern: new RegExp(`^vehicle-contact/conversations/${uuid}$`), methods: ["GET"], session: true },
  { pattern: new RegExp(`^vehicle-contact/conversations/${uuid}/(replies|block)$`), methods: ["POST"], session: true },
  { pattern: new RegExp(`^vehicle-contact/messages/${uuid}/report$`), methods: ["POST"], session: true },
  { pattern: /^complaints$/, methods: ["POST"], session: true },
  // Administration panel. List exact routes only; other admin routes stay unreachable.
  { pattern: /^admin\/overview$/, methods: ["GET"], session: true },
  { pattern: /^admin\/users$/, methods: ["GET"], session: true },
  { pattern: new RegExp(`^admin/users/${uuid}$`), methods: ["GET"], session: true },
  { pattern: new RegExp(`^admin/users/${uuid}/suspensions$`), methods: ["POST"], session: true },
  { pattern: /^admin\/stations$/, methods: ["GET"], session: true },
  { pattern: /^admin\/complaints$/, methods: ["GET"], session: true },
  { pattern: new RegExp(`^admin/complaints/${uuid}/resolve$`), methods: ["POST"], session: true },
  { pattern: /^admin\/station-proposals$/, methods: ["GET"], session: true },
  { pattern: new RegExp(`^admin/station-proposals/${uuid}/review$`), methods: ["POST"], session: true },
  { pattern: /^admin\/vehicle-contact\/reports$/, methods: ["GET"], session: true },
  { pattern: new RegExp(`^admin/vehicle-contact/reports/${uuid}/resolve$`), methods: ["POST"], session: true },
  { pattern: /^admin\/photos$/, methods: ["GET"], session: true },
  { pattern: new RegExp(`^admin/photos/${uuid}/review$`), methods: ["POST"], session: true },
  { pattern: /^admin\/photo-reports$/, methods: ["GET"], session: true },
  { pattern: new RegExp(`^admin/photo-reports/${uuid}/resolve$`), methods: ["POST"], session: true },
  { pattern: /^auth\/session$/, methods: ["GET"], session: true },
  { pattern: /^auth\/providers$/, methods: ["GET"], session: false },
  { pattern: /^auth\/forgot-password$/, methods: ["POST"], session: false },
  { pattern: /^auth\/reset-password\/challenge$/, methods: ["GET"], session: false, challenge: true },
  { pattern: /^auth\/reset-password\/verify\/[0-9a-f]{64}$/, methods: ["GET"], session: false, challenge: true },
  { pattern: /^auth\/reset-password\/[0-9a-f]{64}$/, methods: ["POST"], session: false, challenge: true },
  { pattern: /^auth\/verify-email\/challenge$/, methods: ["GET"], session: false, challenge: true },
  { pattern: /^auth\/2fa\/challenge$/, methods: ["GET"], session: false, challenge: true },
];

const SEGMENT = /^[A-Za-z0-9_-]{1,128}$/;

/** Validates catch-all segments and returns the backend path with its matching rule. */
export function matchRoute(segments: readonly string[], method: string): { path: string; rule: ProxyRule } | "not-found" | "method" {
  if (segments.length === 0 || segments.length > 8 || !segments.every((segment) => SEGMENT.test(segment))) return "not-found";
  const path = segments.join("/");
  const rule = rules.find((candidate) => candidate.pattern.test(path));
  if (!rule) return "not-found";
  if (!(rule.methods as readonly string[]).includes(method)) return "method";
  return { path, rule };
}
