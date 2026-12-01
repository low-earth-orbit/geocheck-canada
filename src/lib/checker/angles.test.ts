import { describe, expect, it } from "vitest";
import { looksLikeDms, toAngle } from "./angles";

describe("toAngle", () => {
  it("reads decimal degrees", () => {
    expect(toAngle("45.5")).toBe(45.5);
    expect(toAngle("-66.25")).toBe(-66.25);
  });
  it("reads DMS with symbols and hemisphere letters", () => {
    expect(toAngle(`45°30'15.123"N`)).toBeCloseTo(45.50420083, 8);
    expect(toAngle(`66°39'04.5"W`)).toBeCloseTo(-66.65125, 8);
    expect(toAngle("45d30m15.1s S")).toBeCloseTo(-45.50419444, 8);
  });
  it("reads space and colon separated forms", () => {
    expect(toAngle("45 30 15.123")).toBeCloseTo(45.50420083, 8);
    expect(toAngle("N45:30:15.123")).toBeCloseTo(45.50420083, 8);
    expect(toAngle("-75 27 04.5")).toBeCloseTo(-75.45125, 8);
  });
  it("reads degrees and decimal minutes", () => {
    expect(toAngle("45°30.252'")).toBeCloseTo(45.5042, 8);
  });
  it("rejects nonsense", () => {
    expect(toAngle("45 75 00")).toBeUndefined();
    expect(toAngle("N45 30 00 S")).toBeUndefined();
    expect(toAngle("-45 30 00 S")).toBeUndefined();
    expect(toAngle("CP1")).toBeUndefined();
  });
  it("tells DMS from plain numbers", () => {
    expect(looksLikeDms("45 30 15.1")).toBe(true);
    expect(looksLikeDms(`45°30'15"`)).toBe(true);
    expect(looksLikeDms("45.5")).toBe(false);
    expect(looksLikeDms("IP")).toBe(false);
  });
});
