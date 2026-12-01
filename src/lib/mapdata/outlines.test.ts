import { describe, expect, it } from "vitest";
import type { FeatureCollection } from "geojson";
import { flatOutlines } from "./outlines";

const fc: FeatureCollection = {
  type: "FeatureCollection",
  features: [
    { type: "Feature", id: "010", properties: { name: "Antarctica" }, geometry: { type: "Polygon", coordinates: [[[0, -80], [10, -80], [0, -85], [0, -80]]] } },
    { type: "Feature", id: "242", properties: { name: "Fiji" }, geometry: { type: "Polygon", coordinates: [[[179, -16], [-179.5, -16], [-179.5, -17], [179, -17], [179, -16]]] } },
    { type: "Feature", id: "124", properties: { name: "Canada" }, geometry: { type: "Polygon", coordinates: [[[-70, 45], [-60, 45], [-60, 50], [-70, 45]]] } },
  ],
};

describe("flatOutlines", () => {
  const out = flatOutlines(fc);
  it("drops Antarctica", () => {
    expect(out.features.map((f) => f.properties?.name)).toEqual(["Fiji", "Canada"]);
  });
  it("unwraps rings that cross the antimeridian", () => {
    const ring = (out.features[0].geometry as GeoJSON.Polygon).coordinates[0];
    expect(ring.map((p) => p[0])).toEqual([179, 180.5, 180.5, 179, 179]);
  });
  it("leaves ordinary rings alone", () => {
    expect(out.features[1].geometry).toEqual(fc.features[2].geometry);
  });
});
