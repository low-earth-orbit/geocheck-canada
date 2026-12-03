import { toAngle } from "./angles";
import { toNumber } from "./parse";
import type { ColumnGuess, ColumnKind, Dataset } from "./types";

// Header names, English and French. Order matters: first match wins.
const NAMES: [RegExp, ColumnKind, string][] = [
  [/^(pt|pnt|point|pt ?#|pt ?no|point ?(id|no|number)|id|name|station|stn|no|num|number|nom|num[ée]ro|point ?nom)$/i, "id", "header names a point id"],
  [/^(code|desc|description|feature|remarks?|notes?|type|attribute|attribut)$/i, "code", "header names a description"],
  [/^(lat|latitude|phi)\b/i, "lat", "header names latitude"],
  [/^(lon|long|longitude|lng|lambda)\b/i, "lon", "header names longitude"],
  [/^(n|north|northing|nord|y)$/i, "northing", "header names northing"],
  [/^(e|east|easting|est|x)$/i, "easting", "header names easting"],
  [/(ell|ellips|^hae$|haut\.? ?ell)/i, "height-ellipsoidal", "header names ellipsoidal height"],
  [/(orth|cgvd|geoid)/i, "height-orthometric", "header names orthometric height"],
  [/^(elev|elevation|[ée]l[ée]vation|z|alt|altitude|height|ht|hgt|hauteur|h)$/i, "height-unknown", "header gives a height without saying which kind"],
];

type Stats = { numeric: number; min: number; max: number; integers: boolean };

function stats(rows: string[][], i: number): Stats {
  const vals = rows.map((r) => toAngle(r[i])).filter((v): v is number => v !== undefined);
  return {
    numeric: rows.length ? vals.length / rows.length : 0,
    min: vals.reduce((a, b) => Math.min(a, b), Infinity), // no spread: large files overflow the stack
    max: vals.reduce((a, b) => Math.max(a, b), -Infinity),
    integers: vals.length > 0 && vals.every((v) => Number.isInteger(v)),
  };
}

const inRange = (s: Stats, lo: number, hi: number) => s.min >= lo && s.max <= hi;

export function guessColumns(d: Dataset): ColumnGuess[] {
  const width = d.rows.reduce((max, row) => Math.max(max, row.length), d.headers?.length ?? 0);
  const all = Array.from({ length: width }, (_, i) => i);
  if (d.headers) return fromHeaders(d, all);
  return fromValues(d, all);
}

function fromHeaders(d: Dataset, all: number[]): ColumnGuess[] {
  return all.map((i) => {
    const name = (d.headers![i] ?? "").trim();
    for (const [re, kind, evidence] of NAMES) {
      if (re.test(name)) return { index: i, kind, confidence: 0.9, evidence: `${evidence} ("${name}")` };
    }
    return { index: i, kind: "unknown", confidence: 0.3, evidence: `header "${name}" not recognized` };
  });
}

/** Headerless: assume survey export order (point, northing, easting, height, description),
 *  except geographic coordinates, which are assigned from their values. */
function fromValues(d: Dataset, all: number[]): ColumnGuess[] {
  const s = all.map((i) => stats(d.rows, i));
  const numeric = all.filter((i) => s[i].numeric >= 0.8);
  const out: ColumnGuess[] = all.map((i) => ({ index: i, kind: "unknown", confidence: 0.3, evidence: "no pattern found" }));

  let start = 0;
  if (s[0] && (s[0].numeric < 0.8 || (s[0].integers && numeric.length >= 3))) {
    out[0] = { index: 0, kind: "id", confidence: 0.7, evidence: "first column, whole numbers or names" };
    start = 1;
  }
  const coords = numeric.filter((i) => i >= start).slice(0, 2);
  const rest = numeric.filter((i) => i >= start && !coords.includes(i));

  if (coords.length === 2) {
    const [a, b] = coords;
    if (inRange(s[a], -180, 180) && inRange(s[b], -180, 180)) {
      // Geographic: latitude is the one that fits ±90 and looks Canadian.
      const latLike = (x: Stats) => inRange(x, -90, 90) && x.min > 0;
      const aLat = latLike(s[a]) && !(latLike(s[b]) && Math.abs(s[b].min) < Math.abs(s[a].min));
      const [lat, lon] = aLat ? [a, b] : [b, a];
      out[lat] = { index: lat, kind: "lat", confidence: 0.7, evidence: "values fit latitude" };
      out[lon] = { index: lon, kind: "lon", confidence: 0.7, evidence: "values fit longitude" };
    } else {
      out[a] = { index: a, kind: "northing", confidence: 0.6, evidence: "headerless survey order (P, N, E, Z, D)" };
      out[b] = { index: b, kind: "easting", confidence: 0.6, evidence: "headerless survey order (P, N, E, Z, D)" };
    }
  }
  if (rest[0] !== undefined) {
    out[rest[0]] = { index: rest[0], kind: "height-unknown", confidence: 0.5, evidence: "third number after the coordinates" };
  }
  for (const i of all) {
    if (out[i].kind === "unknown" && s[i].numeric < 0.8 && i >= start) {
      out[i] = { index: i, kind: "code", confidence: 0.6, evidence: "text column" };
      break;
    }
  }
  return out;
}

export const findColumn = (cols: ColumnGuess[], kind: ColumnKind) => cols.find((c) => c.kind === kind)?.index;
export const heightColumn = (cols: ColumnGuess[]) =>
  cols.find((c) => c.kind.startsWith("height-"))?.index;
/** Read a cell as a number, accepting DMS in latitude and longitude columns. */
export function readCell(cols: ColumnGuess[], col: number | undefined, row: string[]): number | undefined {
  if (col === undefined) return undefined;
  const kind = cols.find((c) => c.index === col)?.kind;
  return kind === "lat" || kind === "lon" ? toAngle(row[col]) : toNumber(row[col]);
}

export const isGeographic = (cols: ColumnGuess[]) =>
  findColumn(cols, "lat") !== undefined && findColumn(cols, "lon") !== undefined;
