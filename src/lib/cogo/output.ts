// What leaves the COGO page: a CSV in the checker's format, points for map mode, and the hand-off
// that brings points in from the checker or map mode.
import { analyze, check, type Analysis } from "@/lib/checker/check";
import { setField } from "@/lib/checker/label";
import { csvCell, toCsv } from "@/lib/checker/export";
import { forward, getCrs, inverse, utmZoneFor, type Crs } from "@/lib/geo/crs";
import type { ImportedPoints, LonLat } from "@/lib/mapmode/features";
import { findColumn, heightColumn, isGeographic } from "@/lib/checker/columns";
import { crsOf, emptyJob, newId, type CogoLabel, type HeightType, type Job, type KnownPoint } from "./job";
import type { EN } from "./reduce";
import { CHECKER_UNIT, TO_M, type CoordUnit } from "./units";

export const COGO_NOTES = [
  "Note: check computation, not a survey record.",
  "Note: the Computed column marks points computed by traverse; their heights are left blank.",
];

const HEIGHT_REF: Record<HeightType, string> = { h: "ellipsoidal", CGVD2013: "CGVD2013", CGVD28: "CGVD28", "": "" };
const HEIGHT_HEAD: Record<HeightType, string> = { h: "Ellipsoidal height", CGVD2013: "Orthometric height", CGVD28: "Orthometric height", "": "Height" };

export type OutPoint = { name: string; code: string; en: EN; hTyped?: number; computed: boolean };

/** Known and computed points as CSV in the checker's format, label in comment lines. */
export function cogoCsv(job: Job, points: OutPoint[], date?: string): string {
  const k = TO_M[job.label.coordUnits];
  const anyH = points.some((p) => p.hTyped !== undefined);
  const head = ["Point", "Northing", "Easting", ...(anyH ? [HEIGHT_HEAD[job.label.heights]] : []), "Code", "Computed"];
  const rows = points.map((p) =>
    [p.name, (p.en[1] / k).toFixed(3), (p.en[0] / k).toFixed(3), ...(anyH ? [p.hTyped === undefined ? "" : (p.hTyped / k).toFixed(3)] : []), p.code, p.computed ? "yes" : ""].map(csvCell).join(","),
  );
  let a = analyze([head.join(","), ...rows].join("\n"));
  const crs = crsOf(job.label);
  for (const [key, v] of [
    ["frame", job.label.frame], ["epoch", job.label.epoch], ["projection", crs?.id ?? ""],
    ["units", CHECKER_UNIT[job.label.coordUnits]], ["heightRef", anyH ? HEIGHT_REF[job.label.heights] : ""],
  ] as const) a = { ...a, label: setField(a.label, key, v) };
  // The Computed column must stay a column of its own, not be read as codes.
  a = { ...a, columns: a.columns.map((c) => (a.dataset.headers?.[c.index] === "Computed" ? { ...c, kind: "unknown" } : c)) };
  return toCsv({ ...a, result: check(a) }, { date, notes: COGO_NOTES });
}

/** Known and computed points for map mode's import (positions in latitude and longitude). */
export function toMapImport(job: Job, points: OutPoint[]): ImportedPoints | undefined {
  const crs = crsOf(job.label);
  if (!crs) return undefined;
  return {
    name: "COGO",
    points: points.map((p) => ({ id: p.name, code: p.computed ? `${p.code ? `${p.code} ` : ""}(computed)` : p.code, lonLat: inverse(crs, ...p.en) as LonLat })),
  };
}

// ---- Hand-off into COGO --------------------------------------------------------------------------

/** Points sent to COGO from the checker or map mode, read once. Not map mode's key: that one carries only latitude and longitude. */
export const COGO_IMPORT_KEY = "geo.cogo.import";

export type CogoImport = {
  /** Where the points came from, in words: "the checker (survey.csv)". */
  source: string;
  label: { projection: string; frame?: string; epoch?: string; coordUnits: CoordUnit; heights: HeightType };
  /** Coordinates and heights in the label's unit. */
  points: { name: string; code?: string; e: number; n: number; h?: number }[];
  /** Number of points before applying the handoff limit. */
  total?: number;
  /** Anything done to the points on the way, said on arrival. */
  note?: string;
};

export const MAX_COGO_IMPORT = 500;

/** Trim before serializing so discarded points never take up browser storage. */
export function serializeCogoImport(imp: CogoImport): string {
  if (imp.points.length <= MAX_COGO_IMPORT) return JSON.stringify(imp);
  return JSON.stringify({ ...imp, total: imp.points.length, points: imp.points.slice(0, MAX_COGO_IMPORT) });
}

/** A new job holding the imported points and their label. */
export function jobFromImport(imp: CogoImport): Job {
  const job = emptyJob();
  const crs = getCrs(imp.label.projection);
  job.label = {
    ...job.label,
    projection: crs?.kind === "projected" ? crs.id : "",
    frame: imp.label.frame ?? job.label.frame,
    epoch: imp.label.epoch ?? "",
    coordUnits: imp.label.coordUnits,
    distUnits: imp.label.coordUnits,
    heights: imp.label.heights,
  };
  const seen = new Set<string>();
  job.points = imp.points.slice(0, MAX_COGO_IMPORT).map((p, i) => {
    let name = p.name.trim() || String(i + 1);
    while (seen.has(name)) name = `${name}'`;
    seen.add(name);
    const f = (v: number) => String(Math.round(v * 1e4) / 1e4);
    return { id: newId("p"), name, code: p.code ?? "", e: f(p.e), n: f(p.n), h: p.h === undefined ? "" : f(p.h) };
  });
  const names = job.points.map((p) => p.name);
  if (names.length >= 2) job.inverse = { from: names[0], to: names[1] };
  if (names.length) job.traverse = { ...job.traverse, start: names[0], backsight: names[1] ?? "" };
  return job;
}

