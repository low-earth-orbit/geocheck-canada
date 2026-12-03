// "Go to coordinates": read whatever the user pasted (a coordinate pair, DMS, or a line from a
// file) and list where it could be, using the checker's own readers. Projected values fit many
// zones (every UTM zone has an easting of 681 234 m), so candidates are listed nearest to where
// the map is looking, with any projection named in the text first.
import { extractLabel } from "@/lib/checker/label";
import { detectDelimiter, splitLine, toNumber } from "@/lib/checker/parse";
import { toAngle } from "@/lib/checker/angles";
import { CRS_LIST, getCrs, inArea, inCanadaBox, inverse, type Crs } from "@/lib/geo/crs";

export type Candidate = {
  lonLat: [number, number];
  crs: Crs;
  /** How the numbers were read, for the list: "E, N", "N, E", "latitude, longitude"… */
  reading: string;
  /** True when a minus sign was added to a west longitude. */
  westAssumed?: boolean;
  hinted?: boolean;
};

const GEO = getCrs("geographic")!;

/** The two values of a pasted pair, trying separators first and then every split of the words. */
export function pairs(text: string): [number, number][] {
  const t = text.trim();
  const out: [number, number][] = [];
  const delimiter = /[;|\t]/.test(t) ? detectDelimiter([t]) : ",";
  const parts = splitLine(t, delimiter);
  const vals = parts.map((p) => toAngle(p));
  // A line from a file: neighbouring values, big ones first (northing and easting beat ids and heights).
  for (let i = 0; i + 1 < vals.length; i++) {
    const a = vals[i], b = vals[i + 1];
    if (a !== undefined && b !== undefined) out.push([a, b]);
  }
  if (parts.length <= 1 || delimiter === " ") {
    const words = t.split(/\s+/);
    for (let k = 1; k < words.length; k++) {
      const a = toAngle(words.slice(0, k).join(" ")), b = toAngle(words.slice(k).join(" "));
      if (a !== undefined && b !== undefined) out.push([a, b]);
    }
  }
  return out;
}

/** Explicit "E 681234.5 N 5091234.1" (either order). */
function labelled(text: string): [number, number] | undefined {
  const e = text.match(/\bE(?:asting)?\s*[:=]?\s*(-?\d{4,}(?:[.,]\d+)?)/i), n = text.match(/\bN(?:orthing)?\s*[:=]?\s*(-?\d{4,}(?:[.,]\d+)?)/i);
  const east = toNumber(e?.[1]), north = toNumber(n?.[1]);
  return east !== undefined && north !== undefined ? [east, north] : undefined;
}

const dist = (a: [number, number], b: [number, number]) =>
  Math.hypot((a[0] - b[0]) * Math.cos(((a[1] + b[1]) / 2) * (Math.PI / 180)), a[1] - b[1]);

/** Where the pasted text could be, best first. `near` is the map centre [lon, lat]. */
export function gotoCandidates(text: string, near?: [number, number], max = 8): Candidate[] {
  const hintId = extractLabel({ headers: null, comments: [text], commentLines: [1] }, []).projection.value;
  const hint = getCrs(hintId);
  const out: Candidate[] = [];
  const add = (c: Candidate) => {
    if (!out.some((o) => o.crs.id === c.crs.id && Math.abs(o.lonLat[0] - c.lonLat[0]) < 1e-9 && Math.abs(o.lonLat[1] - c.lonLat[1]) < 1e-9)) out.push(c);
  };

  // Projection names hold numbers too ("UTM 19", "EPSG:2953"), so take them out before reading values.
  const values = text.replace(/\b(UTM|MTM)\s*(zone|fuseau)?\s*\d{1,2}\s*N?\b|EPSG\s*:?\s*\d{4,5}|\bNAD\s*83\s*(\([^)]*\))?/gi, " ");
  const en = labelled(values);
  const ps = en ? [] : pairs(values);
  for (const [a, b] of ps) {
    if (Math.abs(a) <= 180 && Math.abs(b) <= 180) {
      // Geographic: latitude first is the convention, but try both, and west longitudes without their minus sign.
      for (const [lat, lon, reading] of [[a, b, "latitude, longitude"], [b, a, "longitude, latitude"]] as const) {
        if (Math.abs(lat) > 90) continue;
        if (inCanadaBox(lon, lat)) add({ lonLat: [lon, lat], crs: GEO, reading });
        else if (lon > 0 && inCanadaBox(-lon, lat)) add({ lonLat: [-lon, lat], crs: GEO, reading, westAssumed: true });
      }
    }
  }
  const projected: [number, number, string][] = en
    ? [[en[0], en[1], "E, N"]]
    : ps.filter(([a, b]) => Math.abs(a) >= 1000 && Math.abs(b) >= 1000).flatMap(([a, b]) => [[b, a, "N, E"], [a, b, "E, N"]] as [number, number, string][]);
  for (const [e, n, reading] of projected) {
    for (const crs of CRS_LIST) {
      if (crs.kind !== "projected") continue;
      const ll = inverse(crs, e, n);
      if (inArea(crs, ll) && inCanadaBox(...ll)) add({ lonLat: ll, crs, reading, hinted: crs.id === hint?.id });
    }
  }
  if (hint?.kind === "geographic") out.forEach((c) => (c.hinted = c.crs.kind === "geographic"));

  const ref = near ?? [-96, 56];
  return out
    .sort((x, y) => Number(!!y.hinted) - Number(!!x.hinted) || Number(!!x.westAssumed) - Number(!!y.westAssumed) || dist(x.lonLat, ref) - dist(y.lonLat, ref))
    .slice(0, max);
}
