// Copies MapLibre's self-contained module worker into public/ so the browser can load it same-origin.
// MapLibre's ESM build looks for the worker next to its own chunk, which bundlers do not emit.
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const pkgPath = require.resolve("maplibre-gl/package.json", { paths: [root] });
const { version } = JSON.parse(readFileSync(pkgPath, "utf8"));
const target = join(root, "public", "maplibre");
mkdirSync(target, { recursive: true });
copyFileSync(join(dirname(pkgPath), "dist", "maplibre-gl-worker.mjs"), join(target, "maplibre-gl-worker.mjs"));
console.log(`Copied maplibre-gl ${version} worker to public/maplibre/`);
