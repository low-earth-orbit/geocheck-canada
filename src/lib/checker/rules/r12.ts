import { declaredProjected, FITS, insideShare, looksLocal, projectedValues, unitFactor } from "../readings";
import type { CheckInput, Finding } from "../types";

/** R12: small values that look like an assumed local grid (such as N 5000, E 1000). */
export function r12(input: CheckInput): Finding[] {
  const xy = projectedValues(input);
  if (!xy || !looksLocal(xy)) return [];
  const crs = declaredProjected(input);
  if (crs && insideShare(xy, crs, unitFactor(input)) >= FITS) return [];
  return [{
    rule: "R12",
    severity: "error",
    message: "The northings and eastings are all under 100 km, like an assumed local grid (for example N 5000, E 1000 at the first station). No Canadian map projection gives values this small here, so the points can't be placed on the Earth.",
    rows: xy.rows,
    suggestion: "Tie the job to control (at least two points with known coordinates) and transform it, or ask for the file in a map projection.",
  }];
}
