// Ways of reading projected values: which projection and unit put the points
// where that projection is used. Shared by R05, R11 and R12 (and the "what if" views).
import { CRS_LIST, getCrs, inArea, inverse, type Crs } from "@/lib/geo/crs";
import { findColumn, isGeographic } from "./columns";
import { UNIT_TO_M } from "./points";
import { columnValues } from "./rules/util";
import type { CheckInput } from "./types";

/** Projected values as written in the file (no unit conversion), for rows that have both. */
export type XY = { rows: number[]; e: number[]; n: number[] };

export function projectedValues(input: CheckInput): XY | undefined {
  if (isGeographic(input.columns)) return undefined;
  const nc = findColumn(input.columns, "northing"), ec = findColumn(input.columns, "easting");
  if (nc === undefined || ec === undefined) return undefined;
  const n = columnValues(input, nc), e = columnValues(input, ec);
  const xy: XY = { rows: [], e: [], n: [] };
  n.forEach((v, i) => {
    if (v !== undefined && e[i] !== undefined) { xy.rows.push(i); xy.n.push(v); xy.e.push(e[i]!); }
  });
  return xy.rows.length ? xy : undefined;
}

/** The declared projection, when it is a projected one. */
export const declaredProjected = (input: CheckInput) => {
  const c = getCrs(input.label.projection.value);
  return c?.kind === "projected" ? c : undefined;
};

export const unitFactor = (input: CheckInput) => UNIT_TO_M[input.label.units.value ?? "m"] ?? 1;

/** Up to `max` evenly spaced positions in 0..n-1, so candidate searches stay fast on big files. */
export function sampleIdx(n: number, max = 200): number[] {
  if (n <= max) return Array.from({ length: n }, (_, i) => i);
  return Array.from({ length: max }, (_, i) => Math.floor((i * n) / max));
}

export const lands = (crs: Crs, e: number, n: number) => inArea(crs, inverse(crs, e, n));

/** Share of the sampled points that land inside the projection's area when read with factor k. */
export function insideShare(xy: XY, crs: Crs, k: number, idx = sampleIdx(xy.rows.length)): number {
  if (!idx.length) return 0;
  return idx.filter((j) => lands(crs, xy.e[j] * k, xy.n[j] * k)).length / idx.length;
}

/** Positions in the file's row order whose points land outside the projection's area. */
export const outsideRows = (xy: XY, crs: Crs, k: number) =>
  xy.rows.filter((_, j) => !lands(crs, xy.e[j] * k, xy.n[j] * k));

export const FITS = 0.8;

/** Other projected CRSs that fit the values (read with factor k). */
export const fittingCrs = (xy: XY, k: number, except?: string) => {
  const idx = sampleIdx(xy.rows.length);
  return CRS_LIST.filter((c) => c.kind === "projected" && c.id !== except && insideShare(xy, c, k, idx) >= FITS);
};

const overlap = (a: Crs["area"], b: Crs["area"]) =>
  Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/** Of several fitting CRSs, the one that overlaps the declared one's area the most, if there is a clear winner. */
export function bestNear(cands: Crs[], declared: Crs): Crs | undefined {
  if (cands.length === 1) return cands[0];
  const scored = cands.map((c) => [c, overlap(c.area, declared.area)] as const).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]);
  if (!scored.length) return undefined;
  if (scored.length === 1 || scored[0][1] >= 2 * scored[1][1]) return scored[0][0];
  return undefined;
}

/** Small values (both under 100 km) that look like an assumed local grid. */
export const looksLocal = (xy: XY) =>
  xy.rows.length > 0 && xy.rows.filter((_, j) => Math.abs(xy.e[j]) < 100_000 && Math.abs(xy.n[j]) < 100_000).length / xy.rows.length >= FITS;

export type Alternative = { crs: Crs; share: number };

/** Projected CRSs the values fit (read in the declared unit), nearest the declared one first. */
export function alternatives(input: CheckInput): Alternative[] {
  const xy = projectedValues(input);
  if (!xy || looksLocal(xy)) return [];
  const k = unitFactor(input);
  const idx = sampleIdx(xy.rows.length);
  const ref = declaredProjected(input);
  const mid = (c: Crs) => [(c.area[0] + c.area[2]) / 2, (c.area[1] + c.area[3]) / 2];
  const [rx, ry] = ref ? mid(ref) : [-96, 56];
  return CRS_LIST.filter((c) => c.kind === "projected")
    .map((crs) => ({ crs, share: insideShare(xy, crs, k, idx) }))
    .filter((a) => a.share >= FITS)
    .sort((a, b) => Math.hypot(mid(a.crs)[0] - rx, mid(a.crs)[1] - ry) - Math.hypot(mid(b.crs)[0] - rx, mid(b.crs)[1] - ry));
}

/** Every row's position when read in another projection (rows without both values are left out). */
export function readAs(input: CheckInput, crs: Crs): { rows: number[]; lonLat: [number, number][] } | undefined {
  const xy = projectedValues(input);
  if (!xy || crs.kind !== "projected") return undefined;
  const k = unitFactor(input);
  return { rows: xy.rows, lonLat: xy.rows.map((_, j) => inverse(crs, xy.e[j] * k, xy.n[j] * k)) };
}
