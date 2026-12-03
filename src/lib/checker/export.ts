// Write a checked file back out as CSV: corrected column roles, the label in comment lines,
// and optionally coordinates converted to another projection (same frame) and heights
// converted between h and H with the geoid.
//
// The checker reads the labelled comment lines again when an exported file is reopened.
import { forward, getCrs, type Crs } from "@/lib/geo/crs";
import { geoidAt, type GeoidGrid } from "@/lib/geo/geoid";
import type { CheckResult } from "./check";
import { COMMENT_PREFIX } from "./parse";
import { UNIT_TO_M } from "./points";
import type { ColumnGuess, Dataset, Label, LabelField } from "./types";

export type HeightConversion = "add-H" | "add-h";

export type ExportOptions = {
  /** Registry CRS id to convert the coordinates to. Undefined keeps them as in the file. */
  target?: string;
  /** Add an orthometric (H) or ellipsoidal (h) column computed with the geoid. */
  heights?: HeightConversion;
  /** Add decimal latitude and longitude columns next to projected output. */
  latLon?: boolean;
  /** Add a column listing each row's rule ids. */
  findings?: boolean;
  /** Date for the first comment line, YYYY-MM-DD. */
  date?: string;
  /** Extra "Note: …" comment lines. */
  notes?: string[];
};

export type ExportInput = {
  dataset: Dataset;
  columns: ColumnGuess[];
  label: Label;
  result: CheckResult;
  geoid?: GeoidGrid;
};

/** Rules whose findings mean the positions themselves are in doubt. */
export const MISPLACED = ["R01", "R02", "R03", "R04", "R05", "R11", "R12"];

const val = (f: LabelField) => (f.source !== "missing" && f.value ? f.value : undefined);

export function footClarification(label: Label): string | undefined {
  if (label.units.value === "feet") return "Choose which foot the job used under Label → Units. International feet and US survey feet differ by about 10 m in a northing of 5,000,000 m.";
}

/** Why coordinates can't be converted, or undefined when they can. */
export function conversionBlocked({ label, result }: ExportInput): string | undefined {
  const bad = [...new Set(result.findings.filter((f) => MISPLACED.includes(f.rule)).map((f) => f.rule))];
  if (bad.length) return `${bad.join(", ")} say${bad.length === 1 ? "s" : ""} the points may be misplaced. Fix that first: converting would hide the mistake.`;
  if (!result.points.some((p) => p.lonLat)) return "Nothing is plotted yet, so there is nothing to convert. Set the projection in the label.";
  return footClarification(label);
}

/** Kinds of height columns, with "height-unknown" resolved from the label when it can be. */
function heightKinds(columns: ColumnGuess[], label: Label) {
  const ref = val(label.heightRef);
  return columns
    .filter((c) => c.kind.startsWith("height-"))
    .map((c) => {
      let kind = c.kind as "height-ellipsoidal" | "height-orthometric" | "height-unknown";
      if (kind === "height-unknown" && ref) kind = ref === "ellipsoidal" ? "height-ellipsoidal" : "height-orthometric";
      return { index: c.index, kind };
    });
}

/** Why heights can't be converted for this file, or undefined when they can. */
export function heightsBlocked(input: ExportInput, want: HeightConversion): string | undefined {
  const { label, columns, result, geoid } = input;
  const kinds = heightKinds(columns, label);
  if (!kinds.length) return "The file has no height column.";
  const foot = footClarification(label);
  if (foot) return foot;
  if (kinds.some((k) => k.kind === "height-ellipsoidal") && kinds.some((k) => k.kind === "height-orthometric"))
    return "The file already has both ellipsoidal and orthometric heights.";
  const from = want === "add-H" ? "height-ellipsoidal" : "height-orthometric";
  if (!kinds.some((k) => k.kind === from))
    return want === "add-H" ? "Needs ellipsoidal heights (h) in the file." : "Needs orthometric heights (H) in the file.";
  if (val(label.frame) !== "NAD83(CSRS)") return "Only for NAD83(CSRS): the geoid model CGG2013a is defined relative to it.";
  if (want === "add-h" && val(label.heightRef) !== "CGVD2013") return "Only for CGVD2013 heights. CGVD28 needs the HT2_0 model, which isn't in this app.";
  const misplaced = result.findings.some((f) => MISPLACED.includes(f.rule));
  if (misplaced) return "The points may be misplaced, so the geoid would be read in the wrong place.";
  if (!geoid) return "The geoid grid hasn't loaded.";
  if (!result.points.some((p) => p.lonLat && geoidAt(geoid, ...p.lonLat) !== undefined)) return "The points are outside the geoid grid.";
  return undefined;
}

