// Draws the logo, icons and share banners, and writes them where the site serves them.
//
//   npm run build && npm run brand
//
// The mark is a survey point (a circle with a dot in the middle) with a maple leaf as its north mark.
// The circle, the point and the north mark borrow from the circle, crosshairs and compass points of
// the UNB Geodesy and Geomatics Engineering crest; the leaf is the Canadian part.
//
// PNGs are rendered in Playwright's Chromium with the Inter font that `next build` downloaded into out/,
// so the banners use the same type as the site. The outputs are committed; run this again only when
// the design changes.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { feature } from "topojson-client";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const at = (...p) => join(ROOT, ...p);

const BLUE = "#2b63d9";
const BLUE_DARK_THEME = "#7aa7ff";
const RED = "#d52b1e";
const INK = "#1d2330";
const INK2 = "#3d4555";
const TINT = "#e8eefb";

// The maple leaf of the national flag (public domain): 3720 units wide, centred on x = 4800, from y = 400
// to the notches at y = 3567, and its stem on to y = 4430. LEAF leaves the stem out: it is what cuts the
// ring, so the cut follows the leaf and the thin stem stands in the ring's opening clear of the centre point.
const LEAF_STEM =
  "M4890 4430l-45-863a95 95 0 0 1 111-98l859 151-116-320a65 65 0 0 1 20-73l941-762-212-99a65 65 0 0 1-34-79l186-572-542 115a65 65 0 0 1-73-38l-105-247-423 454a65 65 0 0 1-111-57l204-1052-327 189a65 65 0 0 1-91-27l-332-652-332 652a65 65 0 0 1-91 27l-327-189 204 1052a65 65 0 0 1-111 57l-423-454-105 247a65 65 0 0 1-73 38l-542-115 186 572a65 65 0 0 1-34 79l-212 99 941 762a65 65 0 0 1 20 73l-116 320 859-151a95 95 0 0 1 111 98l-45 863z";
const LEAF =
  "M4845 3567a95 95 0 0 1 111-98l859 151-116-320a65 65 0 0 1 20-73l941-762-212-99a65 65 0 0 1-34-79l186-572-542 115a65 65 0 0 1-73-38l-105-247-423 454a65 65 0 0 1-111-57l204-1052-327 189a65 65 0 0 1-91-27l-332-652-332 652a65 65 0 0 1-91 27l-327-189 204 1052a65 65 0 0 1-111 57l-423-454-105 247a65 65 0 0 1-73 38l-542-115 186 572a65 65 0 0 1-34 79l-212 99 941 762a65 65 0 0 1 20 73l-116 320 859-151a95 95 0 0 1 111 98z";
const leafAt = (cx, cy, h, attrs, d = LEAF) =>
  `<path ${attrs} transform="translate(${cx} ${cy}) scale(${+(h / 4030).toFixed(6)}) translate(-4800 -2415)" d="${d}"/>`;

/**
 * The mark on a 48 × 48 grid: ring and centre point in blue, leaf in red. The ring is cut where the
 * leaf crosses it (a mask, not a white outline), so the mark works on any background.
 * `id` keeps mask ids unique when several marks share a page.
 */
function markBody({ blue = BLUE, red = RED, id = "gc" } = {}) {
  return (
    `<mask id="${id}-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="48">` +
    `<rect width="48" height="48" fill="#fff"/>` +
    leafAt(24, 13, 19, `fill="#000" stroke="#000" stroke-width="800" stroke-linejoin="round"`) +
    `</mask>` +
    `<g mask="url(#${id}-cut)"><circle cx="24" cy="27.6" r="16" fill="none" stroke="${blue}" stroke-width="3.6"/>` +
    `<circle cx="24" cy="27.6" r="4.2" fill="${blue}"/></g>` +
    leafAt(24, 13, 19, `fill="${red}"`, LEAF_STEM)
  );
}

const svgDoc = (w, h, body, viewBox = `0 0 ${w} ${h}`) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${viewBox}">${body}</svg>\n`;

// Favicon: no tile, so it sits on the browser's own tab colour; a lighter blue on dark tabs.
const FAVICON =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">` +
  `<style>svg{color:${BLUE}}@media (prefers-color-scheme:dark){svg{color:${BLUE_DARK_THEME}}}</style>` +
  markBody({ blue: "currentColor" }) +
  `</svg>\n`;

/** The mark on a white tile, for home-screen icons. `pad` is the share of the side left empty around it. */
const tile = (size, pad) => {
  const inner = size * (1 - 2 * pad);
  return svgDoc(
    size,
    size,
    `<rect width="${size}" height="${size}" fill="#fff"/>` +
      `<g transform="translate(${(size - inner) / 2} ${(size - inner) / 2}) scale(${inner / 48})">${markBody()}</g>`,
  );
};

