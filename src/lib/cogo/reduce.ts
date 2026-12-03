// Grid, ellipsoid and ground: the reductions behind COGO, each step kept so the page can show it.
//
// Two routes:
// - the ellipsoid route is the primary computation for true azimuths and ground distances: the start
//   point is inverse-projected, GeographicLib solves the geodesic, the end is projected again;
// - the textbook chain (elevation factor, line scale factor, convergence, t − T) runs as well, and the
//   two must agree within 0.5 mm + 0.1 ppm. Inside a projection's usual area a bigger difference is a bug, and
//   the page says so. Outside it the closed forms for t − T stop holding (the stereographic one first: about
//   1 mm on a 3 km line some 10° from its origin), so there the page says that instead: the results still come
//   from the ellipsoid route, which holds anywhere.
//
// Signs: convergence γ is positive when grid north is east of true north (as in scale.ts), so the
// projected geodesic's grid direction is T = azimuth − γ, and the chord's grid bearing is t = T + (t − T).
import { Geodesic } from "geographiclib-geodesic";
import { forward, inArea, inverse, type Crs } from "@/lib/geo/crs";
import { GRS80, pointFactors, radii } from "@/lib/geo/scale";
import { diff180, norm360 } from "./angles";

const geod = new Geodesic.Geodesic(GRS80.a, 1 / GRS80.rf);
const RAD = Math.PI / 180;
const RHO = 180 / Math.PI * 3600; // seconds per radian

export type EN = [number, number];
export type LL = [number, number];

// ---- Projection families ------------------------------------------------------------------------

export type Family = "tm" | "lcc" | "sterea";

const param = (proj: string, key: string) => {
  const m = proj.match(new RegExp(`\\+${key}=([-\\d.]+)`));
  return m ? Number(m[1]) : undefined;
};

export function family(crs: Crs | undefined): Family | undefined {
  const p = crs?.proj ?? "";
  if (/\+proj=(utm|tmerc)\b/.test(p)) return "tm";
  if (/\+proj=lcc\b/.test(p)) return "lcc";
  if (/\+proj=sterea\b/.test(p)) return "sterea";
  return undefined;
}

export const FAMILY_NAME: Record<Family, string> = {
  tm: "transverse Mercator",
  lcc: "Lambert conformal conic",
  sterea: "double stereographic",
};

/** Origin and scale of a TM or stereographic projection: what the closed-form t − T needs. */
function origin(crs: Crs) {
  const p = crs.proj!;
  const zone = param(p, "zone");
  if (/\+proj=utm\b/.test(p) && zone) return { lon0: -183 + 6 * zone, lat0: 0, k0: 0.9996, x0: 500000, y0: 0 };
  return { lon0: param(p, "lon_0") ?? 0, lat0: param(p, "lat_0") ?? 0, k0: param(p, "k") ?? param(p, "k_0") ?? 1, x0: param(p, "x_0") ?? 0, y0: param(p, "y_0") ?? 0 };
}

// ---- Radii and factors --------------------------------------------------------------------------

/** Radius of curvature of the ellipsoid in the direction of an azimuth: MN / (M sin²α + N cos²α). */
export function radiusInAzimuth(lat: number, az: number): number {
  const { M, N } = radii(lat);
  const s = Math.sin(az * RAD), c = Math.cos(az * RAD);
  return (M * N) / (M * s * s + N * c * c);
}

/** Elevation factor for a line: R_α / (R_α + h_mean). */
export function elevationFactorAz(lat: number, az: number, hMean: number): number {
  const R = radiusInAzimuth(lat, az);
  return R / (R + hMean);
}

/** Point scale factor and convergence at a grid position. */
export function pointAt(crs: Crs, en: EN) {
  const ll = inverse(crs, en[0], en[1]);
  return { ll, ...pointFactors(crs.proj!, ll[0], ll[1]) };
}

export type LineScale = { k1: number; km: number; k2: number; k: number; rule: "simpson" | "midpoint" };

