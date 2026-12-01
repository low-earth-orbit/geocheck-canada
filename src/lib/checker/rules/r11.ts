import { inverse } from "@/lib/geo/crs";
import { UNIT_TO_M } from "../points";
import { declaredProjected, FITS, insideShare, outsideRows, projectedValues, unitFactor } from "../readings";
import type { CheckInput, Finding } from "../types";

/** R11: projected values that only fit the declared projection when read in another unit (usually feet). */
export function r11(input: CheckInput): Finding[] {
  const crs = declaredProjected(input);
  const xy = projectedValues(input);
  if (!crs || !xy) return [];
  const k = unitFactor(input);
  if (insideShare(xy, crs, k) >= FITS) return [];
  const declared = input.label.units.value ?? "m";
  const fits = Object.entries(UNIT_TO_M).filter(([u, f]) => u !== declared && insideShare(xy, crs, f) >= FITS);
  if (!fits.length) return [];
  const [unit, f] = fits[0];
  const feet = fits.every(([u]) => u.includes("ft"));
  const as = feet ? "feet (international or US survey: they differ by 2 parts per million)" : unit;
  return [{
    rule: "R11",
    severity: "warning",
    message: `Read in ${declared === "m" ? "metres" : declared}, the points fall outside ${crs.name}. Read as ${as}, they fit. The file is probably in ${feet ? "feet" : unit}.`,
    rows: outsideRows(xy, crs, k),
    suggestion: `Set the units in the label to ${feet ? "ft or US survey ft, whichever the job used" : unit}.`,
    apply: { text: `Set units to ${unit}`, label: { units: unit } },
    likelyFix: { rows: xy.rows, lonLat: xy.rows.map((_, j) => inverse(crs, xy.e[j] * f, xy.n[j] * f)) },
  }];
}
