import { describe, expect, it } from "vitest";
import { epoch, frame, height, shape } from "./figures";
import { examples, parts } from "./labels";

describe("shape", () => {
  it("reports a sphere at zero flattening", () => {
    expect(shape(0).shown).toBe("a sphere");
  });
  it("draws the chosen multiple of the real flattening", () => {
    expect(shape(30).shown).toBe("30× real flattening");
    const s = shape(50);
    expect(s.shown).toBe("50× real flattening");
    expect(1 - s.b / s.a).toBeCloseTo(50 * 0.0033528, 10);
  });
  it("caps the exaggeration at 50×", () => {
    expect(shape(80).shown).toBe("50× real flattening");
  });
});

describe("frame", () => {
  it("shows no change at the centre of mass", () => {
    const f = frame("com", 70);
    expect(f.change).toBe("none");
    expect(f.showOrigin).toBe(false);
  });
  it("labels the NAD83 origin when offset", () => {
    const f = frame("nad", 70);
    expect(f.showOrigin).toBe(true);
    expect(f.change).toContain("exaggerated");
  });
});

describe("epoch", () => {
  it("has zero ITRF2020 − NATRF2022 difference at epoch 2020", () => {
    expect(epoch(2020).itrfMinusNatrf).toBe("0 cm");
  });
  it("matches the velocity (about 2 cm/yr) away from 2020", () => {
    expect(epoch(2030).itrfMinusNatrf).toBe("20 cm");
    expect(epoch(2026).epoch).toBe("2026.0");
  });
  it("lets plate-fixed coordinates creep a few mm a year, together", () => {
    expect(epoch(2020).natrfDrift).toBe("0.0 cm");
    expect(epoch(2030).natrfDrift).toBe("3.2 cm");
    const a = epoch(1997), b = epoch(2035);
    expect(b.nad83[0] - a.nad83[0]).toBeCloseTo(b.natrf[0] - a.natrf[0], 10);
    expect(b.nad83[1] - a.nad83[1]).toBeCloseTo(b.natrf[1] - a.natrf[1], 10);
  });
  it("anchors ITRF2020 and NATRF2022 trails at 2020.0 and NAD83(CSRS) at 2010.0", () => {
    const at2020 = epoch(2020), at2010 = epoch(2010);
    for (const y of [1997, 2035]) {
      const g = epoch(y);
      expect(g.trail).toContainEqual(at2020.itrf);
      expect(g.plateTrail).toContainEqual(at2020.natrf);
      expect(g.nad83Trail).toContainEqual(at2010.nad83);
      expect(g.trail).toContainEqual(g.itrf);
      expect(g.nad83Trail).toContainEqual(g.nad83);
    }
    expect(at2020.trail).toHaveLength(1);
    expect(at2010.nad83Trail).toHaveLength(1);
  });
  it("keeps NAD83(CSRS) and the ITRF trail inside the grid for any year", () => {
    for (const y of [1997, 2035]) {
      const g = epoch(y), inside = ([x, y]: [number, number]) => x >= g.box.x0 && x <= g.box.x1 && y >= g.box.y0 && y <= g.box.y1;
      expect(inside(g.nad83)).toBe(true);
      expect(g.trail.every(inside)).toBe(true);
    }
  });
});

describe("height", () => {
  it("satisfies H = h − N", () => {
    for (const p of [10, 35, 62, 96]) {
      const r = height(p);
      expect(r.HValue).toBeCloseTo(r.hValue - r.NValue, 10);
    }
  });
  it("has a negative geoid height on the left, so H exceeds h", () => {
    const r = height(40);
    expect(r.NValue).toBeLessThan(0);
    expect(r.HValue).toBeGreaterThan(r.hValue);
  });
  it("has a positive geoid height on the right, so H is less than h", () => {
    const r = height(96);
    expect(r.NValue).toBeGreaterThan(0);
    expect(r.HValue).toBeLessThan(r.hValue);
  });
  it("keeps the terrain clear of the top caption", () => {
    for (const [, y] of height(50).terrain) expect(y).toBeGreaterThan(30);
  });
});

describe("label examples", () => {
  it("gives every example one row per label part", () => {
    for (const e of examples) expect(e.r).toHaveLength(parts.length);
  });
});