/** Line scale factor: Simpson's rule (k₁ + 4kₘ + k₂)/6 over 1 km, the midpoint k under it. */
export function lineScale(crs: Crs, a: EN, b: EN): LineScale {
  const k1 = pointAt(crs, a).k, k2 = pointAt(crs, b).k;
  const km = pointAt(crs, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]).k;
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]) > 1000;
  return { k1, km, k2, k: long ? (k1 + 4 * km + k2) / 6 : km, rule: long ? "simpson" : "midpoint" };
}

/** `kind` names the formula used, which the steps print: transverse Mercator, double stereographic, or the general rule. */
export type ArcToChord = { sec: number; kind: "tm" | "sterea" | "general" };

/**
 * Arc-to-chord correction (t − T) in seconds at the start of the line a→b: the angle from the
 * projected geodesic to the straight chord. Closed forms for transverse Mercator and the
 * stereographic; Lambert uses the general rule that a projected geodesic curves by ∂(ln k)/∂n.
 */
export function arcToChord(crs: Crs, a: EN, b: EN): ArcToChord {
  const fam = family(crs);
  const dE = b[0] - a[0], dN = b[1] - a[1];
  if (fam === "tm") {
    const o = origin(crs);
    const latm = inverse(crs, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)[1];
    const { M, N } = radii(latm);
    const R2 = o.k0 * o.k0 * M * N;
    const x1 = a[0] - o.x0, x2 = b[0] - o.x0;
    const s = 2 * x1 + x2;
    return { sec: ((-dN * s) / (6 * R2)) * (1 - (s * s) / (27 * R2)) * RHO, kind: "tm" };
  }
  if (fam === "sterea") {
    const o = origin(crs);
    const { M, N } = radii(o.lat0);
    const R2 = o.k0 * o.k0 * M * N;
    const x1 = a[0] - o.x0, y1 = a[1] - o.y0, x2 = b[0] - o.x0, y2 = b[1] - o.y0;
    return { sec: (-(x1 * y2 - x2 * y1)) / (4 * R2) * RHO, kind: "sterea" };
  }
  return { sec: arcToChordGeneral(crs, a, b), kind: "general" };
}

/** t − T for any conformal projection, from the gradient of ln k (Simpson's rule along the chord). */
export function arcToChordGeneral(crs: Crs, a: EN, b: EN): number {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (L === 0) return 0;
  const n: EN = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; // unit normal, to the left of a→b
  const d = 500;
  const g = (p: EN) => {
    const lk = (q: EN) => Math.log(pointAt(crs, q).k);
    return (lk([p[0] + n[0] * d, p[1] + n[1] * d]) - lk([p[0] - n[0] * d, p[1] - n[1] * d])) / (2 * d);
  };
  const mid: EN = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return ((L * (g(a) + 2 * g(mid))) / 6) * RHO;
}

// ---- Inverse ------------------------------------------------------------------------------------

export type Station = { en: EN; h?: number };

/** The ellipsoid-and-ground side of a line, with every step. */
export type Reduction = {
  ll1: LL;
  ll2: LL;
  /** Convergence at the start, degrees. */
  gamma1: number;
  scale: LineScale;
  tT: ArcToChord;
  /** Geodetic azimuth at the start, and the reverse azimuth at the end (end to start). */
  az: number;
  backAz: number;
  /** T = az − γ₁: the projected geodesic's grid direction. */
  T: number;
  /** t: the chord's grid bearing. */
  t: number;
  ellipsoidal: number;
  grid: number;
  ground?: { distance: number; hMean: number; Ralpha: number; ef: number; csf: number };
  /**
   * Textbook chain against the ellipsoid route. `outside`: an end of the line is outside the projection's usual
   * area, where the textbook formulas are no longer exact enough, so a failed check there is not a bug.
   */
  check: { mm: number; limitMm: number; sec: number; ok: boolean; outside: boolean };
};

export type InverseResult = { grid: number; bearing: number; dE: number; dN: number; red?: Reduction };

