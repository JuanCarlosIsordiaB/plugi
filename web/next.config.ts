import type { NextConfig } from "next";
import { mapStyleUrl } from "./src/components/home/mapStyle";

const production = process.env.NODE_ENV === "production";
const google = "https://accounts.google.com/gsi/";
// The browser uploads photos straight to storage. Like every value here, this is read at build time.
const photoUploads = process.env.PHOTO_UPLOAD_ORIGIN?.trim() || (production ? "https://*.r2.cloudflarestorage.com" : "http://127.0.0.1:9000");

// Pages are prerendered, so a per-request nonce is not possible and Next.js inline scripts need
// 'unsafe-inline'. The policy still limits where scripts load from and where data can be sent.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${production ? "" : " 'unsafe-eval'"} ${google}client`,
  `style-src 'self' 'unsafe-inline' ${google}style`,
  `img-src 'self' data: blob: https: ${photoUploads}`,
  `connect-src 'self' ${new URL(mapStyleUrl()).origin} ${photoUploads} ${google}`,
  `frame-src ${google}`,
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          // Browsers ignore this header over plain HTTP, so local `next start` is unaffected.
          ...(production ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "geolocation=(self), camera=(self), microphone=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
