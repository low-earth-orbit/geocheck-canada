import { describe, expect, it } from "vitest";
import { geoidAt } from "./geoid";
import { loadTestGeoid } from "./geoid.fixture";

describe("CGG2013a grid", () => {
  const g = loadTestGeoid();

  it("covers Canada at 4′", () => {
    expect(g.step * 60).toBeCloseTo(4, 9);
    expect(g.west).toBeCloseTo(-141.98333, 4);
    expect(g.north).toBeCloseTo(83.98333, 4);
  });

  // Values read from the source grid (ca_nrc_CGG2013an83.tif) at nodes kept in the 4′ grid.
  it("matches the source at grid nodes, to the centimetre it stores", () => {
    expect(geoidAt(g, -108.65, 63.9833333333)).toBeCloseTo(-30.564, 2);
    expect(geoidAt(g, -68.65, 64.9833333333)).toBeCloseTo(-9.336, 2);
    expect(geoidAt(g, -95.3166666667, 57.3166666667)).toBeCloseTo(-42.536, 2);
  });

  // Bilinear interpolation on the full 2′ source grid, at a few cities.
  it("stays within a few centimetres of the full grid between nodes", () => {
    for (const [lon, lat, n] of [
      [-66.65, 45.96, -21.9256], [-75.7, 45.42, -32.5785], [-114.07, 51.05, -16.4618],
      [-123.12, 49.28, -18.9285], [-63.57, 44.65, -20.2758],
    ]) expect(Math.abs(geoidAt(g, lon, lat)! - n)).toBeLessThan(0.05);
  });

  it("returns nothing outside the grid", () => {
    expect(geoidAt(g, -30, 45)).toBeUndefined();
    expect(geoidAt(g, -100, 30)).toBeUndefined();
  });
});