const limitMm = (L: number) => 0.5 + 1e-4 * L; // 0.5 mm + 0.1 ppm, in mm

/** Grid distance and bearing between two points, and the ellipsoidal and ground values when the projection is known. */
export function inverseLine(crs: Crs | undefined, a: Station, b: Station): InverseResult {
  const dE = b.en[0] - a.en[0], dN = b.en[1] - a.en[1];
  const grid = Math.hypot(dE, dN);
  const bearing = norm360(Math.atan2(dE, dN) / RAD);
  if (!crs || crs.kind !== "projected" || !family(crs) || grid === 0) return { grid, bearing, dE, dN };
  const p1 = pointAt(crs, a.en), ll2 = inverse(crs, ...b.en);
  const g = geod.Inverse(p1.ll[1], p1.ll[0], ll2[1], ll2[0], Geodesic.DISTANCE | Geodesic.AZIMUTH);
  const az = norm360(g.azi1!), backAz = norm360(g.azi2! + 180), ellipsoidal = g.s12!;
  const scale = lineScale(crs, a.en, b.en), tT = arcToChord(crs, a.en, b.en);
  // Textbook chain from the grid side: grid ÷ line scale = ellipsoidal; t − (t − T) + γ = azimuth.
  const chainEll = grid / scale.k;
  const chainAz = bearing - tT.sec / 3600 + p1.convergence;
  const sec = diff180(chainAz, az) * 3600;
  // Distance and direction differences, both as millimetres at the far end of the line.
  const mm = Math.hypot(chainEll - ellipsoidal, (sec / RHO) * grid) * 1000;
  const red: Reduction = {
    ll1: p1.ll, ll2, gamma1: p1.convergence, scale, tT, az, backAz,
    T: norm360(az - p1.convergence), t: bearing, ellipsoidal, grid,
    check: { mm, limitMm: limitMm(grid), sec, ok: mm <= limitMm(grid), outside: !inArea(crs, p1.ll) || !inArea(crs, ll2) },
  };
  if (a.h !== undefined && b.h !== undefined) red.ground = groundOf(red, a.h, b.h);
  return { grid, bearing, dE, dN, red };
}

function groundOf(r: Pick<Reduction, "ll1" | "ll2" | "az" | "ellipsoidal" | "scale">, h1: number, h2: number) {
  const hMean = (h1 + h2) / 2;
  const latm = (r.ll1[1] + r.ll2[1]) / 2;
  const Ralpha = radiusInAzimuth(latm, r.az);
  const ef = Ralpha / (Ralpha + hMean);
  return { distance: r.ellipsoidal / ef, hMean, Ralpha, ef, csf: r.scale.k * ef };
}

// ---- Forward ------------------------------------------------------------------------------------

export type DirIn = { kind: "grid"; t: number } | { kind: "geodetic"; az: number };
export type DistIn = { kind: "grid" | "ground" | "ellipsoidal"; d: number };
export type LegResult = { en: EN; route: "plane" | "ellipsoid"; red?: Reduction; passes?: number };

/**
 * One forward step from a station. Grid bearing with grid distance stays on the plane (exact for a
 * grid). Anything else runs on the ellipsoid, iterating because k and the height at the far end
 * aren't known until the end point is: first with k₁ and the start height, then again at the
 * provisional point. Ground distances need ellipsoidal heights at both ends (`h2` at the far end).
 */
