import { describe, expect, it } from "vitest";
import { footMismatch, parseCoord, parseLength, showLength } from "./units";

const m = (t: string, u: Parameters<typeof parseLength>[1]) => {
  const r = parseLength(t, u);
  return r.ok ? r.m : NaN;
};

describe("lengths", () => {
  it("names the foot", () => {
    expect(m("100", "ft")).toBeCloseTo(30.48, 12);
    expect(m("100", "usft")).toBeCloseTo(30.4800609601, 9);
  });
  it("reads chains and links (1 ch = 66 ft = 100 lk)", () => {
    expect(m("1", "ch")).toBeCloseTo(20.1168, 12);
    expect(m("20.50", "ch")).toBeCloseTo(20.5 * 20.1168, 9);
    expect(m("20 ch 50 lk", "ch")).toBeCloseTo(20.5 * 20.1168, 9);
    expect(m("20ch50lk", "ch")).toBeCloseTo(20.5 * 20.1168, 9);
    expect(m("20 ch 50", "ch")).toBeCloseTo(20.5 * 20.1168, 9);
    expect(m("50 lk", "ch")).toBeCloseTo(0.5 * 20.1168, 9);
    expect(parseLength("20 ch 100 lk", "ch").ok).toBe(false);
    expect(parseLength("20 50", "ch").ok).toBe(false);
  });
  it("rejects negative or empty distances", () => {
    expect(parseLength("", "m").ok).toBe(false);
    expect(parseLength("-5", "m").ok).toBe(false);
  });
  it("rejects numeric overflow in coordinates and converted lengths", () => {
    expect(parseCoord("9".repeat(310))).toBeUndefined();
    expect(parseLength("9".repeat(310), "m").ok).toBe(false);
    expect(parseLength("9".repeat(308), "ch").ok).toBe(false);
  });
  it("carries rounded links into the next chain", () => {
    const formatted = showLength(1.99999 * 20.1168, "ch");
    expect(formatted).toBe("2 ch 0.0 lk");
    expect(m(formatted, "ch")).toBeCloseTo(2 * 20.1168, 9);
  });
  it("shows chains as ch and lk", () => {
    expect(showLength(20.5 * 20.1168, "ch")).toBe("20 ch 50.0 lk");
    expect(showLength(30.48, "ft")).toBe("100.000 ft");
  });
});

describe("foot mismatch", () => {
  it("warns only when two different feet meet", () => {
    expect(footMismatch("ft", "usft")).toMatch(/2 parts per million/);
    expect(footMismatch("usft", "ch")).toMatch(/chains/);
    expect(footMismatch("m", "ft")).toBeUndefined();
    expect(footMismatch("ft", "ft")).toBeUndefined();
    expect(footMismatch("ft", "ch")).toBeUndefined();
  });
});
