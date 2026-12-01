// Lengths, directions and areas the way a surveyor reads them: on the ellipsoid (geodesic),
// on the grid of a projection, and at ground level.
import { Geodesic, PolygonArea } from "geographiclib-geodesic";
import { forward, type Crs } from "./crs";
import { elevationFactor, GRS80 } from "./scale";

type LonLat = [number, number];

const geod = new Geodesic.Geodesic(GRS80.a, 1 / GRS80.rf);

const norm360 = (d: number) => ((d % 360) + 360) % 360;

/** Geodesic distance (m) and forward azimuth (degrees from true north) on GRS80. */
export function geodesic([lon1, lat1]: LonLat, [lon2, lat2]: LonLat) {
  const r = geod.Inverse(lat1, lon1, lat2, lon2, Geodesic.DISTANCE | Geodesic.AZIMUTH);
  return { distance: r.s12!, azimuth: norm360(r.azi1!) };
}

/** Grid distance (m) and grid bearing (degrees from grid north) in a projection. */
export function gridSegment(crs: Crs, a: LonLat, b: LonLat) {
  const [e1, n1] = forward(crs, ...a), [e2, n2] = forward(crs, ...b);
  return { distance: Math.hypot(e2 - e1, n2 - n1), bearing: norm360((Math.atan2(e2 - e1, n2 - n1) * 180) / Math.PI) };
}

export type Segment = {
  from: number;
  to: number;
  ellipsoidal: number;
  azimuth: number;
  grid?: number;
  bearing?: number;
  /** Ellipsoidal distance raised to the mean ellipsoidal height of its ends. */
  ground?: number;
};

/**
 * Every segment of a line. `heights` are ellipsoidal heights h at the vertices (for ground
 * distances); a segment gets a ground distance only when both of its ends have one.
 */
export function segments(coords: LonLat[], crs?: Crs, heights: (number | undefined)[] = []): Segment[] {
  const out: Segment[] = [];
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i];
    const g = geodesic(a, b);
    const s: Segment = { from: i - 1, to: i, ellipsoidal: g.distance, azimuth: g.azimuth };
    if (crs?.kind === "projected") Object.assign(s, (({ distance, bearing }) => ({ grid: distance, bearing }))(gridSegment(crs, a, b)));
    const h1 = heights[i - 1], h2 = heights[i];
    if (h1 !== undefined && h2 !== undefined) s.ground = g.distance / elevationFactor((a[1] + b[1]) / 2, (h1 + h2) / 2);
    out.push(s);
  }
  return out;
}

/** Area (m², always positive) and perimeter (m) of a closed ring on the ellipsoid. */
export function ellipsoidalArea(ring: LonLat[]) {
  const p = new PolygonArea.PolygonArea(geod, false);
  for (const [lon, lat] of open(ring)) p.AddPoint(lat, lon);
  const r = p.Compute(false, true);
  return { area: Math.abs(r.area ?? 0), perimeter: r.perimeter };
}

/** Area (m², positive) of a ring on a projection's grid. */
export function gridArea(crs: Crs, ring: LonLat[]): number {
  const pts = open(ring).map((c) => forward(crs, ...c));
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

/** A ring without its closing point (GeoJSON rings repeat the first point at the end). */
function open(ring: LonLat[]): LonLat[] {
  const n = ring.length;
  return n > 1 && ring[0][0] === ring[n - 1][0] && ring[0][1] === ring[n - 1][1] ? ring.slice(0, -1) : ring;
}

/** Degrees as d°mm′ss.s″, for bearings and azimuths. */
export function dmsAngle(deg: number, dp = 1): string {
  let d = Math.floor(deg), m = Math.floor((deg - d) * 60);
  let s = (deg - d - m / 60) * 3600;
  if (+s.toFixed(dp) >= 60) { s = 0; m += 1; }
  if (m >= 60) { m = 0; d += 1; }
  if (d >= 360) d -= 360; // 359°59′59.99″ rounds to north, not 360°
  return `${d}°${String(m).padStart(2, "0")}′${s.toFixed(dp).padStart(dp ? dp + 3 : 2, "0")}″`;
}