export function solveLeg(crs: Crs | undefined, from: Station, dir: DirIn, dist: DistIn, h2?: number): LegResult {
  if (!crs || !family(crs) || (dir.kind === "grid" && dist.kind === "grid")) {
    if (dir.kind !== "grid" || dist.kind !== "grid") throw new Error("Needs a projection");
    const t = dir.t * RAD;
    const en: EN = [from.en[0] + dist.d * Math.sin(t), from.en[1] + dist.d * Math.cos(t)];
    return { en, route: "plane", red: crs && family(crs) ? inverseLine(crs, from, { en, h: h2 }).red : undefined };
  }
  if (dist.kind === "ground" && (from.h === undefined || h2 === undefined)) throw new Error("Ground distances need heights at both ends");
  const p1 = pointAt(crs, from.en);
  const hMean = dist.kind === "ground" ? (from.h! + h2!) / 2 : 0;

  // Provisional end: start-point factors only.
  const t0 = dir.kind === "grid" ? dir.t : dir.az - p1.convergence;
  const ef0 = dist.kind === "ground" ? elevationFactorAz(p1.ll[1], dir.kind === "geodetic" ? dir.az : t0, hMean) : 1;
  const g0 = dist.kind === "grid" ? dist.d : dist.d * ef0 * p1.k;
  let end: EN = [from.en[0] + g0 * Math.sin(t0 * RAD), from.en[1] + g0 * Math.cos(t0 * RAD)];

  // Ellipsoid route, iterated at the provisional end.
  const reduceAt = (e: EN) => {
    const ll2 = inverse(crs, ...e);
    const az = dir.kind === "geodetic" ? dir.az : norm360(dir.t - arcToChord(crs, from.en, e).sec / 3600 + p1.convergence);
    const latm = (p1.ll[1] + ll2[1]) / 2;
    const s = dist.kind === "ellipsoidal" ? dist.d : dist.kind === "ground" ? dist.d * elevationFactorAz(latm, az, hMean) : dist.d / lineScale(crs, from.en, e).k;
    const r = geod.Direct(p1.ll[1], p1.ll[0], az, s, Geodesic.LATITUDE | Geodesic.LONGITUDE);
    return { az, s, en: forward(crs, r.lon2!, r.lat2!) as EN };
  };
  let passes = 0, step = reduceAt(end);
  for (let i = 0; i < 4; i++) {
    passes++;
    const moved = Math.hypot(step.en[0] - end[0], step.en[1] - end[1]);
    end = step.en;
    if (moved < 1e-4) break;
    step = reduceAt(end);
  }

  // Textbook chain from the same observations, iterated on its own.
  const chainAt = (e: EN): EN => {
    const sc = lineScale(crs, from.en, e).k, tT = arcToChord(crs, from.en, e).sec / 3600;
    const ll2 = inverse(crs, ...e);
    const t = dir.kind === "grid" ? dir.t : dir.az - p1.convergence + tT;
    const az = dir.kind === "geodetic" ? dir.az : dir.t - tT + p1.convergence;
    const s = dist.kind === "ellipsoidal" ? dist.d : dist.kind === "ground" ? dist.d * elevationFactorAz((p1.ll[1] + ll2[1]) / 2, az, hMean) : undefined;
    const g = s === undefined ? dist.d : s * sc;
    return [from.en[0] + g * Math.sin(t * RAD), from.en[1] + g * Math.cos(t * RAD)];
  };
  let chain = end;
  for (let i = 0; i < 3; i++) chain = chainAt(chain);

  const inv = inverseLine(crs, from, { en: end, h: h2 });
  const red = inv.red!;
  const mm = Math.hypot(chain[0] - end[0], chain[1] - end[1]) * 1000;
  const chainBearing = norm360(Math.atan2(chain[0] - from.en[0], chain[1] - from.en[1]) / RAD);
  red.check = { ...red.check, mm, limitMm: limitMm(inv.grid), sec: diff180(chainBearing, inv.bearing) * 3600, ok: mm <= limitMm(inv.grid) };
  if (dist.kind === "ground") red.ground = groundOf(red, from.h!, h2!);
  return { en: end, route: "ellipsoid", red, passes };
}

/** Geodetic azimuth from one grid point to another (for backsights). */
export function azimuthBetween(crs: Crs, a: EN, b: EN): number {
  const l1 = inverse(crs, ...a), l2 = inverse(crs, ...b);
  return norm360(geod.Inverse(l1[1], l1[0], l2[1], l2[0], Geodesic.AZIMUTH).azi1!);
}

export const toRad = RAD;
export const rho = RHO;
