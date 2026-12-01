import { describe, expect, it } from "vitest";
import { loadTestGeoid } from "@/lib/geo/geoid.fixture";
import { getCrs } from "@/lib/geo/crs";
import { completeHeights, currentEpoch, dms, mtmHere, pointInfo, resolveProjection, utmHere } from "./point";

const geoid = loadTestGeoid();

describe("zones here", () => {
  it("finds the UTM and MTM zones under a point", () => {
    expect(utmHere(-66.64).id).toBe("utm19n");
    expect(utmHere(-150).id).toBe("utm7n");
    expect(mtmHere(-63.57, 44.65)!.id).toBe("mtm5");
    expect(mtmHere(-120, 50)).toBeUndefined();
    expect(resolveProjection("auto-mtm", -120, 50).id).toBe("utm11n");
    expect(resolveProjection("nb-stereo", -66, 46).id).toBe("nb-stereo");
  });
});

describe("pointInfo", () => {
  it("gives grid coordinates, factors, geoid and frame offset", () => {
    const p = pointInfo(-66.6431, 45.9636, getCrs("utm19n")!, geoid, -3.5, 2026);
    expect(p.inZone).toBe(true);
    expect(p.easting).toBeGreaterThan(681000);
    expect(p.N).toBeCloseTo(-21.93, 1);
    expect(p.factors!.k).toBeGreaterThan(0.9996);
    expect(p.frame.horizontal).toBeGreaterThan(1);
    expect(p.frame.horizontal).toBeLessThan(2.5);
  });

  it("has no grid values for geographic", () => {
    const p = pointInfo(-66.6431, 45.9636, getCrs("geographic")!);
    expect(p.easting).toBeUndefined();
    expect(p.N).toBeUndefined();
  });
});

describe("heights", () => {
  it("fills H or h from the other and N", () => {
    expect(completeHeights(-21.93, { H: 18.43 })).toEqual({ H: 18.43, h: 18.43 - 21.93 });
    expect(completeHeights(-21.93, { h: -3.5 }).H).toBeCloseTo(18.43, 9);
    expect(completeHeights(undefined, { H: 5 })).toEqual({ H: 5, h: undefined });
  });
});

describe("formatting", () => {
  it("writes DMS with hemisphere", () => {
    expect(dms(-66.5, "E", "W")).toBe("66°30′00.0″ W");
    expect(dms(45.9999999, "N", "S")).toBe("46°00′00.0″ N");
  });

  it("gives the epoch as a decimal year", () => {
    expect(currentEpoch(new Date(Date.UTC(2026, 6, 2)))).toBe(2026.5);
  });
});
