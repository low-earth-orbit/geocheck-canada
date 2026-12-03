// Traverse: loop or link, legs of direction and distance (or a simple curve), misclosure,
// angle balancing, the compass rule (Bowditch) and the area of a loop.
import type { Crs } from "@/lib/geo/crs";
import type { GeoidGrid } from "@/lib/geo/geoid";
import { gridGround } from "@/lib/geo/scale";
import { diff180, norm360, parseAngleRight, parseBearing, parseDeflection, type AngleFormat, type Parsed } from "./angles";
import {
  crsOf, groundBlocked, isAngleKind, newPointHeight, type DirKind, type DistKind, type Job, type Leg, type PointsResult, type Resolved,
} from "./job";
import { azimuthBetween, pointAt, solveLeg, toRad, type DirIn, type EN, type Reduction } from "./reduce";
import { parseLength } from "./units";

export type LegCalc = {
  index: number;
  id: string;
  from: string;
  to: string;
  start: EN;
  end: EN;
  dirKind: DirKind;
  distKind: DistKind;
  /** The observed angle (degrees, deflection signed) for angle kinds, after any balancing. */
  angle?: number;
  /** Direction used: a grid bearing (plane) or geodetic azimuth (ellipsoid) of the chord. */
  direction: { kind: "grid" | "geodetic"; value: number };
  /** The observed distance in metres (chord for a curve leg), in its own kind. */
  distance: number;
  route: "plane" | "ellipsoid";
  red?: Reduction;
  passes?: number;
  curve?: { radius: number; delta: number; arc: number; chord: number; side: "L" | "R" };
  h1?: number;
  h2?: number;
};

export type Angular = { count: number; misclosureSec: number; toleranceSec: number; ok: boolean; correctionSec: number; kind: "geodetic" | "grid" };
export type Linear = { dE: number; dN: number; length: number; bearing: number; perimeter: number; perimeterKind: "grid" | "ground"; ratio: number };

export type TraverseResult = {
  /** Field id → message, for inputs with a problem. */
  errors: Record<string, string>;
  /** A reason the traverse can't be computed at all. */
  blocked?: string;
  notes: string[];
  legs: LegCalc[];
  /** Stations in order: start, each leg's end. */
  stations: { name: string; en: EN; h?: number; computed: boolean }[];
  closing?: { name: string; known: EN };
  angular?: Angular;
  /** Linear misclosure (after balancing when adjusted). */
  linear?: Linear;
  /** Misclosure before any adjustment, for the report. */
  rawLinear?: Linear;
  rawAngular?: Angular;
  adjusted?: EN[];
  area?: { grid: number; ground?: number; csf?: number; segments: number; fromAdjusted: boolean };
  newHeight?: { h?: number; text: string };
};

const fieldLeg = (l: Leg, f: string) => `leg-${l.id}-${f}`;

function parseDir(text: string, kind: DirKind, format: AngleFormat): Parsed {
  if (kind === "angle-right") return parseAngleRight(text, format);
  if (kind === "deflection") return parseDeflection(text, format);
  return parseBearing(text, format);
}

const isBlank = (l: Leg) => !l.dir.trim() && !l.dist.trim() && !l.curve?.radius.trim();

/** Legs that take part: trailing blank rows are left out. */
export function activeLegs(legs: Leg[]): Leg[] {
  let n = legs.length;
  while (n > 0 && isBlank(legs[n - 1])) n--;
  return legs.slice(0, n);
}

/** Name of each leg's end point: what was typed, T1, T2… otherwise, and the closing point for the last. */
export function legNames(job: Job): string[] {
  const legs = activeLegs(job.traverse.legs);
  const t = job.traverse;
  const closing = t.kind === "loop" ? t.start : t.end;
  return job.traverse.legs.map((l, i) => (i === legs.length - 1 && closing.trim() ? closing.trim() : l.to.trim() || `T${i + 1}`));
}

type Ctx = { job: Job; pts: PointsResult; crs?: Crs; geoid?: GeoidGrid; geoidState?: "idle" | "loading" | "failed" };