/** Points in latitude and longitude for COGO: projected with `crs`, or with the UTM zone of their centre when it is geographic. */
export function importFromLonLat(
  source: string,
  points: { name: string; code?: string; lonLat: LonLat; h?: number }[],
  crs: Crs | undefined,
  extra: { frame?: string; epoch?: string; heights: HeightType },
): CogoImport {
  let target = crs?.kind === "projected" ? crs : undefined;
  let note: string | undefined;
  if (!target) {
    const lon = points.reduce((s, p) => s + p.lonLat[0], 0) / Math.max(points.length, 1);
    target = getCrs(`utm${utmZoneFor(lon)}n`);
    note = `Converted from latitude and longitude to ${target?.name ?? "UTM"}.`;
  }
  return {
    source,
    note,
    label: { projection: target?.id ?? "", frame: extra.frame, epoch: extra.epoch, coordUnits: "m", heights: extra.heights },
    points: points.map((p) => {
      const [e, n] = target ? forward(target, ...p.lonLat) : [NaN, NaN];
      return { name: p.name, code: p.code, e, n, h: p.h };
    }).filter((p) => Number.isFinite(p.e) && Number.isFinite(p.n)),
  };
}

// ---- Pasted text ---------------------------------------------------------------------------------

export type Pasted = { points: KnownPoint[]; label: Partial<CogoLabel>; notes: string[]; error?: string };

const HEIGHT_FROM_REF: Record<string, HeightType> = { ellipsoidal: "h", CGVD2013: "CGVD2013", CGVD28: "CGVD28" };

/** COGO reads one height per point. In dual-height files the datum describes only H. */
export function importedHeightType(a: Analysis): HeightType {
  const ref = HEIGHT_FROM_REF[a.label.heightRef.value ?? ""] ?? "";
  const hc = heightColumn(a.columns);
  const kind = hc === undefined ? undefined : a.columns[hc].kind;
  if (kind === "height-ellipsoidal") return "h";
  if (kind === "height-orthometric" && ref === "h") return "";
  return ref;
}

/**
 * Points from pasted text or a checker CSV, read with the checker's own reader: columns from the
 * header (or P, N, E, Z, D order), and the label from what the text says about itself.
 */
export function pointsFromText(text: string): Pasted {
  const a = analyze(text);
  const notes: string[] = [];
  if (!a.dataset.rows.length) return { points: [], label: {}, notes, error: "No rows to read." };
  if (isGeographic(a.columns))
    return { points: [], label: {}, notes, error: "These are latitudes and longitudes. COGO needs grid coordinates: open the file in the checker and use Open in COGO, which converts them." };
  const col = (k: Parameters<typeof findColumn>[1]) => findColumn(a.columns, k);
  const ec = col("easting"), nc = col("northing"), idc = col("id"), cc = col("code"), hc = heightColumn(a.columns);
  if (ec === undefined || nc === undefined) return { points: [], label: {}, notes, error: "Couldn't find easting and northing columns. Use a header row such as Point, Northing, Easting, Height, Code." };
  const cell = (r: string[], i: number | undefined) => (i === undefined ? "" : (r[i] ?? "").trim());
  const measurement = (r: string[], i: number | undefined) => cell(r, i).replace(/^([-+]?\d+),(\d+)$/, "$1.$2");
  const points = a.dataset.rows.map((r, i) => ({
    id: newId("p"), name: cell(r, idc) || String(i + 1), code: cell(r, cc), e: measurement(r, ec), n: measurement(r, nc), h: measurement(r, hc),
  }));
  const label: Partial<CogoLabel> = {};
  const said = (f: { source: string; value?: string }) => f.source === "file" && f.value;
  const L = a.label;
  if (said(L.projection) && getCrs(L.projection.value)?.kind === "projected") label.projection = L.projection.value;
  if (said(L.frame)) label.frame = L.frame.value;
  if (said(L.epoch)) label.epoch = L.epoch.value;
  if (said(L.units)) {
    const u = L.units.value;
    label.coordUnits = u === "US survey ft" ? "usft" : u === "ft" || u === "feet" ? "ft" : "m";
    if (u === "feet") notes.push("The text says feet without saying which. International feet are assumed. Check the label.");
  }
  const heights = importedHeightType(a);
  if (heights) label.heights = heights;
  else if (hc !== undefined && a.columns[hc].kind === "height-orthometric") notes.push("The heights are orthometric, but their datum isn't given. Set it in the label.");
  if (!a.dataset.headers) notes.push("No header row, so P, N, E, Z, D order is assumed.");
  const taken = Object.keys(label);
  if (taken.length) notes.push(`Label taken from the text: ${taken.map((k) => ({ projection: "projection", frame: "frame", epoch: "epoch", coordUnits: "units", heights: "heights" })[k]).join(", ")}.`);
  return { points, label, notes };
}
