import { fromEpsg, getCrs } from "@/lib/geo/crs";
import { heightColumn, isGeographic } from "./columns";
import type { ColumnGuess, Dataset, Label, LabelField, LabelKey } from "./types";

export const LABEL_KEYS: LabelKey[] = ["frame", "version", "epoch", "projection", "heightRef", "units"];

export const LABEL_NAMES: Record<LabelKey, string> = {
  frame: "Frame",
  version: "Version",
  epoch: "Epoch",
  projection: "Projection",
  heightRef: "Height reference",
  units: "Units",
};

export const FRAMES = [
  "NAD83(CSRS)", "NAD83 (original)", "NAD83 (unspecified)", "NATRF2022", "ITRF", "WGS84", "ATS77", "NAD27",
] as const;
export const HEIGHT_REFS = ["ellipsoidal", "CGVD2013", "CGVD28"] as const;
export const UNITS = ["m", "ft", "US survey ft"] as const;

const missing = (): LabelField => ({ source: "missing" });

type Source = { text: string; where: string };

/** First comment line of a file this checker exported (see export.ts). */
export const EXPORT_MARK = /^Coordinate file checked with geo\.leohong\.dev\b/i;

type LabelInput = Pick<Dataset, "headers" | "comments" | "commentLines">;

function sources(d: LabelInput, filename?: string): Source[] {
  const out: Source[] = d.comments.map((c, i) => ({ text: c, where: `comment line ${d.commentLines[i]}` }));
  // A file this checker wrote carries the full label in its comments; the file name may hold stale hints.
  if (EXPORT_MARK.test(d.comments[0] ?? "")) return out.filter((s) => /^(Frame|Epoch|Projection|Units|Heights):/i.test(s.text));
  if (d.headers) out.push({ text: d.headers.join(" "), where: "header row" });
  if (filename) out.push({ text: filename.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " "), where: "file name" });
  return out;
}

function find(srcs: Source[], re: RegExp, map: (m: RegExpMatchArray) => string | undefined): LabelField | undefined {
  for (const s of srcs) {
    const m = s.text.match(re);
    const value = m && map(m);
    if (value) return { value, source: "file", evidence: `${s.where}: "${m![0].trim()}"` };
  }
  return undefined;
}