/** Compute the traverse; with `job.traverse.adjusted`, also balance the angles and apply the compass rule. */
export function computeTraverse(ctx: Ctx): TraverseResult {
  const first = runTraverse(ctx, 0);
  if (!ctx.job.traverse.adjusted || first.blocked || !first.linear) return { ...first, rawLinear: first.linear, rawAngular: first.angular };
  const corr = first.angular ? -first.angular.misclosureSec / first.angular.count : 0;
  const bal = corr ? runTraverse(ctx, corr) : first;
  const out: TraverseResult = { ...bal, rawLinear: first.linear, rawAngular: first.angular, angular: first.angular && { ...first.angular, correctionSec: corr } };
  out.adjusted = bowditch(bal);
  out.area = areaOf(ctx, out, true);
  return out;
}

function runTraverse({ job, pts, geoid, geoidState }: Ctx, angleCorrSec: number): TraverseResult {
  const t = job.traverse, label = job.label;
  const crs = crsOf(label);
  const errors: Record<string, string> = {};
  const notes: string[] = [];
  const res: TraverseResult = { errors, notes, legs: [], stations: [] };
  const legs = activeLegs(t.legs);
  const names = legNames(job);

  const start = pts.byName.get(t.start.trim());
  if (!t.start.trim()) errors.start = "Choose the start point.";
  else if (!start) errors.start = `No known point is called ${t.start.trim()}.`;
  const kindOf = (l: Leg) => ({ dir: l.dirKind ?? label.dirKind, dist: l.distKind ?? label.distKind });
  const firstAngle = legs[0] && isAngleKind(kindOf(legs[0]).dir);

  // Orientation of the first leg, when it is turned as an angle.
  let back: EN | undefined;
  let firstBearing: DirIn | undefined;
  if (firstAngle && t.orient === "backsight") {
    const b = pts.byName.get(t.backsight.trim());
    if (!t.backsight.trim()) errors.backsight = "Choose the backsight point.";
    else if (!b) errors.backsight = `No known point is called ${t.backsight.trim()}.`;
    else if (b === start) errors.backsight = "The backsight can't be the start point.";
    else back = b.en;
  } else if (firstAngle) {
    const p = parseBearing(t.startBearing, label.angleFormat);
    if (!p.ok) errors.startBearing = p.error;
    else if (t.startBearingKind === "true" && !crs) errors.startBearing = "A true bearing needs the projection: set it in the label.";
    else firstBearing = t.startBearingKind === "grid" ? { kind: "grid", t: p.deg } : { kind: "geodetic", az: p.deg };
  }

  let closingKnown: Resolved | undefined;
  if (t.kind === "link") {
    closingKnown = pts.byName.get(t.end.trim());
    if (!t.end.trim()) errors.end = "Choose the known point the traverse closes on.";
    else if (!closingKnown) errors.end = `No known point is called ${t.end.trim()}.`;
  } else closingKnown = start;

  // Ground work needs heights.
  const usesGround = legs.some((l) => kindOf(l).dist === "ground");
  const usesTrue = legs.some((l) => kindOf(l).dir === "true");
  const gb = groundBlocked(label, geoid, geoidState);
  if (usesGround && gb) res.blocked = gb;
  if (usesTrue && !crs) res.blocked = "True azimuths need the projection: set it in the label.";
  const nh = newPointHeight(label, start, geoid);
  res.newHeight = nh;
  if (nh.error) errors.newHeight = nh.error;
  if (usesGround && !gb && start && start.h === undefined) errors.start = `Ground distances need a height at ${start.name}: add one in the points table.`;
  if (usesGround && !gb && nh.h === undefined && !nh.error) errors.newHeight = "Ground distances need a height for the new points: give the start point a height or set one here.";
  if (usesGround && !gb && closingKnown && closingKnown.h === undefined && t.kind === "link") errors.end = `Ground distances need a height at ${closingKnown.name}.`;

  if (!legs.length) { res.blocked ??= "Add a leg: a direction and a distance."; return res; }
  if (res.blocked || !start || Object.keys(errors).length) {
    validateLegs(job, legs, errors, kindOf);
    return res;
  }

  // Legs.
  let cur: Resolved | { en: EN; h?: number } = start;
  let prevEn = back;
  res.stations.push({ name: start.name, en: start.en, h: start.h, computed: false });
  const corr = angleCorrSec / 3600;
  let angleCount = 0;
  let stopped = false;
  legs.forEach((l, i) => {
    if (stopped) return;
    const k = kindOf(l);
    const last = i === legs.length - 1;
    let dirIn: DirIn | undefined;
    let angle: number | undefined;
    // Direction of the leg (or of the curve's start tangent).
    if (i === 0 && firstBearing && isAngleKind(k.dir)) {
      dirIn = firstBearing;
    } else if (isAngleKind(k.dir)) {
      const p = parseDir(l.dir, k.dir, label.angleFormat);
      if (!p.ok) { errors[fieldLeg(l, "dir")] = p.error; stopped = true; return; }
      if (!prevEn) { errors[fieldLeg(l, "dir")] = "An angle needs a backsight: the start's orientation or a previous leg."; stopped = true; return; }
      angle = p.deg + corr;
      angleCount++;
      const turn = k.dir === "angle-right" ? angle : 180 + angle;
      if (crs) dirIn = { kind: "geodetic", az: norm360(azimuthBetween(crs, cur.en, prevEn) + turn) };
      else dirIn = { kind: "grid", t: norm360(Math.atan2(prevEn[0] - cur.en[0], prevEn[1] - cur.en[1]) / toRad + turn) };
    } else {
      const p = parseDir(l.dir, k.dir, label.angleFormat);
      if (!p.ok) { errors[fieldLeg(l, "dir")] = p.error; stopped = true; return; }
      dirIn = k.dir === "grid" ? { kind: "grid", t: p.deg } : { kind: "geodetic", az: p.deg };
    }
    // Distance, or a curve's chord.
    const d = parseLength(l.dist, label.distUnits);
    if (!d.ok) { errors[fieldLeg(l, "dist")] = d.error; stopped = true; return; }
    let dist = d.m;
    let curve: LegCalc["curve"];
    if (l.curve) {
      const r = parseLength(l.curve.radius, label.distUnits);
      if (!r.ok) { errors[fieldLeg(l, "radius")] = l.curve.radius.trim() ? r.error : "Enter the radius."; stopped = true; return; }
      const R = r.m;
      if (l.curve.by === "chord" && dist > 2 * R) { errors[fieldLeg(l, "dist")] = "The chord is longer than the diameter."; stopped = true; return; }
      const delta = l.curve.by === "arc" ? dist / R : 2 * Math.asin(dist / (2 * R));
      if (delta >= 2 * Math.PI) { errors[fieldLeg(l, "dist")] = "The arc is longer than the whole circle."; stopped = true; return; }
      const chord = 2 * R * Math.sin(delta / 2);
      curve = { radius: R, delta: delta / toRad, arc: R * delta, chord, side: l.curve.side };
      dist = chord;
      const half = (l.curve.side === "R" ? 1 : -1) * (delta / toRad / 2);
      dirIn = dirIn.kind === "grid" ? { kind: "grid", t: norm360(dirIn.t + half) } : { kind: "geodetic", az: norm360(dirIn.az + half) };
    }
    if (!crs && dirIn.kind === "geodetic") { errors[fieldLeg(l, "dir")] = "True azimuths need the projection."; stopped = true; return; }
    const h2 = last && closingKnown ? closingKnown.h : nh.h;
    let leg;
    try {
      leg = solveLeg(crs, { en: cur.en, h: cur.h }, dirIn, { kind: k.dist, d: dist }, h2);
    } catch (e) {
      errors[fieldLeg(l, "dist")] = (e as Error).message;
      stopped = true;
      return;
    }
    res.legs.push({
      index: i, id: l.id, from: res.stations.at(-1)!.name, to: names[i], start: cur.en, end: leg.en,
      dirKind: k.dir, distKind: k.dist, angle, direction: dirIn.kind === "grid" ? { kind: "grid", value: dirIn.t } : { kind: "geodetic", value: dirIn.az },
      distance: dist, route: leg.route, red: leg.red, passes: leg.passes, curve, h1: cur.h, h2,
    });
    res.stations.push({ name: names[i], en: leg.en, h: h2, computed: true });
    prevEn = cur.en;
    cur = { en: leg.en, h: h2 };
  });
  if (stopped || res.legs.length !== legs.length || !closingKnown) return res;

  // Closing: linear misclosure, then the angle at the closing station.
  const end = res.stations.at(-1)!;
  res.closing = { name: closingKnown.name, known: closingKnown.en };
  const dE = end.en[0] - closingKnown.en[0], dN = end.en[1] - closingKnown.en[1];
  const length = Math.hypot(dE, dN);
  const allGround = res.legs.every((l) => l.distKind === "ground");
  const perimeter = res.legs.reduce((s, l) => s + (allGround ? l.distance : l.red?.grid ?? Math.hypot(l.end[0] - l.start[0], l.end[1] - l.start[1])), 0);
  res.linear = { dE, dN, length, bearing: norm360(Math.atan2(dE, dN) / toRad), perimeter, perimeterKind: allGround ? "ground" : "grid", ratio: length > 0 ? perimeter / length : Infinity };

  const lastKind = kindOf(legs.at(-1)!).dir;
  if (t.closeAngle.trim() && isAngleKind(lastKind)) {
    const p = parseDir(t.closeAngle, lastKind, label.angleFormat);
    if (!p.ok) errors.closeAngle = p.error;
    else {
      const angle = p.deg + corr;
      angleCount++;
      const turn = lastKind === "angle-right" ? angle : 180 + angle;
      const prev = res.stations.at(-2)!.en;
      // Known direction of the reference line from the closing station.
      let known: { kind: "geodetic" | "grid"; value: number } | undefined;
      if (t.kind === "loop") {
        if (t.orient === "backsight" && back) known = crs ? { kind: "geodetic", value: azimuthBetween(crs, closingKnown.en, back) } : { kind: "grid", value: bearingOf(closingKnown.en, back) };
        else if (res.legs[0]) known = res.legs[0].direction;
      } else if (t.closeTo === "point") {
        const f = pts.byName.get(t.closePoint.trim());
        if (!t.closePoint.trim()) errors.closePoint = "Choose the foresight point.";
        else if (!f) errors.closePoint = `No known point is called ${t.closePoint.trim()}.`;
        else known = crs ? { kind: "geodetic", value: azimuthBetween(crs, closingKnown.en, f.en) } : { kind: "grid", value: bearingOf(closingKnown.en, f.en) };
      } else {
        const b = parseBearing(t.closeBearing, label.angleFormat);
        if (!b.ok) errors.closeBearing = b.error;
        else if (t.closeBearingKind === "true" && !crs) errors.closeBearing = "A true bearing needs the projection.";
        else known = t.closeBearingKind === "true" ? { kind: "geodetic", value: b.deg } : { kind: "grid", value: b.deg };
      }
      if (known) {
        let computed = crs ? norm360(azimuthBetween(crs, end.en, prev) + turn) : norm360(bearingOf(end.en, prev) + turn);
        let kind: "geodetic" | "grid" = crs ? "geodetic" : "grid";
        if (crs && known.kind === "grid") {
          // A grid bearing of a line of unknown length: compared as T = azimuth − γ, without t − T.
          computed = norm360(computed - pointAt(crs, end.en).convergence);
          kind = "grid";
          notes.push("The closing bearing is a grid bearing of a line whose length isn't known, so it is compared with the computed direction without the arc-to-chord correction (t − T).");
        }
        const mis = diff180(computed, known.value) * 3600;
        const K = Number(t.tolerance);
        const tol = Number.isFinite(K) && K > 0 ? K * Math.sqrt(angleCount) : NaN;
        res.angular = { count: angleCount, misclosureSec: mis, toleranceSec: tol, ok: !(Math.abs(mis) > tol), correctionSec: 0, kind };
      }
    }
  }
  if (t.kind === "loop") res.area = areaOf({ job, pts, crs, geoid }, res, false);
  if (crs && res.legs.some((l) => l.route === "ellipsoid")) {
    const bad = res.legs.filter((l) => l.red && !l.red.check.ok);
    if (bad.length) notes.push(crossCheckNote(bad, crs.name));
  }
  return res;
}

