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
  it("keeps NAD83(CSRS) and the whole ITRF trail inside the grid", () => {
    const g = epoch(2035), inside = ([x, y]: [number, number]) => x >= g.box.x0 && x <= g.box.x1 && y >= g.box.y0 && y <= g.box.y1;
    expect(inside(g.nad83)).toBe(true);
    expect(g.trail.every(inside)).toBe(true);
  });
});

describe("height", () => {
  it("satisfies H = h − N", () => {
    for (const p of [10, 35, 62, 96]) {
      const r = height(p);
      expect(r.HValue).toBeCloseTo(r.hValue - r.NValue, 10);
    }
  });
  it("has a negative geoid height, so H exceeds h", () => {
    const r = height(62);
    expect(r.NValue).toBeLessThan(0);
    expect(r.HValue).toBeGreaterThan(r.hValue);
  });
});

describe("label examples", () => {
  it("gives every example one row per label part", () => {
    for (const e of examples) expect(e.r).toHaveLength(parts.length);
  });
});
