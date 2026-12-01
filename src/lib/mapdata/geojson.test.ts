import { describe, expect, it } from "vitest";
import { analyze, check } from "@/lib/checker/check";
import { SAMPLES } from "@/lib/checker/samples";
import type { Finding, Point } from "@/lib/checker/types";
import { boundsOf, fixCollections, pointsCollection, severityByRow, spanOf, widen } from "./geojson";

const pts: Point[] = [
  { row: 0, id: "A", lonLat: [-66.6, 45.9] },
  { row: 1, id: "B", lonLat: [66.6, 45.9] },
  { row: 2, id: "C" },
];
const findings: Finding[] = [
  { rule: "R06", severity: "warning", message: "", rows: [0, 1] },
  { rule: "R03", severity: "error", message: "", rows: [1], likelyFix: { rows: [1], lonLat: [[-66.6, 45.9]] } },
];

describe("map data", () => {
  it("keeps the worst severity per row", () => {
    const s = severityByRow(findings);
    expect(s.get(0)).toEqual({ severity: "warning", rules: ["R06"] });
    expect(s.get(1)).toEqual({ severity: "error", rules: ["R06", "R03"] });
  });
  it("skips points that cannot be plotted", () => {
    const fc = pointsCollection(pts, findings);
    expect(fc.features.map((f) => f.properties.id)).toEqual(["A", "B"]);
    expect(fc.features[1].properties.severity).toBe("error");
  });
  it("draws a ghost and a line for each likely fix", () => {
    const { ghosts, lines } = fixCollections(pts, findings);
    expect(ghosts.features).toHaveLength(1);
    expect(lines.features[0].geometry.coordinates).toEqual([[66.6, 45.9], [-66.6, 45.9]]);
  });
  it("bounds cover both where points landed and where they belong", () => {
    const b = boundsOf(pointsCollection(pts, findings), fixCollections(pts, findings).ghosts);
    expect(b).toEqual([[-66.6, 45.9], [66.6, 45.9]]);
    expect(boundsOf({ type: "FeatureCollection", features: [] })).toBeNull();
  });
  it("builds a full map for the swapped N/E sample", () => {
    const s = SAMPLES.find((x) => x.id === "penzd")!;
    const a = analyze(s.text, s.filename);
    const r = check(a);
    expect(fixCollections(r.points, r.findings).ghosts.features).toHaveLength(12);
  });
});

describe("widen", () => {
  it("grows tight bounds around their centre and leaves wide ones alone", () => {
    expect(widen([[-66.66, 45.95], [-66.64, 45.97]], 6)).toEqual([[-69.65, 44.46], [-63.65, 47.46]].map(([x, y]) => [expect.closeTo(x, 5), expect.closeTo(y, 5)]));
    expect(widen([[-100, 40], [-60, 60]], 6)).toEqual([[-100, 40], [-60, 60]]);
    expect(spanOf([[-1, 0], [1, 5]])).toBe(5);
  });
});
