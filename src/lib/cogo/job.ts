// A COGO job: the label (what the numbers are), the known points, the traverse and the inverse.
// Everything is kept as typed, so the page can echo it and point at the field with a problem;
// numbers are read from it on every change, and computed points are never stored.
import { getCrs, inArea, inverse, type Crs } from "@/lib/geo/crs";
import { geoidAt, type GeoidGrid } from "@/lib/geo/geoid";
import type { AngleFormat } from "./angles";
import type { EN, LL } from "./reduce";
import { parseCoord, TO_M, type CoordUnit, type DistUnit } from "./units";

export type DistKind = "ground" | "grid";
export type DirKind = "grid" | "true" | "angle-right" | "deflection";
export type HeightType = "h" | "CGVD2013" | "CGVD28" | "";

export const DIST_KINDS: { id: DistKind; text: string }[] = [
  { id: "ground", text: "Ground horizontal" },
  { id: "grid", text: "Grid" },
];
export const DIR_KINDS: { id: DirKind; text: string }[] = [
  { id: "angle-right", text: "Angle right (clockwise from backsight to foresight)" },
  { id: "deflection", text: "Deflection angle (R or L from the line ahead)" },
  { id: "grid", text: "Grid bearing" },
  { id: "true", text: "True (geodetic) azimuth" },
];
export const HEIGHT_TYPES: { id: HeightType; text: string }[] = [
  { id: "h", text: "Ellipsoidal (h)" },
  { id: "CGVD2013", text: "CGVD2013 (orthometric H)" },
  { id: "CGVD28", text: "CGVD28 (orthometric H)" },
  { id: "", text: "Not given" },
];

export const isAngleKind = (k: DirKind) => k === "angle-right" || k === "deflection";

export type CogoLabel = {
  /** Registry CRS id, "local" for a local grid, or "" when not given. */
  projection: string;
  frame: string;
  epoch: string;
  coordUnits: CoordUnit;
  distUnits: DistUnit;
  distKind: DistKind;
  dirKind: DirKind;
  angleFormat: AngleFormat;
  heights: HeightType;
  /** Height of new (computed) points in the coordinate unit and height type; "" = the start point's. */
  newHeight: string;
};

export type KnownPoint = { id: string; name: string; code: string; e: string; n: string; h: string };

export type Curve = { radius: string; by: "arc" | "chord"; side: "L" | "R" };

export type Leg = {
  id: string;
  /** Name of the point this leg ends at. The closing leg always ends at the closing point. */
  to: string;
  /** Direction; for a curve leg, the direction of the tangent at its start. */
  dir: string;
  /** Distance; for a curve leg, the arc length or the chord (see `curve.by`). */
  dist: string;
  curve?: Curve;
  /** Per-leg overrides of the label's kinds (set from the leg's Actions menu). */
  distKind?: DistKind;
  dirKind?: DirKind;
};

export type TraverseSpec = {
  kind: "loop" | "link";
  start: string;
  /** How the first leg is oriented: a backsight to a known point, or a bearing for the first leg. */
  orient: "backsight" | "bearing";
  backsight: string;
  startBearing: string;
  startBearingKind: "grid" | "true";
  /** Link: the known point it closes on. */
  end: string;
  /** Closing angle (angle right or deflection at the closing station). Empty: no angular check. */
  closeAngle: string;
  /** Link: what the closing angle is turned to: a known foresight point, or a line of known bearing. */
  closeTo: "point" | "bearing";
  closePoint: string;
  closeBearing: string;
  closeBearingKind: "grid" | "true";
  /** Allowed angular misclosure K″·√n: K in seconds. */
  tolerance: string;
  /** Angles balanced and the compass rule applied. */
  adjusted: boolean;
  legs: Leg[];
};

export type Job = {
  v: 1;
  label: CogoLabel;
  points: KnownPoint[];
  traverse: TraverseSpec;
  inverse: { from: string; to: string };
};

let seq = 0;
export const newId = (p = "x") => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

export const emptyLeg = (): Leg => ({ id: newId("l"), to: "", dir: "", dist: "" });

export function emptyJob(): Job {
  return {
    v: 1,
    label: {
      projection: "", frame: "NAD83(CSRS)", epoch: "", coordUnits: "m", distUnits: "m",
      distKind: "ground", dirKind: "angle-right", angleFormat: "dddmmss", heights: "", newHeight: "",
    },
    points: [],
    traverse: {
      kind: "link", start: "", orient: "backsight", backsight: "", startBearing: "", startBearingKind: "grid",
      end: "", closeAngle: "", closeTo: "point", closePoint: "", closeBearing: "", closeBearingKind: "grid",
      // A fixed id for the first leg: the page is pre-rendered, and a time-based id would differ from the server's HTML.
      tolerance: "10", adjusted: false, legs: [{ ...emptyLeg(), id: "l0" }],
    },
    inverse: { from: "", to: "" },
  };
}

