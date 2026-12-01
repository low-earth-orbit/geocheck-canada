import type { Analysis } from "./check";
import { setField } from "./label";
import type { ColumnGuess, ColumnKind, Finding, LabelKey } from "./types";

/** Swap the roles of two column kinds (northing and easting, or latitude and longitude). */
export const swapKinds = (cols: ColumnGuess[], a: ColumnKind, b: ColumnKind): ColumnGuess[] =>
  cols.map((c) => (c.kind === a || c.kind === b ? { ...c, kind: c.kind === a ? b : a, confidence: 1, evidence: "swapped by you" } : c));

/** Apply a finding's one-click fix. Label fields it sets say which rule set them. */
export function applyFix(analysis: Analysis, f: Finding): Analysis {
  if (!f.apply) return analysis;
  let next = analysis;
  if (f.apply.swap === "ne") next = { ...next, columns: swapKinds(next.columns, "northing", "easting") };
  if (f.apply.swap === "latlon") next = { ...next, columns: swapKinds(next.columns, "lat", "lon") };
  for (const [k, v] of Object.entries(f.apply.label ?? {})) {
    const label = setField(next.label, k as LabelKey, v!);
    if (v) label[k as LabelKey] = { ...label[k as LabelKey], evidence: `set by ${f.rule}'s fix` };
    next = { ...next, label };
  }
  return next;
}