/** Pre-fill the five-part label (plus units) from comments, headers and the file name. */
export function extractLabel(d: LabelInput, cols: ColumnGuess[], filename?: string, previous?: Label): Label {
  const srcs = sources(d, filename);
  const epsg = find(srcs, /EPSG\s*:?\s*(\d{4,5})/i, (m) => (fromEpsg(+m[1]) ? m[1] : undefined));
  const fromCode = epsg?.value ? fromEpsg(+epsg.value) : undefined;
  const frame = previous?.frame.source === "user" ? previous.frame :
    find(srcs, /NAD\s*83\s*\(\s*(CSRS|SCRS)\s*\)/i, () => "NAD83(CSRS)") ??
    find(srcs, /NAD\s*83\s*\(\s*(original|1986)\s*\)/i, () => "NAD83 (original)") ??
    find(srcs, /NATRF\s*2022/i, () => "NATRF2022") ??
    find(srcs, /\bITRF(?:\s*(?:20\d\d|9\d))?\b/i, () => "ITRF") ??
    find(srcs, /NAD\s*83/i, () => "NAD83 (unspecified)") ??
    find(srcs, /WGS\s*-?\s*84/i, () => "WGS84") ??
    find(srcs, /ATS\s*-?\s*77/i, () => "ATS77") ??
    find(srcs, /NAD\s*-?\s*27/i, () => "NAD27") ??
    (fromCode ? { value: fromCode.frame, source: "file" as const, evidence: epsg!.evidence } : missing());

  let version: LabelField = missing();
  if (frame.value === "NAD83(CSRS)") {
    version =
      find(srcs, /(?:NAD\s*83\s*\(\s*)?(?:CSRS|SCRS)\s*\)\s*,?\s*v(?:ersion)?\s*\.?\s*(\d+(?:\.\d+)?)/i, (m) => `v${m[1]}`) ??
      (fromCode?.version ? { value: fromCode.version, source: "file", evidence: epsg!.evidence } : missing());
  }
  if (frame.value === "ITRF") version = find(srcs, /ITRF\s*(20\d\d|9\d)/i, (m) => m[1]) ?? missing();

  const epoch = find(srcs, /(?:epoch|[ée]poque|ep\.)\s*[:=]?\s*(\d{4}(?:\.\d+)?)/i, (m) => (m[1].includes(".") ? m[1] : `${m[1]}.0`)) ?? missing();

  let projection =
    (fromCode ? { value: fromCode.crs.id, source: "file" as const, evidence: epsg!.evidence } : undefined) ??
    find(srcs, /UTM\s*(?:zone|fuseau)?\s*(\d{1,2})\s*N?\b/i, (m) => (getCrs(`utm${+m[1]}n`) ? `utm${+m[1]}n` : undefined)) ??
    find(srcs, /MTM\s*(?:zone|fuseau)?\s*(\d{1,2})\b/i, (m) => (getCrs(`mtm${+m[1]}`) ? `mtm${+m[1]}` : undefined)) ??
    find(srcs, /\b(NB|New\s*Brunswick|Nouveau-Brunswick)\s*(Double\s*)?St[ée]r[ée]o/i, () => "nb-stereo") ??
    find(srcs, /\b(PEI|P\.E\.I\.?|Prince\s*Edward\s*Isl(and|\.)?|[IÎ]\.-P\.-[ÉE]\.?)\s*St[ée]r[ée]o/i, () => "pei-stereo") ??
    find(srcs, /\b10\s*-?\s*TM\s*\(?\s*(Forest|Resource)?/i, (m) => (m[1]?.toLowerCase() === "resource" ? "ab-10tm-resource" : "ab-10tm-forest")) ??
    find(srcs, /Qu[ée]bec\s*Lambert|Lambert\s*(du\s*)?Qu[ée]bec/i, () => "qc-lambert") ??
    find(srcs, /\b(geographic|g[ée]ographique|lat\s*\/?\s*lon)/i, () => "geographic");
  if (!projection && isGeographic(cols)) projection = { value: "geographic", source: "guessed", evidence: "columns hold latitude and longitude" };

  const hasBothHeights = cols.some((c) => c.kind === "height-orthometric") && cols.some((c) => c.kind === "height-ellipsoidal");
  let heightRef =
    find(srcs, /CGVD\s*-?\s*2013/i, () => "CGVD2013") ??
    find(srcs, /CGVD\s*-?\s*28/i, () => "CGVD28") ??
    (hasBothHeights ? undefined : find(srcs, /(ellipsoid(al)?\s*h(eigh)?t?|\bHAE\b)/i, () => "ellipsoidal"));
  const hc = heightColumn(cols);
  if (!heightRef && !hasBothHeights && hc !== undefined && cols[hc].kind === "height-ellipsoidal") {
    heightRef = { value: "ellipsoidal", source: "file", evidence: cols[hc].evidence };
  }

  let units =
    find(srcs, /\bUS\s*survey\s*f(?:ee|oo)?t\b|\bUSFT\b|\bsft\b/i, () => "US survey ft") ??
    find(srcs, /\bint(?:ernational)?\s*f(?:ee|oo)?t\b/i, () => "ft") ??
    find(srcs, /\b(feet|foot)\b|units?\s*[:=]?\s*ft\b/i, () => "feet") ??
    find(srcs, /\b(metres?|meters?)\b|units?\s*[:=]?\s*m\b/i, () => "m");
  if (!units && !isGeographic(cols)) units = { value: "m", source: "guessed", evidence: "Canadian projected coordinates are almost always metres" };

  const label = {
    frame, version, epoch,
    projection: projection ?? missing(),
    heightRef: heightRef ?? missing(),
    units: units ?? (isGeographic(cols) ? { value: "degrees", source: "guessed", evidence: "latitude and longitude" } : missing()),
  };
  if (previous) {
    for (const key of LABEL_KEYS) {
      if (previous[key].source === "user") label[key] = previous[key];
    }
  }
  return label;
}

/** Which parts the label needs, given the frame and whether there are heights. */
export function requiredParts(label: Label, cols: ColumnGuess[]): LabelKey[] {
  const f = label.frame.value;
  const parts: LabelKey[] = ["frame", "projection"];
  if (f === "NAD83(CSRS)" || f === "ITRF") parts.push("version");
  if (f === "NAD83(CSRS)" || f === "ITRF" || f === "NATRF2022" || f === "WGS84") parts.push("epoch");
  if (heightColumn(cols) !== undefined) parts.push("heightRef");
  return LABEL_KEYS.filter((k) => parts.includes(k));
}

export const isGiven = (f: LabelField) => f.source !== "missing" && !!f.value;

export function setField(label: Label, key: LabelKey, value: string): Label {
  const next: Label = { ...label, [key]: { value: value || undefined, source: "user" } };
  if (key === "frame" && label.frame.value !== next.frame.value) next.version = missing();
  return next;
}
