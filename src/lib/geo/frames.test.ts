import { describe, expect, it } from "vitest";
import { csrsToItrf, fromEcef, itrfOffset, itrfToCsrs, toEcef } from "./frames";

describe("frame offset (illustration)", () => {
  it("round-trips geodetic and ECEF coordinates", () => {
    const [lon, lat, h] = fromEcef(toEcef(-66.65, 45.96, 30));
    expect(lon).toBeCloseTo(-66.65, 9);
    expect(lat).toBeCloseTo(45.96, 9);
    expect(h).toBeCloseTo(30, 4);
  });

  it("inverts the Helmert transformation to well under a millimetre", () => {
    const x = toEcef(-114, 51, 1000);
    const back = itrfToCsrs(csrsToItrf(x, 2026), 2026);
    back.forEach((v, i) => expect(Math.abs(v - x[i])).toBeLessThan(1e-4));
  });

  // Not checked against NRCan's TRX tool (not reachable from here); these bounds only catch gross errors
  // such as a sign or unit mistake, which would give tens of metres or millimetres.
  it("gives a 1 to 2.5 m offset across Canada that grows by 1 to 3 cm a year", () => {
    for (const [lon, lat] of [[-123.1, 49.3], [-114, 51], [-75.7, 45.4], [-66.65, 45.96], [-52.7, 47.6], [-94, 74]]) {
      const a = itrfOffset(lon, lat, 0, 2010);
      const now = itrfOffset(lon, lat, 0, 2020);
      expect(a.horizontal).toBeGreaterThan(0.8);
      expect(a.horizontal).toBeLessThan(2.5);
      const rate = Math.hypot(now.east - a.east, now.north - a.north) / 10;
      expect(rate).toBeGreaterThan(0.01);
      expect(rate).toBeLessThan(0.03);
    }
  });
});
