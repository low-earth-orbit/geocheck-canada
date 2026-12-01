// Copies runtime files from npm packages into public/ so the static site can load them.
// Runs before dev and build; the copies are git-ignored.
// - Map outlines: world-atlas (ISC), a redistribution of Natural Earth 1:50m countries (public domain).
// - MapLibre's web worker (BSD-3-Clause). Bundlers rename it, so MapLibre can't find it on its own;
//   the map sets its URL explicitly. Saved as .js so any static host serves a JavaScript MIME type.
import { copyFileSync, mkdirSync } from "node:fs";

mkdirSync("public/data", { recursive: true });
mkdirSync("public/vendor", { recursive: true });
copyFileSync("node_modules/world-atlas/countries-50m.json", "public/data/countries-50m.json");
copyFileSync("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", "public/vendor/maplibre-gl-worker.js");
