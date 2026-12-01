// Geoid heights from CGG2013a, the model that defines CGVD2013 (H = h - N, with h in NAD83(CSRS)).
//
// The grid in public/geoid is CGG2013a resampled to 4′ over Canada by scripts/make-geoid.mjs
// (source: Natural Resources Canada via PROJ, Open Government Licence - Canada). Compared with
// the full 2′ grid, bilinear interpolation on it is off by 8 mm RMS, 3.6 cm at the 99th
// percentile and 29 cm at worst (steep mountain terrain).

export const GEOID_URL = "/geoid/cgg2013a-4min.bin.gz";
export const GEOID_NAME = "CGG2013a (resampled to 4′)";

export type GeoidGrid = { west: number; north: number; step: number; cols: number; rows: number; cm: Int16Array };

export function parseGeoid(buf: ArrayBuffer): GeoidGrid {
  const v = new DataView(buf);
  const magic = String.fromCharCode(v.getUint8(0), v.getUint8(1), v.getUint8(2), v.getUint8(3));
  if (magic !== "CGG1") throw new Error("Not a CGG1 geoid grid");
  const west = v.getFloat64(4, true), north = v.getFloat64(12, true), step = v.getFloat64(20, true);
  const cols = v.getUint32(28, true), rows = v.getUint32(32, true);
  const cm = new Int16Array(cols * rows);
  for (let i = 0; i < cm.length; i++) cm[i] = v.getInt16(36 + i * 2, true);
  return { west, north, step, cols, rows, cm };
}

/** Geoid height N in metres, by bilinear interpolation; undefined outside the grid (no guessing at the edges). */
export function geoidAt(g: GeoidGrid, lon: number, lat: number): number | undefined {
  const x = (lon - g.west) / g.step, y = (g.north - lat) / g.step;
  if (!(x >= 0 && y >= 0 && x <= g.cols - 1 && y <= g.rows - 1)) return undefined;
  const i = Math.min(Math.floor(x), g.cols - 2), j = Math.min(Math.floor(y), g.rows - 2);
  const tx = x - i, ty = y - j;
  const at = (a: number, b: number) => g.cm[b * g.cols + a] / 100;
  return (
    at(i, j) * (1 - tx) * (1 - ty) + at(i + 1, j) * tx * (1 - ty) + at(i, j + 1) * (1 - tx) * ty + at(i + 1, j + 1) * tx * ty
  );
}

/** Fetch and unpack the grid in the browser. */
export async function loadGeoid(url = GEOID_URL): Promise<GeoidGrid> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Geoid grid: HTTP ${res.status}`);
  const raw = await res.arrayBuffer();
  // Some servers mark .gz files with Content-Encoding, so the browser has already unpacked them.
  const b = new Uint8Array(raw);
  if (b[0] !== 0x1f || b[1] !== 0x8b) return parseGeoid(raw);
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"));
  return parseGeoid(await new Response(stream).arrayBuffer());
}