// ---- Storage ------------------------------------------------------------------------------------

export const JOB_KEY = "geo.cogo.job.v1";

const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);

/** Read a stored job, filling anything missing or malformed with defaults. */
export function parseJob(text: string | null): Job | undefined {
  if (!text) return undefined;
  try {
    const raw = JSON.parse(text);
    if (!raw || raw.v !== 1) return undefined;
    const d = emptyJob();
    const l = raw.label ?? {};
    const t = raw.traverse ?? {};
    const label: CogoLabel = {
      projection: str(l.projection), frame: str(l.frame, d.label.frame), epoch: str(l.epoch),
      coordUnits: oneOf(l.coordUnits, ["m", "ft", "usft"], "m"),
      distUnits: oneOf(l.distUnits, ["m", "ft", "usft", "ch"], "m"),
      distKind: oneOf(l.distKind, ["ground", "grid"], "ground"),
      dirKind: oneOf(l.dirKind, ["grid", "true", "angle-right", "deflection"], "angle-right"),
      angleFormat: oneOf(l.angleFormat, ["dddmmss", "dms", "decimal", "quadrant"], "dddmmss"),
      heights: oneOf(l.heights, ["h", "CGVD2013", "CGVD28", ""], ""),
      newHeight: str(l.newHeight),
    };
    const points: KnownPoint[] = (Array.isArray(raw.points) ? raw.points : [])
      .filter((p: unknown) => p && typeof p === "object")
      .map((p: Record<string, unknown>) => ({ id: str(p.id) || newId("p"), name: str(p.name), code: str(p.code), e: str(p.e), n: str(p.n), h: str(p.h) }));
    const legs: Leg[] = (Array.isArray(t.legs) ? t.legs : [])
      .filter((g: unknown) => g && typeof g === "object")
      .map((g: Record<string, unknown>) => {
        const leg: Leg = { id: str(g.id) || newId("l"), to: str(g.to), dir: str(g.dir), dist: str(g.dist) };
        const c = g.curve as Record<string, unknown> | undefined;
        if (c && typeof c === "object") leg.curve = { radius: str(c.radius), by: oneOf(c.by, ["arc", "chord"], "arc"), side: oneOf(c.side, ["L", "R"], "R") };
        if (g.distKind) leg.distKind = oneOf<DistKind>(g.distKind, ["ground", "grid"], "ground");
        if (g.dirKind) leg.dirKind = oneOf<DirKind>(g.dirKind, ["grid", "true", "angle-right", "deflection"], "angle-right");
        return leg;
      });
    return {
      v: 1, label, points,
      traverse: {
        kind: oneOf(t.kind, ["loop", "link"], "link"), start: str(t.start),
        orient: oneOf(t.orient, ["backsight", "bearing"], "backsight"), backsight: str(t.backsight),
        startBearing: str(t.startBearing), startBearingKind: oneOf(t.startBearingKind, ["grid", "true"], "grid"),
        end: str(t.end), closeAngle: str(t.closeAngle), closeTo: oneOf(t.closeTo, ["point", "bearing"], "point"),
        closePoint: str(t.closePoint), closeBearing: str(t.closeBearing), closeBearingKind: oneOf(t.closeBearingKind, ["grid", "true"], "grid"),
        tolerance: str(t.tolerance, "10"), adjusted: t.adjusted === true, legs: legs.length ? legs : [emptyLeg()],
      },
      inverse: { from: str(raw.inverse?.from), to: str(raw.inverse?.to) },
    };
  } catch {
    return undefined;
  }
}

// ---- Points -------------------------------------------------------------------------------------

export type Resolved = {
  name: string;
  code: string;
  en: EN;
  /** Height as typed, in metres, in the label's height type. */
  hTyped?: number;
  /** Ellipsoidal height h in metres, when it can be known. */
  h?: number;
  /** Geoid height used to get h from H. */
  N?: number;
  lonLat?: LL;
  computed: boolean;
};

export type PointsResult = { byName: Map<string, Resolved>; list: Resolved[]; errors: Record<string, string>; warnings: string[] };

export function crsOf(label: CogoLabel): Crs | undefined {
  const c = getCrs(label.projection);
  return c?.kind === "projected" ? c : undefined;
}

