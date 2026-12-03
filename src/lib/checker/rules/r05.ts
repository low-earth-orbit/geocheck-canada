import { bestNear, declaredProjected, FITS, fittingCrs, insideShare, looksLocal, outsideRows, projectedValues, unitFactor } from "../readings";
import { inverse } from "@/lib/geo/crs";
import type { CheckInput, Finding } from "../types";

const names = (list: { name: string }[]) =>
  list.length <= 3 ? list.map((c) => c.name).join(", ") : `${list.length} others, including ${list.slice(0, 2).map((c) => c.name).join(" and ")}`;

/** R05: projected values that don't fit the declared projection. */
export function r05(input: CheckInput): Finding[] {
  const crs = declaredProjected(input);
  const xy = projectedValues(input);
  if (!crs || !xy || looksLocal(xy)) return [];
  const k = unitFactor(input);
  if (insideShare(xy, crs, k) >= FITS) return [];
  const rows = outsideRows(xy, crs, k);
  const mid = (c: { area: number[] }) => [(c.area[0] + c.area[2]) / 2, (c.area[1] + c.area[3]) / 2];
  const dist = (c: { area: number[] }) => Math.hypot(mid(c)[0] - mid(crs)[0], mid(c)[1] - mid(crs)[1]);
  const cands = fittingCrs(xy, k, crs.id).sort((a, b) => dist(a) - dist(b)); // nearest first, for the message
  const pick = bestNear(cands, crs);
  const fit = pick
    ? `The values fit ${pick.name} instead.`
    : cands.length
      ? `They would fit ${names(cands)}.`
      : "No other projection in the list fits them either.";
  return [{
    rule: "R05",
    severity: "error",
    message: `Read as ${crs.name}, ${rows.length} of ${xy.rows.length} points fall outside the area it covers. ${fit}`,
    rows,
    suggestion: pick ? `Check the job's projection. If it is ${pick.name}, change it in the label.` : "Check the projection and zone in the label.",
    likelyFix: pick
      ? { rows: xy.rows, lonLat: xy.rows.map((_, j) => inverse(pick, xy.e[j] * k, xy.n[j] * k)) }
      : undefined,
    apply: pick ? { text: `Use ${pick.name}`, label: { projection: pick.id } } : undefined,
    learn: "/learn/#recipe",
  }];
}
