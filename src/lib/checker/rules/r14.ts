import { findColumn, isGeographic } from "../columns";
import { toNumber } from "../parse";
import type { CheckInput, Finding } from "../types";
import { fmtRows } from "./util";

const decimals = (s: string) => {
  const m = s.trim().match(/[.,](\d+)$/);
  return m ? m[1].length : 0;
};

/** R14: coordinates written with mixed or coarse precision. */
export function r14(input: CheckInput): Finding[] {
  const geo = isGeographic(input.columns);
  const cols = (geo ? ["lat", "lon"] : ["northing", "easting"]).map((k) => findColumn(input.columns, k as "lat")).filter((c) => c !== undefined);
  if (!cols.length) return [];
  // Per row, the fewest decimals across the coordinate columns. DMS cells are skipped.
  const per = input.dataset.rows.map((r) => {
    const cells = cols.map((c) => r[c!]).filter((s) => s !== undefined && toNumber(s) !== undefined);
    return cells.length ? Math.min(...cells.map(decimals)) : undefined;
  });
  const counts = new Map<number, number>();
  per.forEach((d) => d !== undefined && counts.set(d, (counts.get(d) ?? 0) + 1));
  if (!counts.size) return [];
  const mode = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const out: Finding[] = [];

  // Exporters that drop trailing zeros make some values look shorter. If no full-precision value ends in 0, assume that.
  const full = input.dataset.rows.flatMap((r, i) => (per[i] === mode ? cols.map((c) => r[c]).filter((v) => toNumber(v) !== undefined) : []));
  const strips = full.length >= 30 && !full.some((s) => /[.,]\d*0$/.test(s.trim()));
  const short = per.flatMap((d, i) => (d !== undefined && d <= mode - 2 ? [i] : []));
  if (short.length && !strips)
    out.push({
      rule: "R14",
      severity: "info",
      message: `Most coordinates have ${mode} decimal places, but ${short.length} row${short.length > 1 ? "s have" : " has"} fewer (${fmtRows(short, input)}). They may have been rounded, typed by hand or come from another source.`,
      rows: short,
      suggestion: "Check where these points came from before using them for anything precise.",
    });

  const resolution = ["100 km", "10 km", "1 km", "100 m", "10 m"];
  const projectedUnits = ["ft", "feet", "US survey ft"].includes(input.label.units.value ?? "") ? "feet" : "metres";
  const coarse = geo ? mode <= 4 : mode === 0;
  if (coarse)
    out.push({
      rule: "R14",
      severity: "info",
      message: geo
        ? `Most latitudes and longitudes have ${mode} decimal places, which resolves about ${resolution[mode]} in latitude. Survey work usually needs 7 or 8.`
        : `Most coordinates are whole ${projectedUnits}. That is coarse for survey work, which usually needs millimetres.`,
      suggestion: "Ask for a re-export at full precision.",
    });
  return out;
}
