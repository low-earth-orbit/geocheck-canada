import type { Feature, FeatureCollection, LineString, Point as GeoPoint } from "geojson";
import type { Finding, Point, Severity } from "@/lib/checker/types";

export type PointProps = { row: number; id: string; code: string; severity: Severity | "ok"; rules: string };
export type FixProps = { row: number; id: string; rule: string };

const RANK: Record<Severity | "ok", number> = { error: 0, warning: 1, info: 2, ok: 3 };

/** Worst severity per row, from findings that name rows. */
export function severityByRow(findings: Finding[]): Map<number, { severity: Severity; rules: string[] }> {
  const out = new Map<number, { severity: Severity; rules: string[] }>();
  for (const f of findings) {
    for (const r of f.rows ?? []) {
      const cur = out.get(r);
      if (!cur) out.set(r, { severity: f.severity, rules: [f.rule] });
      else {
        if (RANK[f.severity] < RANK[cur.severity]) cur.severity = f.severity;
        if (!cur.rules.includes(f.rule)) cur.rules.push(f.rule);
      }
    }
  }
  return out;
}

/** Plottable points, each tagged with its worst finding. */
export function pointsCollection(points: Point[], findings: Finding[]): FeatureCollection<GeoPoint, PointProps> {
  const sev = severityByRow(findings);
  return {
    type: "FeatureCollection",
    features: points.flatMap((p): Feature<GeoPoint, PointProps>[] =>
      p.lonLat
        ? [{
            type: "Feature",
            geometry: { type: "Point", coordinates: p.lonLat },
            properties: {
              row: p.row, id: p.id ?? String(p.row + 1), code: p.code ?? "",
              severity: sev.get(p.row)?.severity ?? "ok", rules: (sev.get(p.row)?.rules ?? []).join(", "),
            },
          }]
        : [],
    ),
  };
}

/** Ghost points where flagged points probably belong, and lines from where they landed. */
export function fixCollections(points: Point[], findings: Finding[]) {
  const ghosts: Feature<GeoPoint, FixProps>[] = [];
  const lines: Feature<LineString, FixProps>[] = [];
  const byRow = new Map(points.map((p) => [p.row, p]));
  for (const f of findings) {
    if (!f.likelyFix) continue;
    f.likelyFix.rows.forEach((row, i) => {
      const to = f.likelyFix!.lonLat[i];
      const p = byRow.get(row);
      const props = { row, id: p?.id ?? String(row + 1), rule: f.rule };
      if (!to.every(Number.isFinite)) return;
      ghosts.push({ type: "Feature", geometry: { type: "Point", coordinates: to }, properties: props });
      if (p?.lonLat) lines.push({ type: "Feature", geometry: { type: "LineString", coordinates: [p.lonLat, to] }, properties: props });
    });
  }
  return {
    ghosts: { type: "FeatureCollection", features: ghosts } as FeatureCollection<GeoPoint, FixProps>,
    lines: { type: "FeatureCollection", features: lines } as FeatureCollection<LineString, FixProps>,
  };
}

export type Bounds = [[number, number], [number, number]];

/** Bounding box of every plotted and ghost point, or null when nothing is plottable. */
export function boundsOf(...collections: FeatureCollection<GeoPoint>[]): Bounds | null {
  const coords = collections.flatMap((c) => c.features.map((f) => f.geometry.coordinates));
  if (!coords.length) return null;
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity]; // a loop, not Math.min(...): big files overflow the stack
  for (const [x, y] of coords) {
    w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y);
  }
  return [[w, s], [e, n]];
}

/** Grow bounds around their centre to at least `span` degrees each way, clamped to valid latitudes. */
export function widen([[w, s], [e, n]]: Bounds, span: number): Bounds {
  const cx = (w + e) / 2, cy = (s + n) / 2;
  const hx = Math.max(e - w, span) / 2, hy = Math.max(n - s, span / 2) / 2;
  return [[cx - hx, Math.max(-85, cy - hy)], [cx + hx, Math.min(85, cy + hy)]];
}

/** Largest side of the bounds in degrees. */
export const spanOf = ([[w, s], [e, n]]: Bounds) => Math.max(e - w, n - s);
