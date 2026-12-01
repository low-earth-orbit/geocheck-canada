import { findColumn, isGeographic } from "../columns";
import type { CheckInput, Finding } from "../types";
import { between, CAN_LAT, columnValues, fmtRows } from "./util";

/** R03: west longitudes written without the minus sign, which lands points in Asia. */
export function r03(input: CheckInput): Finding[] {
  const { columns: cols } = input;
  if (!isGeographic(cols)) return [];
  const lat = columnValues(input, findColumn(cols, "lat"));
  const lon = columnValues(input, findColumn(cols, "lon"));
  const rows = lon.flatMap((v, i) => (between(v, [52.5, 141.1]) && between(lat[i], CAN_LAT) ? [i] : []));
  if (!rows.length) return [];
  return [{
    rule: "R03",
    severity: "error",
    message: `${rows.length} point${rows.length > 1 ? "s have" : " has"} a positive longitude between 52° and 141° with a Canadian latitude (${fmtRows(rows, input)}). West longitudes are negative, so these points land in Asia.`,
    column: findColumn(cols, "lon"),
    rows,
    suggestion: "Make these longitudes negative (west).",
    likelyFix: { rows, lonLat: rows.map((i) => [-lon[i]!, lat[i]!]) },
  }];
}
