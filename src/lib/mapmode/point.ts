// Everything the map shows for one picked point, as plain numbers. The panel only formats them.
import { CRS_LIST, forward, getCrs, inArea, utmZoneFor, type Crs } from "@/lib/geo/crs";
import { itrfOffset } from "@/lib/geo/frames";
import { geoidAt, type GeoidGrid } from "@/lib/geo/geoid";
import { gridGround } from "@/lib/geo/scale";

/** "auto-utm" and "auto-mtm" follow the point; anything else is a registry id. */
export type ProjectionChoice = string;

/** The UTM zone under a longitude, limited to the zones in the registry (7 to 22). */
export function utmHere(lon: number): Crs {
  return getCrs(`utm${Math.min(22, Math.max(7, utmZoneFor(lon)))}n`)!;
}

/** The MTM zone whose central meridian is nearest, if the point is inside one. */
export function mtmHere(lon: number, lat: number): Crs | undefined {
  const mtm = CRS_LIST.filter((c) => c.group === "MTM" && inArea(c, [lon, lat]));
  const cm = (c: Crs) => Number(c.proj!.match(/lon_0=(-?[\d.]+)/)![1]);
  return mtm.sort((a, b) => Math.abs(cm(a) - lon) - Math.abs(cm(b) - lon))[0];
}

export function resolveProjection(choice: ProjectionChoice, lon: number, lat: number): Crs {
  if (choice === "auto-utm") return utmHere(lon);
  if (choice === "auto-mtm") return mtmHere(lon, lat) ?? utmHere(lon);
  return getCrs(choice) ?? utmHere(lon);
}

export type Heights = {
  /** Geoid height N from CGG2013a, when the grid has loaded and covers the point. */
  N?: number;
  /** Orthometric height H (CGVD2013). */
  H?: number;
  /** Ellipsoidal height h = H + N. */
  h?: number;
  /** Where H came from. */
  source?: "terrain" | "surface" | "typed-H" | "typed-h";
};

/** Fill in whichever of H and h is missing, using N. */
export function completeHeights(N: number | undefined, given: { H?: number; h?: number }): { H?: number; h?: number } {
  if (given.H !== undefined) return { H: given.H, h: N === undefined ? undefined : given.H + N };
  if (given.h !== undefined) return { h: given.h, H: N === undefined ? undefined : given.h - N };
  return {};
}

export type PointInfo = {
  lon: number;
  lat: number;
  crs: Crs;
  easting?: number;
  northing?: number;
  inZone: boolean;
  N?: number;
  /** Scale factor, convergence and combined factor (with h when known). */
  factors?: ReturnType<typeof gridGround>;
  /** NAD83(CSRS) vs ITRF2020 at the epoch, metres. */
  frame: ReturnType<typeof itrfOffset>;
};

export function pointInfo(lon: number, lat: number, crs: Crs, geoid?: GeoidGrid, h?: number, epoch = currentEpoch()): PointInfo {
  const info: PointInfo = { lon, lat, crs, inZone: inArea(crs, [lon, lat]), frame: itrfOffset(lon, lat, h ?? 0, epoch) };
  if (crs.kind === "projected") {
    [info.easting, info.northing] = forward(crs, lon, lat);
    info.factors = gridGround(crs, lon, lat, h);
  }
  if (geoid) info.N = geoidAt(geoid, lon, lat);
  return info;
}

/** Today as a decimal year, to one decimal. */
export function currentEpoch(d = new Date()): number {
  const start = Date.UTC(d.getUTCFullYear(), 0, 1), end = Date.UTC(d.getUTCFullYear() + 1, 0, 1);
  return Math.round((d.getUTCFullYear() + (d.getTime() - start) / (end - start)) * 10) / 10;
}

/** Latitude or longitude as d°mm′ss.s″ with a hemisphere letter. */
export function dms(v: number, pos: string, neg: string, dp = 1): string {
  const a = Math.abs(v);
  let d = Math.floor(a), m = Math.floor((a - d) * 60), s = (a - d - m / 60) * 3600;
  if (+s.toFixed(dp) >= 60) { s = 0; m += 1; }
  if (m >= 60) { m = 0; d += 1; }
  return `${d}°${String(m).padStart(2, "0")}′${s.toFixed(dp).padStart(dp ? dp + 3 : 2, "0")}″ ${v < 0 ? neg : pos}`;
}
