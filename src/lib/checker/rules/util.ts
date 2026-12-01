import { readCell } from "../columns";
import type { CheckInput } from "../types";

/** Numeric values of one column, per row (undefined where not a number). */
export const columnValues = (input: CheckInput, col: number | undefined) =>
  input.dataset.rows.map((r) => readCell(input.columns, col, r));

export const fmtRows = (rows: number[], input: CheckInput) => {
  const lines = rows.map((r) => input.dataset.lines[r]);
  return lines.length <= 5 ? `line ${lines.join(", ")}` : `lines ${lines.slice(0, 5).join(", ")} and ${lines.length - 5} more`;
};

/** Canadian latitude and (western) longitude ranges, generous at the edges. */
export const CAN_LAT = [41.6, 83.2] as const;
export const CAN_LON_W = [-141.1, -52.5] as const;
export const between = (v: number | undefined, [lo, hi]: readonly [number, number]) => v !== undefined && v >= lo && v <= hi;

/** Typical UTM easting and Canadian northing ranges, in metres. */
export const UTM_E = [100_000, 900_000] as const;
export const CAN_N = [4_500_000, 9_400_000] as const;

/** True when at least `share` of the defined values pass. */
export function most<T>(vals: (T | undefined)[], ok: (v: T, i: number) => boolean, share = 0.8): boolean {
  const idx = vals.map((v, i) => [v, i] as const).filter(([v]) => v !== undefined);
  return idx.length > 0 && idx.filter(([v, i]) => ok(v as T, i)).length / idx.length >= share;
}
