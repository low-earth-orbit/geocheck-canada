import { describe, expect, it } from "vitest";
import { dms, parseAngle, parseAngleRight, parseBearing, parseDeflection, parsePacked, parseQuadrant, quadrant } from "./angles";

const deg = (d: number, m = 0, s = 0) => d + m / 60 + s / 3600;
const ok = (p: ReturnType<typeof parsePacked>) => (p.ok ? p.deg : NaN);

describe("DDD.MMSS", () => {
  it("reads minutes, seconds and decimals of a second", () => {
    expect(ok(parsePacked("45.3015"))).toBeCloseTo(deg(45, 30, 15), 12);
    expect(ok(parsePacked("45.30155"))).toBeCloseTo(deg(45, 30, 15.5), 12);
    expect(ok(parsePacked("235.0002"))).toBeCloseTo(deg(235, 0, 2), 12);
    expect(ok(parsePacked("90"))).toBe(90);
  });
  it("pads like a calculator: 45.3 is 45°30′", () => {
    expect(ok(parsePacked("45.3"))).toBeCloseTo(45.5, 12);
    expect(ok(parsePacked("45.03"))).toBeCloseTo(deg(45, 3), 12);
  });
  it("rejects 60 or more minutes or seconds", () => {
    expect(parsePacked("45.6000").ok).toBe(false);
    expect(parsePacked("45.7").ok).toBe(false); // 70 minutes
    expect(parsePacked("45.0060").ok).toBe(false);
    expect(parsePacked("45.5960").ok).toBe(false);
    expect(parsePacked("45.5959").ok).toBe(true);
    const r = parsePacked("12.6512");
    expect(!r.ok && r.error).toMatch(/minutes under 60/);
  });
  it("rejects anything that isn't a plain number", () => {
    for (const t of ["", "abc", "-12.3", "12.30.15", "1234.0000"]) expect(parsePacked(t).ok).toBe(false);
  });
});

describe("other formats", () => {
  it("reads d°m′s″ in its usual spellings", () => {
    for (const t of ["45°30′15″", "45 30 15", "45°30'15\"", "45d30m15s", "45-30-15"]) expect(ok(parseAngle(t, "dms"))).toBeCloseTo(deg(45, 30, 15), 10);
  });
  it("reads decimal degrees", () => {
    expect(ok(parseAngle("45.3", "decimal"))).toBe(45.3);
    expect(parseAngle("45 30", "decimal").ok).toBe(false);
  });
  it("turns quadrant bearings into azimuths", () => {
    expect(ok(parseQuadrant("N 45 30 15 E"))).toBeCloseTo(deg(45, 30, 15), 10);
    expect(ok(parseQuadrant("N45.3015E"))).toBeCloseTo(deg(45, 30, 15), 10);
    expect(ok(parseQuadrant("S 30°00′ E"))).toBeCloseTo(150, 10);
    expect(ok(parseQuadrant("s 30 w"))).toBeCloseTo(210, 10);
    expect(ok(parseQuadrant("N 10 W"))).toBeCloseTo(350, 10);
    expect(parseQuadrant("N 95 E").ok).toBe(false);
    expect(parseQuadrant("45 E").ok).toBe(false);
  });
});

describe("directions", () => {
  it("bearings and angles right are under 360°", () => {
    expect(parseBearing("360.0000", "dddmmss").ok).toBe(false);
    expect(parseAngleRight("359.5959", "dddmmss").ok).toBe(true);
  });
  it("deflections carry their side: right positive, left negative", () => {
    expect(ok(parseDeflection("12.3015 R", "dddmmss"))).toBeCloseTo(deg(12, 30, 15), 10);
    expect(ok(parseDeflection("L 12.3015", "dddmmss"))).toBeCloseTo(-deg(12, 30, 15), 10);
    expect(ok(parseDeflection("-12.3015", "dddmmss"))).toBeCloseTo(-deg(12, 30, 15), 10);
    expect(ok(parseDeflection("12d30m15s l", "dms"))).toBeCloseTo(-deg(12, 30, 15), 10);
    expect(parseDeflection("12.3015", "dddmmss").ok).toBe(false); // which way?
    expect(parseDeflection("181 R", "dddmmss").ok).toBe(false);
  });
});

describe("echo", () => {
  it("shows d°m′s″, with tenths only when present", () => {
    expect(dms(deg(45, 30, 15))).toBe("45°30′15″");
    expect(dms(deg(45, 30, 15.5))).toBe("45°30′15.5″");
    expect(dms(deg(0, 0, 59.99), 1)).toBe("0°01′00.0″");
    expect(dms(-deg(12, 5))).toBe("−12°05′00″");
  });
  it("shows quadrant bearings", () => {
    expect(quadrant(150)).toBe("S 30°00′00″ E");
    expect(quadrant(350)).toBe("N 10°00′00″ W");
  });
  it("45.3 is echoed differently by format, which is why the echo is there", () => {
    expect(dms(ok(parseAngle("45.3", "dddmmss")))).toBe("45°30′00″");
    expect(dms(ok(parseAngle("45.3", "decimal")))).toBe("45°18′00″");
  });
});
