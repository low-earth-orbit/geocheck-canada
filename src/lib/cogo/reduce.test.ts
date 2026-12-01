// Fixtures: scripts/cogo-fixtures.py, computed with PROJ 9.8 and GeographicLib (C) through pyproj,
// an implementation independent of the proj4js and geographiclib-geodesic code the page uses.
import { describe, expect, it } from "vitest";
import { getCrs } from "@/lib/geo/crs";
import fx from "./fixtures.json";
import { arcToChord, arcToChordGeneral, elevationFactorAz, family, inverseLine, lineScale, pointAt, radiusInAzimuth, solveLeg, type EN } from "./reduce";

const lines = fx.lines.map((l) => ({ ...l, crs: getCrs(l.crs)!, a: [l.p1.e, l.p1.n] as EN, b: [l.p2.e, l.p2.n] as EN }));
const mm = (p: EN, q: EN) => Math.hypot(p[0] - q[0], p[1] - q[1]) * 1000;

describe("fixtures (PROJ and GeographicLib)", () => {
  it("cover every projection family, both sides of a central meridian, and short and long lines", () => {
    expect(new Set(lines.map((l) => family(l.crs)))).toEqual(new Set(["tm", "lcc", "sterea"]));
    expect(lines.some((l) => l.p1.gamma < 0) && lines.some((l) => l.p1.gamma > 0)).toBe(true);
    expect(lines.some((l) => l.grid < 1000) && lines.some((l) => l.grid > 9000)).toBe(true);
    expect(lines.length).toBeGreaterThanOrEqual(8);
  });

  for (const l of lines) {
    describe(l.name, () => {
      it("point scale factor and convergence", () => {
        const p = pointAt(l.crs, l.a);
        expect(p.k).toBeCloseTo(l.p1.k, 8);
        expect(p.convergence).toBeCloseTo(l.p1.gamma, 6);
      });
      it("arc-to-chord correction t − T within 0.01″", () => {
        expect(Math.abs(arcToChord(l.crs, l.a, l.b).sec - l.tMinusTsec)).toBeLessThan(0.01);
        expect(Math.abs(arcToChordGeneral(l.crs, l.a, l.b) - l.tMinusTsec)).toBeLessThan(0.01);
      });
      it("line scale factor within 0.01 ppm", () => {
        expect(Math.abs(lineScale(l.crs, l.a, l.b).k - l.lineScale)).toBeLessThan(1e-8);
      });
      it("inverse: ellipsoidal distance and azimuth", () => {
        const r = inverseLine(l.crs, { en: l.a }, { en: l.b });
        expect(r.grid).toBeCloseTo(l.grid, 4);
        expect(r.bearing).toBeCloseTo(l.bearing, 7);
        expect(r.red!.ellipsoidal).toBeCloseTo(l.ellipsoidal, 4);
        expect(r.red!.az).toBeCloseTo(l.azimuth, 7);
        expect(r.red!.check.ok).toBe(true);
      });
      it("forward on the ellipsoid lands on the fixture point, and the textbook chain agrees", () => {
        const r = solveLeg(l.crs, { en: l.a }, { kind: "geodetic", az: l.azimuth }, { kind: "ellipsoidal", d: l.ellipsoidal });
        expect(mm(r.en, l.b)).toBeLessThan(0.1);
        expect(r.red!.check.mm).toBeLessThan(r.red!.check.limitMm);
      });
    });
  }
});

describe("properties", () => {
  const utm = lines[0];

  it("convergence changes sign across the central meridian", () => {
    expect(Math.sign(pointAt(lines[0].crs, lines[0].a).convergence)).toBe(-1);
    expect(Math.sign(pointAt(lines[1].crs, lines[1].a).convergence)).toBe(1);
  });

  it("inverse then forward returns the point (ground distance with a true azimuth, and with a grid bearing)", () => {
    for (const l of lines) {
      const a = { en: l.a, h: 250 }, b = { en: l.b, h: 410 };
      const inv = inverseLine(l.crs, a, b);
      const g = inv.red!.ground!.distance;
      const viaAz = solveLeg(l.crs, a, { kind: "geodetic", az: inv.red!.az }, { kind: "ground", d: g }, b.h);
      const viaGrid = solveLeg(l.crs, a, { kind: "grid", t: inv.bearing }, { kind: "ground", d: g }, b.h);
      expect(mm(viaAz.en, l.b)).toBeLessThan(0.1);
      expect(mm(viaGrid.en, l.b)).toBeLessThan(0.1);
    }
  });

  it("ground → grid → ground returns the distance", () => {
    for (const l of lines) {
      const r = solveLeg(l.crs, { en: l.a, h: 120 }, { kind: "geodetic", az: 37 }, { kind: "ground", d: 4321.987 }, 180);
      const back = inverseLine(l.crs, { en: l.a, h: 120 }, { en: r.en, h: 180 });
      expect(back.red!.ground!.distance).toBeCloseTo(4321.987, 4);
      // and the grid distance, used as grid, lands in the same place
      const g = solveLeg(l.crs, { en: l.a }, { kind: "grid", t: back.bearing }, { kind: "grid", d: back.grid });
      expect(mm(g.en, r.en)).toBeLessThan(0.01);
    }
  });

  it("iteration converges in 2 passes, even 10 km from the start 2.9° off a UTM central meridian", () => {
    for (const l of lines) {
      const r = solveLeg(l.crs, { en: l.a, h: 300 }, { kind: "geodetic", az: l.azimuth }, { kind: "ground", d: l.ellipsoidal * 1.0001 }, 900);
      expect(r.passes).toBeLessThanOrEqual(2);
    }
  });

  it("elevation factor uses the radius in the line's direction", () => {
    const lat = 50;
    expect(radiusInAzimuth(lat, 0)).toBeLessThan(radiusInAzimuth(lat, 90)); // M < N
    expect(radiusInAzimuth(lat, 90)).toBeCloseTo(radiusInAzimuth(lat, 270), 6);
    // about 0.4 ppm between north-south and east-west lines at 1000 m, 1 ppm at 2500 m
    const diff = (h: number) => (elevationFactorAz(lat, 90, h) - elevationFactorAz(lat, 0, h)) * 1e6;
    expect(diff(1000)).toBeGreaterThan(0.4);
    expect(diff(2500)).toBeGreaterThan(1);
    expect(diff(2500)).toBeLessThan(1.2);
  });

  it("under 1 km the line scale factor is the midpoint k, over 1 km Simpson's rule", () => {
    expect(lineScale(lines[3].crs, lines[3].a, lines[3].b).rule).toBe("midpoint");
    expect(lineScale(utm.crs, utm.a, utm.b).rule).toBe("simpson");
  });

  it("t − T is about 7″ for a 10 km north–south line 300 km off a UTM central meridian", () => {
    const crs = getCrs("utm19n")!;
    const a: EN = [800000, 5100000], b: EN = [800000, 5110000];
    expect(Math.abs(arcToChord(crs, a, b).sec)).toBeGreaterThan(6.5);
    expect(Math.abs(arcToChord(crs, a, b).sec)).toBeLessThan(8);
  });

  it("without a projection only the plane is possible", () => {
    const r = solveLeg(undefined, { en: [0, 0] }, { kind: "grid", t: 90 }, { kind: "grid", d: 10 });
    expect(r.en[0]).toBeCloseTo(10, 12);
    expect(() => solveLeg(undefined, { en: [0, 0] }, { kind: "geodetic", az: 90 }, { kind: "grid", d: 10 })).toThrow();
  });
});
