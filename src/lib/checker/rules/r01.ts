import { findColumn, isGeographic } from "../columns";
import type { CheckInput, Finding } from "../types";
import { columnValues, fmtRows } from "./util";

/** R01: latitude outside ±90° or longitude outside ±180°. */
export function r01(input: CheckInput): Finding[] {
  if (!isGeographic(input.columns)) return [];
  const lat = columnValues(input, findColumn(input.columns, "lat"));
  const lon = columnValues(input, findColumn(input.columns, "lon"));
  const rows = lat.flatMap((v, i) => ((v !== undefined && Math.abs(v) > 90) || (lon[i] !== undefined && Math.abs(lon[i]!) > 180) ? [i] : []));
  if (!rows.length) return [];
  return [{
    rule: "R01",
    severity: "error",
    message: `${rows.length} point${rows.length > 1 ? "s have" : " has"} a latitude beyond ±90° or a longitude beyond ±180° (${fmtRows(rows, input)}).`,
    rows,
    suggestion: "Check whether these are projected coordinates (metres) or DMS written without separators.",
  }];
}