// ---------- Canada, for the banners ----------

/** Lambert conformal conic (sphere), standard parallels 49° and 77° N, central meridian 95° W: the usual map of Canada. */
function lcc() {
  const r = Math.PI / 180;
  const p1 = 49 * r, p2 = 77 * r, p0 = 40 * r, l0 = -95 * r;
  const n = Math.log(Math.cos(p1) / Math.cos(p2)) / Math.log(Math.tan(Math.PI / 4 + p2 / 2) / Math.tan(Math.PI / 4 + p1 / 2));
  const F = (Math.cos(p1) * Math.tan(Math.PI / 4 + p1 / 2) ** n) / n;
  const rho = (p) => F / Math.tan(Math.PI / 4 + p / 2) ** n;
  const rho0 = rho(p0);
  return ([lon, lat]) => {
    const t = n * (lon * r - l0);
    const q = rho(lat * r);
    return [q * Math.sin(t), -(rho0 - q * Math.cos(t))];
  };
}

/** Canada's outline as an SVG path fitted into `box`, and a function that places a lon/lat in the same frame. */
function canada(box) {
  const topo = JSON.parse(readFileSync(at("node_modules/world-atlas/countries-50m.json"), "utf8"));
  const ca = feature(topo, topo.objects.countries).features.find((f) => f.properties.name === "Canada");
  const proj = lcc();
  const polys = ca.geometry.type === "Polygon" ? [ca.geometry.coordinates] : ca.geometry.coordinates;
  const rings = [];
  for (const poly of polys) {
    const outer = poly[0].map(proj);
    // Leave out the smallest islands: at banner size they only add specks.
    let a = 0;
    for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) a += outer[j][0] * outer[i][1] - outer[i][0] * outer[j][1];
    if (Math.abs(a / 2) < 2e-5) continue;
    rings.push(outer);
  }
  const xs = rings.flat().map((p) => p[0]), ys = rings.flat().map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min(box.w / (x1 - x0), box.h / (y1 - y0));
  const ox = box.x + (box.w - (x1 - x0) * k) / 2, oy = box.y + (box.h - (y1 - y0) * k) / 2;
  const fit = ([x, y]) => [ox + (x - x0) * k, oy + (y - y0) * k];
  const d = rings
    .map((ring) => {
      const pts = [];
      let last = null;
      for (const p of ring.map(fit)) {
        if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 0.6) continue;
        pts.push(p);
        last = p;
      }
      return pts.length < 3 ? "" : "M" + pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("L") + "Z";
    })
    .join("");
  return { d, place: (lonlat) => fit(proj(lonlat)) };
}

// A traverse across the country, Vancouver to St. John's. Fredericton, home of UNB's geodesy and
// geomatics department, is the red point.
const STATIONS = [
  [-123.12, 49.28], [-114.07, 51.05], [-104.61, 50.45], [-97.14, 49.9], [-89.25, 48.38],
  [-79.38, 43.65], [-75.7, 45.42], [-73.57, 45.5], [-71.21, 46.81], [-66.64, 45.96], [-63.57, 44.65], [-52.71, 47.56],
];
const FREDERICTON = 9;

function mapLayer(box, scale) {
  const { d, place } = canada(box);
  const pts = STATIONS.map(place);
  const r = 7 * scale, sw = 2.6 * scale, dot = 2.4 * scale;
  return (
    `<path d="${d}" fill="${TINT}" stroke="#c7d5f3" stroke-width="${1.2 * scale}" stroke-linejoin="round"/>` +
    `<polyline points="${pts.map((p) => p.map((v) => v.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="${BLUE}" stroke-width="${1.6 * scale}" stroke-linejoin="round" opacity=".55"/>` +
    pts
      .map(([x, y], i) => {
        const c = i === FREDERICTON ? RED : BLUE;
        return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="#fff" stroke="${c}" stroke-width="${sw}"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${dot}" fill="${c}"/>`;
      })
      .join("")
  );
}

const TEXT = `font-family="Inter, 'Helvetica Neue', Arial, sans-serif"`;

/** A share banner: logo and words on the left, Canada with a traverse on the right. */
function banner(w, h) {
  const s = h / 630; // designed at 1200 × 630
  const left = 80 * s;
  const map = { x: w * 0.56, y: 60 * s, w: w * 0.44 - 40 * s, h: h - 120 * s };
  const title = 64 * s, sub = 28 * s;
  const top = h / 2 - 150 * s;
  return svgDoc(
    w,
    h,
    `<rect width="${w}" height="${h}" fill="#fff"/>` +
      mapLayer(map, s) +
      `<g transform="translate(${left - 6 * s} ${top}) scale(${(96 * s) / 48})">${markBody({ id: "b" })}</g>` +
      `<text x="${left}" y="${top + 96 * s + 84 * s}" ${TEXT} font-size="${title}" font-weight="700" fill="${INK}" letter-spacing="${-0.02 * title}">GeoCheck Canada</text>` +
      `<text ${TEXT} font-size="${sub}" fill="${INK2}"><tspan x="${left}" y="${top + 96 * s + 140 * s}">Coordinate file checker, map and COGO</tspan><tspan x="${left}" y="${top + 96 * s + 180 * s}">for Canadian surveyors</tspan></text>` +
      `<text x="${left}" y="${h - 64 * s}" ${TEXT} font-size="${24 * s}" font-weight="600" fill="${BLUE}">geo.leohong.dev</text>`,
  );
}

