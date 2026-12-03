import { getCrs, inverse } from "@/lib/geo/crs";
import { findColumn, heightColumn, isGeographic, readCell } from "./columns";
import { toNumber } from "./parse";
import type { ColumnGuess, Dataset, Label, Point } from "./types";

// Unspecified feet use the international factor for a provisional plot.
export const UNIT_TO_M: Record<string, number> = { m: 1, feet: 0.3048, ft: 0.3048, "US survey ft": 1200 / 3937 };

/** Turn rows into positions using the column guesses and the declared label. */
export function toPoints(d: Dataset, cols: ColumnGuess[], label: Label): Point[] {
  const idc = findColumn(cols, "id"), codec = findColumn(cols, "code"), hc = heightColumn(cols);
  const geo = isGeographic(cols);
  const xc = geo ? findColumn(cols, "lon") : findColumn(cols, "easting");
  const yc = geo ? findColumn(cols, "lat") : findColumn(cols, "northing");
  const crs = getCrs(label.projection.value);
  const k = UNIT_TO_M[label.units.value ?? "m"] ?? 1;

  return d.rows.map((r, row) => {
    const p: Point = { row, id: idc !== undefined ? r[idc] : String(row + 1), code: codec !== undefined ? r[codec] : undefined };
    const x = readCell(cols, xc, r);
    const y = readCell(cols, yc, r);
    const height = hc !== undefined ? toNumber(r[hc]) : undefined;
    if (height !== undefined) p.h = height * k;
    if (x === undefined || y === undefined) return p;
    if (geo) {
      p.x = x; p.y = y;
      if (Math.abs(y) <= 90 && Math.abs(x) <= 180) p.lonLat = [x, y];
    } else {
      p.x = x * k; p.y = y * k;
      if (crs?.kind === "projected") {
        const ll = inverse(crs, p.x, p.y);
        if (ll.every(Number.isFinite) && Math.abs(ll[1]) <= 90) p.lonLat = ll;
      }
    }
    return p;
  });
}
