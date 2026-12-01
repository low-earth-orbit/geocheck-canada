import { dms, quadrant, type AngleFormat } from "@/lib/cogo/angles";
import { showLength, UNIT_SHORT, type DistUnit } from "@/lib/cogo/units";

export const m3 = (v: number) => `${v.toFixed(3)} m`;
export const fixed = (v: number, dp = 3) => v.toFixed(dp);
/** A signed value with a typographic minus: +0.017, −0.030. */
export const signed = (v: number, dp = 3) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(dp)}`;
/** A factor to 8 decimals, with its difference from 1 in parts per million. */
export const factor = (v: number) => `${v.toFixed(8)} (${((v - 1) * 1e6 >= 0 ? "+" : "−") + Math.abs((v - 1) * 1e6).toFixed(1)} ppm)`;
/** A length in metres, and in the job's unit when that isn't metres. */
export const len = (v: number, unit: DistUnit) => (unit === "m" ? m3(v) : `${showLength(v, unit)} (${m3(v)})`);
/** A bearing as d°m′s″ (and as a quadrant bearing when that is the job's format). */
export const brg = (v: number, format: AngleFormat) => (format === "quadrant" ? `${quadrant(v, 1)} (${dms(v, 1)})` : dms(v, 1));
export const unitShort = (u: DistUnit) => UNIT_SHORT[u];
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