/** Quote a CSV cell when it needs it. */
export function csvCell(s: string): string {
  return /[",\n\r]|^\s|\s$/.test(s) || COMMENT_PREFIX.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** A plain decimal written with a comma becomes a point; everything else is copied as is. */
function decimalPoint(s: string): { text: string; changed: boolean } {
  const t = s.trim();
  return /^[-+]?\d+,\d+$/.test(t) ? { text: t.replace(",", "."), changed: true } : { text: s, changed: false };
}

const fmt = (v: number | undefined, dp: number) => (v === undefined || !Number.isFinite(v) ? "" : v.toFixed(dp));

type Col = { header: string; cell: (row: number) => string };

/** Build the CSV text. */
export function toCsv(input: ExportInput, opts: ExportOptions = {}): string {
  const { dataset, columns, label, result, geoid } = input;
  const { rows, headers } = dataset;
  const kindOf = (k: string) => columns.find((c) => c.kind === k)?.index;
  const geographic = kindOf("lat") !== undefined && kindOf("lon") !== undefined;
  const target = opts.target && !conversionBlocked(input) ? getCrs(opts.target) : undefined;
  const k = UNIT_TO_M[val(label.units) ?? "m"] ?? 1;
  const toMetres = !!target && k !== 1; // projected output and converted heights use metres
  let commas = false;
  const raw = (i: number) => (row: number) => rows[row][i] ?? "";
  const measurement = (i: number | undefined) => (row: number) => {
    if (i === undefined) return "";
    const d = decimalPoint(rows[row][i] ?? "");
    commas ||= d.changed;
    return d.text;
  };
  const cols: Col[] = [];

  const idc = kindOf("id");
  cols.push({ header: "Point", cell: idc === undefined ? (r) => String(r + 1) : raw(idc) });

  const pt = (r: number) => result.points[r];
  if (target?.kind === "geographic") {
    cols.push({ header: "Latitude", cell: (r) => fmt(pt(r)?.lonLat?.[1], 9) });
    cols.push({ header: "Longitude", cell: (r) => fmt(pt(r)?.lonLat?.[0], 9) });
  } else if (target) {
    const en = (r: number) => (pt(r)?.lonLat ? forward(target, ...pt(r).lonLat!) : undefined);
    cols.push({ header: "Northing", cell: (r) => fmt(en(r)?.[1], 3) });
    cols.push({ header: "Easting", cell: (r) => fmt(en(r)?.[0], 3) });
  } else if (geographic) {
    cols.push({ header: "Latitude", cell: measurement(kindOf("lat")) });
    cols.push({ header: "Longitude", cell: measurement(kindOf("lon")) });
  } else {
    cols.push({ header: "Northing", cell: measurement(kindOf("northing")) });
    cols.push({ header: "Easting", cell: measurement(kindOf("easting")) });
  }

  const kinds = heightKinds(columns, label);
  const HEADER = { "height-ellipsoidal": "Ellipsoidal height", "height-orthometric": "Orthometric height", "height-unknown": "Height" };
  for (const h of kinds) {
    const metres = (r: number) => {
      const v = Number(decimalPoint(rows[r][h.index] ?? "").text);
      return rows[r][h.index]?.trim() && Number.isFinite(v) ? v * k : undefined;
    };
    cols.push({ header: HEADER[h.kind], cell: toMetres ? (r) => fmt(metres(r), 3) : measurement(h.index) });
  }
  const conv = opts.heights && !heightsBlocked(input, opts.heights) ? opts.heights : undefined;
  if (conv && geoid) {
    const src = kinds.find((h) => h.kind === (conv === "add-H" ? "height-ellipsoidal" : "height-orthometric"))!;
    const outUnit = toMetres ? 1 : k; // the new column is in the same unit as the others
    cols.push({
      header: conv === "add-H" ? "Orthometric height" : "Ellipsoidal height",
      cell: (r) => {
        const p = pt(r);
        const v = Number(decimalPoint(rows[r][src.index] ?? "").text);
        const N = p?.lonLat ? geoidAt(geoid, ...p.lonLat) : undefined;
        if (N === undefined || !rows[r][src.index]?.trim() || !Number.isFinite(v)) return "";
        const m = v * k + (conv === "add-H" ? -N : N);
        return fmt(m / outUnit, 3);
      },
    });
  }

  const codec = kindOf("code");
  if (codec !== undefined) cols.push({ header: "Code", cell: raw(codec) });

  if (opts.latLon && target?.kind !== "geographic" && !conversionBlocked(input)) {
    // Not "Latitude": the checker would then read the file as geographic.
    cols.push({ header: "Decimal latitude", cell: (r) => fmt(pt(r)?.lonLat?.[1], 9) });
    cols.push({ header: "Decimal longitude", cell: (r) => fmt(pt(r)?.lonLat?.[0], 9) });
  }

  for (const c of columns) {
    const extraName = c.kind === "id" && c.index !== idc;
    const extraCode = c.kind === "code" && c.index !== codec;
    if (c.kind !== "unknown" && !extraName && !extraCode) continue;
    cols.push({ header: headers?.[c.index] || `Column ${c.index + 1}`, cell: raw(c.index) });
  }

  if (opts.findings) {
    const byRow = new Map<number, string[]>();
    for (const f of result.findings) for (const r of f.rows ?? []) {
      const list = byRow.get(r) ?? [];
      if (!list.includes(f.rule)) list.push(f.rule);
      byRow.set(r, list);
    }
    cols.push({ header: "Findings", cell: (r) => (byRow.get(r) ?? []).join(" ") });
  }

  const body = rows.map((_, r) => cols.map((c) => csvCell(c.cell(r))).join(","));
  const head = [...comments(input, { target, toMetres, conv, commas, date: opts.date, outputCrs: target ?? getCrs(val(label.projection)) }), ...(opts.notes ?? [])];
  return [...head.map((l) => `# ${l}`), cols.map((c) => csvCell(c.header)).join(","), ...body].join("\n") + "\n";
}

function comments(
  { label, columns }: ExportInput,
  o: { target?: Crs; toMetres: boolean; conv?: HeightConversion; commas: boolean; date?: string; outputCrs?: Crs },
): string[] {
  const frame = val(label.frame);
  const version = val(label.version);
  const out = [`Coordinate file checked with geo.leohong.dev${o.date ? ` on ${o.date}` : ""}`];
  if (!frame) out.push("Frame: unknown");
  else if (frame === "NAD83(CSRS)") out.push(`Frame: NAD83(CSRS)${version ? ` ${version.startsWith("v") ? version : `v${version}`}` : ", version unknown"}`);
  else if (frame === "ITRF") out.push(`Frame: ITRF${version ?? ", version unknown"}`);
  else out.push(`Frame: ${frame}`);
  const epoch = val(label.epoch);
  if (epoch || ["NAD83(CSRS)", "ITRF", "NATRF2022", "WGS84"].includes(frame ?? "")) out.push(`Epoch: ${epoch ?? "unknown"}`);
  out.push(`Projection: ${o.outputCrs ? (o.outputCrs.kind === "geographic" ? "geographic (latitude and longitude, degrees)" : o.outputCrs.name) : "unknown"}`);
  const units = o.toMetres ? "m" : val(label.units);
  if (o.outputCrs?.kind !== "geographic" || (units && units !== "degrees" && columns.some((c) => c.kind.startsWith("height"))))
    out.push(`Units: ${units === "ft" ? "international ft" : units ?? "unknown"}`);
  const kinds = heightKinds(columns, label);
  if (kinds.length) {
    const hasH = kinds.some((k) => k.kind === "height-orthometric") || o.conv === "add-H";
    const hasE = kinds.some((k) => k.kind === "height-ellipsoidal") || o.conv === "add-h";
    const ref = val(label.heightRef);
    const datum = o.conv === "add-H" ? "CGVD2013" : ref && ref !== "ellipsoidal" ? ref : "datum unknown";
    out.push(`Heights: ${hasH ? `orthometric, ${datum}` : ""}${hasH && hasE ? "; also " : ""}${hasE ? "ellipsoidal heights (h)" : ""}${!hasH && !hasE ? "type unknown" : ""}`);
  }
  if (o.target) out.push("Note: coordinates converted from the source projection with the same frame and epoch (exact; to 1 mm or 1e-9 degrees).");
  if (o.toMetres) out.push(`Note: lengths converted to metres (factor ${UNIT_TO_M[val(label.units)!]} per source unit).`);
  if (o.conv) {
    out.push(`Note: ${o.conv === "add-H" ? "orthometric heights computed as H = h - N" : "ellipsoidal heights computed as h = H + N"} with the CGG2013a geoid resampled to 4 minutes.`);
    out.push("Note: approximate, about 1 cm typical and up to 0.3 m in steep mountains. Use NRCan GPS-H for survey work.");
  }
  if (o.commas) out.push("Note: decimal commas written as points.");
  return out;
}

/** Download file name: the original name with "-checked" added. */
export function exportName(filename: string): string {
  const base = filename.trim().replace(/\.[a-z0-9]+$/i, "") || "coordinates";
  return `${base}-checked.csv`;
}