/** What a failed cross-check means: a formula used outside its projection's area, or a bug in this page. */
function crossCheckNote(bad: LegCalc[], crsName: string): string {
  const worst = bad.reduce((w, l) => (l.red!.check.mm > w.red!.check.mm ? l : w));
  const which = bad.length === 1 ? `on the leg ${worst.from} to ${worst.to}` : `on ${bad.length} legs (most on ${worst.from} to ${worst.to})`;
  const head = `The textbook chain and the ellipsoid route differ by up to ${worst.red!.check.mm.toFixed(2)} mm ${which}, more than the ${worst.red!.check.limitMm.toFixed(2)} mm they should.`;
  if (bad.every((l) => l.red!.check.outside))
    return `${head} ${bad.length === 1 ? "That leg is" : "Those legs are"} outside the usual area of ${crsName}, where the textbook arc-to-chord formula (t − T) no longer holds: check the projection and the coordinate units in the label. The coordinates come from the ellipsoid route, which doesn't use that formula.`;
  return `${head} This is a bug in this page: please report it.`;
}

const bearingOf = (a: EN, b: EN) => norm360(Math.atan2(b[0] - a[0], b[1] - a[1]) / toRad);

function validateLegs(job: Job, legs: Leg[], errors: Record<string, string>, kindOf: (l: Leg) => { dir: DirKind; dist: DistKind }) {
  const label = job.label;
  legs.forEach((l, i) => {
    const k = kindOf(l);
    if (!(i === 0 && job.traverse.orient === "bearing" && isAngleKind(k.dir))) {
      const p = parseDir(l.dir, k.dir, label.angleFormat);
      if (!p.ok) errors[fieldLeg(l, "dir")] = p.error;
    }
    const d = parseLength(l.dist, label.distUnits);
    if (!d.ok) errors[fieldLeg(l, "dist")] = d.error;
    if (l.curve) {
      const r = parseLength(l.curve.radius, label.distUnits);
      if (!r.ok) errors[fieldLeg(l, "radius")] = l.curve.radius.trim() ? r.error : "Enter the radius.";
    }
  });
}

