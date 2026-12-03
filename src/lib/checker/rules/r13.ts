import { geoidAt, GEOID_NAME } from "@/lib/geo/geoid";
import { findColumn } from "../columns";
import { unitFactor } from "../readings";
import type { CheckInput, Finding } from "../types";
import { columnValues, fmtRows } from "./util";

// The 4′ grid is within 7.6 cm of the full CGG2013a grid for 99.9% of Canada (29 cm at worst in
// steep mountains), so differences under 15 cm are not reported.
export const R13_TOL = 0.15;

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** R13: with both h and H, h - H should equal the geoid height N from CGG2013a. */
export function r13(input: CheckInput): Finding[] {
  const hc = findColumn(input.columns, "height-ellipsoidal"), Hc = findColumn(input.columns, "height-orthometric");
  if (hc === undefined || Hc === undefined) return [];
  const note = (message: string): Finding[] => [{ rule: "R13", severity: "info", message, learn: "/learn/#height" }];
  const ref = input.label.heightRef.value, frame = input.label.frame.value;
  if (ref === "CGVD28")
    return note("The orthometric heights are labelled CGVD28. The geoid check uses CGG2013a, which belongs to CGVD2013, so it was skipped (CGVD28 would need NRCan's HT2_0 model).");
  if (frame && frame !== "NAD83(CSRS)" && frame !== "NAD83 (unspecified)")
    return note(`CGG2013a is referenced to NAD83(CSRS). Ellipsoidal heights in ${frame} differ by up to about a metre, so the geoid check was skipped.`);
  if (!input.geoid) return note("The geoid check (R13) needs the CGG2013a grid, which hasn't loaded.");

  const h = columnValues(input, hc), H = columnValues(input, Hc);
  const metres = unitFactor(input);
  const res: { row: number; r: number; n: number }[] = [];
  let outside = 0;
  input.points.forEach((p) => {
    const a = h[p.row], b = H[p.row];
    if (a === undefined || b === undefined || !p.lonLat) return;
    const n = geoidAt(input.geoid!, p.lonLat[0], p.lonLat[1]);
    if (n === undefined) { outside++; return; }
    res.push({ row: p.row, r: (a - b) * metres - n, n });
  });
  if (!res.length) return outside ? note("The points are outside the geoid grid, so R13 was skipped.") : [];

  const m = median(res.map((x) => x.r));
  const assumed = [
    !ref ? "CGVD2013 heights" : "",
    frame !== "NAD83(CSRS)" ? "NAD83(CSRS) ellipsoidal heights" : "",
  ].filter(Boolean);
  const assumes = assumed.length ? ` This assumes ${assumed.join(" and ")}.` : "";
  const out: Finding[] = [];
  if (Math.abs(m) > R13_TOL) {
    const swapped = res.filter((x) => Math.abs(x.r + 2 * x.n) < R13_TOL).length / res.length >= 0.8;
    out.push({
      rule: "R13",
      severity: "warning",
      message: swapped
        ? `h − H comes out as −N for most points, so the ellipsoidal and orthometric height columns look swapped.${assumes}`
        : `h − H differs from the ${GEOID_NAME} geoid height by ${m.toFixed(2)} m (median over ${res.length} points). Likely causes: CGVD28 heights labelled as CGVD2013, or ellipsoidal heights from another frame or epoch.${assumes}`,
      rows: res.map((x) => x.row),
      suggestion: swapped ? "Swap the two height columns." : "Check which datum the orthometric heights are in, and the frame of the GNSS heights.",
      learn: "/learn/#height",
    });
  }
  const odd = res.filter((x) => Math.abs(x.r - m) > R13_TOL).map((x) => x.row);
  if (odd.length && odd.length < res.length)
    out.push({
      rule: "R13",
      severity: "warning",
      message: `For ${odd.length} point${odd.length > 1 ? "s" : ""}, h − H doesn't match the geoid like the rest do (${fmtRows(odd, input)}). Their h or H may come from another source or datum, or be mistyped.${assumes}`,
      rows: odd,
      suggestion: "Check these heights against the field notes or processing report.",
      learn: "/learn/#height",
    });
  return out;
}
