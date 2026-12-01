import { describe, expect, it } from "vitest";
import { CRS_LIST, forward, fromEpsg, getCrs, inArea, inCanadaBox, inverse, utmZoneFor } from "./crs";

// Meridian arc from the equator to 45° on GRS80, in metres. On a transverse Mercator
// central meridian, northing = scale factor × this arc.
const ARC_45 = 4984944.378;

describe("UTM", () => {
  const z19 = getCrs("utm19n")!;
  it("puts the central meridian at easting 500 000 m", () => {
    expect(forward(z19, -69, 45)[0]).toBeCloseTo(500000, 3);
  });
  it("matches the GRS80 meridian arc at 45° N (× 0.9996)", () => {
    expect(forward(z19, -69, 45)[1]).toBeCloseTo(ARC_45 * 0.9996, 0);
  });
  it("picks the zone from longitude", () => {
    expect(utmZoneFor(-66.6)).toBe(19);
    expect(utmZoneFor(-114.07)).toBe(11);
  });
});

describe("MTM", () => {
  it("uses the EPSG central meridians, including zone 12 east of zone 11", () => {
    const cm = (id: string) => getCrs(id)!.proj!.match(/lon_0=(-?[\d.]+)/)![1];
    expect([1, 4, 5, 10, 11, 12, 17].map((z) => cm(`mtm${z}`))).toEqual(["-53", "-61.5", "-64.5", "-79.5", "-82.5", "-81", "-96"]);
  });
  it("puts the central meridian at easting 304 800 m with scale 0.9999", () => {
    const [e, n] = forward(getCrs("mtm5")!, -64.5, 45);
    expect(e).toBeCloseTo(304800, 3);
    expect(n).toBeCloseTo(ARC_45 * 0.9999, 0);
  });
  it("maps EPSG codes for both NAD83 and NAD83(CSRS)", () => {
    expect(fromEpsg(32185)).toMatchObject({ crs: { id: "mtm5" }, frame: "NAD83 (unspecified)" });
    expect(fromEpsg(2947)).toMatchObject({ crs: { id: "mtm5" }, frame: "NAD83(CSRS)" });
  });
});

describe("provincial projections", () => {
  it("puts each origin at its false easting and northing", () => {
    const cases: [string, number, number, number, number][] = [
      ["nb-stereo", -66.5, 46.5, 2500000, 7500000],
      ["pei-stereo", -63, 47.25, 400000, 800000],
      ["qc-lambert", -68.5, 44, 0, 0],
      ["ab-10tm-forest", -115, 0, 500000, 0],
      ["ab-10tm-resource", -115, 0, 0, 0],
    ];
    for (const [id, lon, lat, e, n] of cases) {
      const [x, y] = forward(getCrs(id)!, lon, lat);
      expect(x, id).toBeCloseTo(e, 3);
      expect(y, id).toBeCloseTo(n, 3);
    }
  });
  it("applies the 10-TM scale factor 0.9992 on the central meridian", () => {
    expect(forward(getCrs("ab-10tm-forest")!, -115, 45)[1]).toBeCloseTo(ARC_45 * 0.9992, 0);
  });
  it("maps verified EPSG codes", () => {
    expect(fromEpsg(2953)).toMatchObject({ crs: { id: "nb-stereo" }, frame: "NAD83(CSRS)" });
    expect(fromEpsg(6622)).toMatchObject({ crs: { id: "qc-lambert" }, frame: "NAD83(CSRS)", version: "v2" });
    expect(fromEpsg(3401)).toMatchObject({ crs: { id: "ab-10tm-resource" } });
    expect(fromEpsg(4326)).toBeUndefined();
  });
});

describe("every projected CRS", () => {
  it("round-trips a point in the middle of its area and finds it in area", () => {
    for (const crs of CRS_LIST.filter((c) => c.kind === "projected")) {
      const [w, s, e, n] = crs.area;
      const lon = (w + e) / 2, lat = Math.min((s + n) / 2, 60);
      const [x, y] = forward(crs, lon, lat);
      const back = inverse(crs, x, y);
      expect(back[0], crs.id).toBeCloseTo(lon, 7);
      expect(back[1], crs.id).toBeCloseTo(lat, 7);
      expect(inArea(crs, back), crs.id).toBe(true);
    }
  });
});

describe("conversion round trips", () => {
  it("projected to geographic and back stays within 1 mm for every entry", () => {
    for (const crs of CRS_LIST.filter((c) => c.kind === "projected")) {
      const [w, s, e, n] = crs.area;
      const [x, y] = forward(crs, (w + e) / 2 + 0.7, Math.min((s + n) / 2, 60));
      const [x2, y2] = forward(crs, ...inverse(crs, x, y));
      expect(Math.hypot(x2 - x, y2 - y), crs.id).toBeLessThan(0.001);
    }
  });
});

describe("Canada box", () => {
  it("contains Fredericton and excludes Beijing", () => {
    expect(inCanadaBox(-66.64, 45.96)).toBe(true);
    expect(inCanadaBox(116.4, 39.9)).toBe(false);
  });
});