/** Compass rule on the grid: the misclosure spread in proportion to each leg's grid length. */
export function bowditch(res: TraverseResult): EN[] | undefined {
  if (!res.linear) return undefined;
  const st = res.stations.map((s) => s.en);
  const lengths = st.slice(1).map((p, i) => Math.hypot(p[0] - st[i][0], p[1] - st[i][1]));
  const total = lengths.reduce((a, b) => a + b, 0);
  if (!total) return undefined;
  const { dE, dN } = res.linear;
  let run = 0;
  return st.map((p, i) => {
    if (i > 0) run += lengths[i - 1];
    return [p[0] - (dE * run) / total, p[1] - (dN * run) / total] as EN;
  });
}

/** Grid and ground area of a loop, curve segments included. */
function areaOf({ crs, job }: { job: Job; pts?: PointsResult; crs?: Crs; geoid?: GeoidGrid }, res: TraverseResult, fromAdjusted: boolean): TraverseResult["area"] {
  if (job.traverse.kind !== "loop" || res.legs.length < 2) return undefined;
  const pts = fromAdjusted && res.adjusted ? res.adjusted : res.stations.map((s) => s.en);
  const ring = pts.slice(0, -1); // the last station is the start again
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
    s += x1 * y2 - x2 * y1;
  }
  let signed = s / 2; // positive counter-clockwise
  let segments = 0;
  for (const l of res.legs) {
    if (!l.curve) continue;
    const gridChord = Math.hypot(l.end[0] - l.start[0], l.end[1] - l.start[1]);
    const d = l.curve.delta * toRad;
    const R = gridChord / (2 * Math.sin(d / 2));
    const seg = (R * R * (d - Math.sin(d))) / 2;
    // A right-hand curve bulges to the left of its chord.
    signed += l.curve.side === "R" ? -seg : seg;
    segments++;
  }
  const grid = Math.abs(signed);
  if (!crs) return { grid, segments, fromAdjusted };
  const csfs = res.stations.slice(0, -1).map((st) => {
    if (st.h === undefined) return undefined;
    const ll = pointAt(crs, st.en).ll;
    return gridGround(crs, ll[0], ll[1], st.h)?.combined;
  });
  if (csfs.some((c) => c === undefined)) return { grid, segments, fromAdjusted };
  const csf = csfs.reduce((a, b) => a! + b!, 0)! / csfs.length;
  return { grid, ground: grid / (csf * csf), csf, segments, fromAdjusted };
}
