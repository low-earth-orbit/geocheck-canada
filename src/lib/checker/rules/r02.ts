import { getCrs, inArea, inverse } from "@/lib/geo/crs";
import { findColumn, isGeographic } from "../columns";
import { UNIT_TO_M } from "../points";
import type { CheckInput, Finding } from "../types";
import { between, CAN_LAT, CAN_LON_W, CAN_N, columnValues, most, UTM_E } from "./util";

/** R02: axes swapped (latitude and longitude, or northing and easting). */
export function r02(input: CheckInput): Finding[] {
  const { columns: cols } = input;
  if (isGeographic(cols)) {
    const latc = findColumn(cols, "lat")!, lonc = findColumn(cols, "lon")!;
    const lat = columnValues(input, latc), lon = columnValues(input, lonc);
    const swapped = most(lat, (v) => between(v, CAN_LON_W)) && most(lon, (v) => between(v, CAN_LAT));
    if (!swapped) return [];
    const rows = lat.flatMap((v, i) => (v !== undefined && lon[i] !== undefined ? [i] : []));
    return [{
      rule: "R02",
      severity: "error",
      message: "The latitude column holds values that look like Canadian longitudes, and the longitude column looks like latitudes. The columns are probably swapped.",
      column: latc,
      rows,
      suggestion: "Swap the latitude and longitude columns.",
      likelyFix: { rows, lonLat: rows.map((i) => [lat[i]!, lon[i]!]) },
      apply: { text: "Swap latitude and longitude", swap: "latlon" },
    }];
  }

  const nc = findColumn(cols, "northing"), ec = findColumn(cols, "easting");
  if (nc === undefined || ec === undefined) return [];
  const k = UNIT_TO_M[input.label.units.value ?? "m"] ?? 1;
  const n = columnValues(input, nc).map((v) => (v === undefined ? v : v * k));
  const e = columnValues(input, ec).map((v) => (v === undefined ? v : v * k));
  const rows = n.flatMap((v, i) => (v !== undefined && e[i] !== undefined ? [i] : []));
  if (!rows.length) return [];
  const crs = getCrs(input.label.projection.value);
  const proj = crs?.kind === "projected" ? crs : undefined;
  // With a known projection, test where the points land; without one, fall back to typical UTM ranges.
  const lands = (east: number, north: number) => (proj ? inArea(proj, inverse(proj, east, north)) : false);
  const swapped = proj
    ? most(rows, (i) => !lands(e[i]!, n[i]!)) && most(rows, (i) => lands(n[i]!, e[i]!))
    : most(n, (v) => between(v, UTM_E)) && most(e, (v) => between(v, CAN_N));
  if (!swapped) return [];
  const fix = proj ? { rows, lonLat: rows.map((i) => inverse(proj, n[i]!, e[i]!)) } : undefined;
  return [{
    rule: "R02",
    severity: "error",
    message: `${proj
      ? `Read as given, the points fall outside the area ${proj.name} covers. Read with northing and easting swapped, they fall inside it.`
      : "The northing column holds easting-sized values and the easting column holds northing-sized values."} The file is probably in E, N order (PENZD), not N, E (PNEZD).`,
    column: nc,
    rows,
    suggestion: "Swap the northing and easting columns, or re-export the file in P, N, E, Z, D order.",
    likelyFix: fix,
    apply: { text: "Swap northing and easting", swap: "ne" },
  }];
}