/** h from a height in the label's type, at a position. Undefined when it can't be known. */
export function toEllipsoidal(label: CogoLabel, H: number | undefined, lonLat: LL | undefined, geoid?: GeoidGrid): { h?: number; N?: number } {
  if (H === undefined) return {};
  if (label.heights === "h") return { h: H };
  if (label.heights === "CGVD2013" && lonLat && geoid) {
    const N = geoidAt(geoid, ...lonLat);
    return N === undefined ? {} : { h: H + N, N };
  }
  return {};
}

/** Read the known points: numbers in metres, positions, ellipsoidal heights. */
export function resolvePoints(job: Job, geoid?: GeoidGrid): PointsResult {
  const k = TO_M[job.label.coordUnits];
  const crs = crsOf(job.label);
  const byName = new Map<string, Resolved>();
  const list: Resolved[] = [];
  const errors: Record<string, string> = {};
  const warnings: string[] = [];
  const outside: string[] = [];
  for (const p of job.points) {
    const name = p.name.trim();
    if (!name && !p.e.trim() && !p.n.trim()) continue;
    if (!name) errors[`pt-${p.id}-name`] = "Give the point a name.";
    else if (byName.has(name)) errors[`pt-${p.id}-name`] = `Another point is already called ${name}.`;
    const e = parseCoord(p.e), n = parseCoord(p.n);
    if (e === undefined) errors[`pt-${p.id}-e`] = p.e.trim() ? "Not a number." : "Enter an easting.";
    if (n === undefined) errors[`pt-${p.id}-n`] = p.n.trim() ? "Not a number." : "Enter a northing.";
    const hv = p.h.trim() ? parseCoord(p.h) : undefined;
    if (p.h.trim() && hv === undefined) errors[`pt-${p.id}-h`] = "Not a number.";
    if (!name || byName.has(name) || e === undefined || n === undefined) continue;
    const en: EN = [e * k, n * k];
    let lonLat: LL | undefined;
    if (crs) {
      const ll = inverse(crs, ...en);
      if (ll.every(Number.isFinite)) lonLat = ll;
      if (!lonLat || !inArea(crs, lonLat)) outside.push(name);
    }
    const hTyped = hv === undefined ? undefined : hv * k;
    const r: Resolved = { name, code: p.code.trim(), en, hTyped, lonLat, computed: false, ...toEllipsoidal(job.label, hTyped, lonLat, geoid) };
    byName.set(name, r);
    list.push(r);
  }
  if (outside.length && crs)
    warnings.push(`${outside.join(", ")} ${outside.length === 1 ? "is" : "are"} outside the usual area of ${crs.name}. Check the projection and the coordinate units in the label.`);
  return { byName, list, errors, warnings };
}

/** Why ground work (ground distances in or out) can't be done, or undefined when it can. */
export function groundBlocked(label: CogoLabel, geoid: GeoidGrid | undefined, geoidState: "idle" | "loading" | "failed" = "idle"): string | undefined {
  if (!crsOf(label)) return label.projection === "local"
    ? "On a local grid there is no tie to the ellipsoid, so ground and grid can't be told apart. Choose a projection in the label for ground work."
    : "Ground work needs the projection: set it in the label.";
  if (label.heights === "") return "The height type isn't given. Ground work needs ellipsoidal heights (h): say in the label whether the heights are ellipsoidal h or CGVD2013 H.";
  if (label.heights === "CGVD28") return "CGVD28 heights can't be turned into ellipsoidal heights here (that needs NRCan's HT2 model). Use ellipsoidal h or CGVD2013 H for ground work.";
  if (label.heights === "CGVD2013" && !geoid) return geoidState === "failed" ? "The geoid model CGG2013a didn't load, so CGVD2013 heights can't be turned into ellipsoidal heights." : "Loading the geoid model CGG2013a to turn CGVD2013 heights into ellipsoidal heights…";
  return undefined;
}

/** The height for new points, as h, given the start point. */
export function newPointHeight(label: CogoLabel, start: Resolved | undefined, geoid?: GeoidGrid): { h?: number; error?: string; text: string } {
  const t = label.newHeight.trim();
  if (!t) return { h: start?.h, text: `the start point's height${start?.h === undefined ? " (not given)" : ""}` };
  const v = parseCoord(t);
  if (v === undefined) return { error: "Not a number.", text: "" };
  const m = v * TO_M[label.coordUnits];
  const r = toEllipsoidal(label, m, start?.lonLat, geoid);
  return { h: r.h, text: r.N !== undefined ? `${t} (H) + N ${r.N.toFixed(2)} m at the start point` : t };
}
