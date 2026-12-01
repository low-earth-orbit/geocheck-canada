import { describe, expect, it } from "vitest";
import { forward, getCrs, inverse } from "./crs";
import { dmsAngle, ellipsoidalArea, geodesic, gridArea, gridSegment, segments } from "./measure";
import { elevationFactor, pointFactors } from "./scale";

// Meridian arc from the equator to 45° on GRS80 (same reference as crs.test.ts).
const ARC_45 = 4984944.378;
const z19 = getCrs("utm19n")!;

describe("geodesic", () => {
  it("matches the meridian arc from the equator to 45°", () => {
    const g = geodesic([0, 0], [0, 45]);
    expect(g.distance).toBeCloseTo(ARC_45, 2);
    expect(g.azimuth).toBeCloseTo(0, 9);
  });

  it("gives a quarter of the equator along it", () => {
    expect(geodesic([0, 0], [90, 0]).distance).toBeCloseTo((Math.PI * 6378137) / 2, 3);
    expect(geodesic([0, 0], [90, 0]).azimuth).toBeCloseTo(90, 9);
  });
});

describe("grid and ground", () => {
  it("grid distance is the scale factor times the ellipsoidal distance over a short line", () => {
    const [e, n] = forward(z19, -66.64, 45.96);
    const a = inverse(z19, e, n), b = inverse(z19, e + 700, n + 700);
    const k = pointFactors(z19.proj!, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2).k;
    const grid = gridSegment(z19, a, b).distance, ell = geodesic(a, b).distance;
    expect(grid).toBeCloseTo(Math.hypot(700, 700), 6);
    expect(Math.abs(grid / ell - k)).toBeLessThan(1e-7);
    expect(gridSegment(z19, a, b).bearing).toBeCloseTo(45, 9);
  });

  it("ground distance is the ellipsoidal distance raised to the mean height", () => {
    const s = segments([[-66.64, 45.96], [-66.63, 45.96], [-66.62, 45.97]], z19, [100, 300, undefined]);
    expect(s).toHaveLength(2);
    expect(s[0].ground! / s[0].ellipsoidal).toBeCloseTo(1 / elevationFactor(45.96, 200), 12);
    expect(s[0].ground! - s[0].ellipsoidal).toBeCloseTo(s[0].ellipsoidal * 200 / 6378000, 2);
    expect(s[1].ground).toBeUndefined();
    expect(s[1].grid).toBeGreaterThan(0);
  });
});

describe("areas", () => {
  it("a 100 m grid square has a grid area of 1 ha and an ellipsoidal area of 1 ha / k²", () => {
    const [e, n] = forward(z19, -66.64, 45.96);
    const ring = [[e, n], [e + 100, n], [e + 100, n + 100], [e, n + 100], [e, n]].map(([x, y]) => inverse(z19, x, y));
    expect(gridArea(z19, ring)).toBeCloseTo(10000, 6);
    const k = pointFactors(z19.proj!, ...inverse(z19, e + 50, n + 50)).k;
    const { area, perimeter } = ellipsoidalArea(ring);
    expect(Math.abs(area - 10000 / k ** 2)).toBeLessThan(0.01);
    expect(Math.abs(perimeter - 400 / k)).toBeLessThan(0.001);
  });

  it("doesn't care about ring direction", () => {
    const ring: [number, number][] = [[-66.64, 45.96], [-66.63, 45.96], [-66.63, 45.97]];
    expect(ellipsoidalArea(ring).area).toBeCloseTo(ellipsoidalArea([...ring].reverse()).area, 6);
    expect(gridArea(z19, ring)).toBeCloseTo(gridArea(z19, [...ring].reverse()), 6);
  });
});

describe("dmsAngle", () => {
  it("rounds a bearing just short of north to 0°, not 360°", () => {
    expect(dmsAngle(359.999999, 0)).toBe("0°00′00″");
    expect(dmsAngle(359.999999, 1)).toBe("0°00′00.0″");
  });

  it("pads whole seconds to two digits", () => {
    expect(dmsAngle(45 + 30 / 60 + 6 / 3600, 0)).toBe("45°30′06″");
  });

  it("formats and carries rounding", () => {
    expect(dmsAngle(45.5)).toBe("45°30′00.0″");
    expect(dmsAngle(10.999999)).toBe("11°00′00.0″");
  });
});