/** A wide, short banner (profile headers): one line, map on the right. */
function wideBanner(w, h) {
  const s = h / 500;
  const left = 90 * s;
  const map = { x: w * 0.56, y: 40 * s, w: w * 0.44 - 50 * s, h: h - 80 * s };
  const mid = h / 2;
  return svgDoc(
    w,
    h,
    `<rect width="${w}" height="${h}" fill="#fff"/>` +
      mapLayer(map, s * 0.9) +
      `<g transform="translate(${left - 4 * s} ${mid - 118 * s}) scale(${(80 * s) / 48})">${markBody({ id: "w" })}</g>` +
      `<text x="${left}" y="${mid + 30 * s}" ${TEXT} font-size="${60 * s}" font-weight="700" fill="${INK}" letter-spacing="${-1.2 * s}">GeoCheck Canada</text>` +
      `<text x="${left}" y="${mid + 80 * s}" ${TEXT} font-size="${26 * s}" fill="${INK2}">Coordinate file checker, map and COGO for Canadian surveyors</text>`,
  );
}

/** Mark and name side by side, for documents and READMEs. */
function lockup(dark) {
  const ink = dark ? "#e6e9ee" : INK;
  const blue = dark ? BLUE_DARK_THEME : BLUE;
  const red = dark ? "#ff6b5f" : RED;
  return svgDoc(
    420,
    64,
    `<g transform="translate(0 4) scale(${56 / 48})">${markBody({ blue, red, id: dark ? "ld" : "ll" })}</g>` +
      `<text x="66" y="44" ${TEXT} font-size="30" font-weight="700" fill="${ink}" letter-spacing="-0.6">GeoCheck Canada</text>`,
  );
}

// ---------- write ----------

function interFontFaces() {
  const dir = at("out/_next/static/chunks");
  let css;
  try {
    css = readdirSync(dir).filter((f) => f.endsWith(".css")).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
  } catch {
    throw new Error("out/ not found: run `npm run build` first, so the Inter font is on disk.");
  }
  const faces = css.match(/@font-face\{[^}]*font-family:Inter[^}]*\}/g) ?? [];
  if (!faces.length) throw new Error("No Inter @font-face in out/: run `npm run build` first.");
  return faces
    .map((f) =>
      f.replace(/url\(\.\.\/media\/([^)]+)\)/, (_, file) => {
        const b64 = readFileSync(at("out/_next/static/media", file)).toString("base64");
        return `url(data:font/woff2;base64,${b64})`;
      }),
    )
    .join("\n");
}

const files = {
  "app/icon.svg": FAVICON,
  "public/brand/mark.svg": svgDoc(48, 48, markBody()),
  "public/brand/logo.svg": lockup(false),
  "public/brand/logo-dark.svg": lockup(true),
  "public/brand/banner-1200x630.svg": banner(1200, 630),
  "public/brand/banner-1500x500.svg": wideBanner(1500, 500),
};
const pngs = [
  ["app/apple-icon.png", tile(180, 0.12)],
  ["public/icon-192.png", tile(192, 0.1)],
  ["public/icon-512.png", tile(512, 0.1)],
  ["public/icon-maskable-512.png", tile(512, 0.2)],
  ["public/og.png", banner(1200, 630)],
  ["public/brand/social-1280x640.png", banner(1280, 640)],
  ["public/brand/banner-1500x500.png", wideBanner(1500, 500)],
];

mkdirSync(at("public/brand"), { recursive: true });
for (const [p, s] of Object.entries(files)) writeFileSync(at(p), s);

const fonts = interFontFaces();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const [p, svg] of pngs) {
    const [, w, h] = svg.match(/width="([\d.]+)" height="([\d.]+)"/).map(Number);
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(
      `<!doctype html><style>${fonts}html,body{margin:0}svg{display:block}</style>${svg.replace(/font-family="[^"]*"/g, 'font-family="Inter"')}`,
    );
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: at(p), clip: { x: 0, y: 0, width: w, height: h } });
  }
} finally {
  await browser.close();
}
console.log([...Object.keys(files), ...pngs.map(([p]) => p)].join("\n"));
