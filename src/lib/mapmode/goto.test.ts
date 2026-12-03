import { describe, expect, it } from "vitest";
import { forward, getCrs } from "@/lib/geo/crs";
import { gotoCandidates, pairs } from "./goto";

const FRED: [number, number] = [-66.6431, 45.9636];
const [E, N] = forward(getCrs("utm19n")!, ...FRED);
const near = (c: { lonLat: [number, number] }) => Math.abs(c.lonLat[0] - FRED[0]) < 1e-7 && Math.abs(c.lonLat[1] - FRED[1]) < 1e-7;

describe("pairs", () => {
  it("splits on separators or between words", () => {
    expect(pairs("45.96, -66.64")).toEqual([[45.96, -66.64]]);
    expect(pairs(`45°57'49.0"N 66°38'35.2"W`)[0][1]).toBeCloseTo(-66.64311, 4);
    expect(pairs("45 57 49.0 N 66 38 35.2 W").some(([a, b]) => Math.abs(a - 45.9636) < 1e-3 && Math.abs(b + 66.6431) < 1e-3)).toBe(true);
  });
});

describe("gotoCandidates", () => {
  it("reads latitude and longitude", () => {
    const c = gotoCandidates("45.9636, -66.6431");
    expect(c[0].crs.id).toBe("geographic");
    expect(near(c[0])).toBe(true);
  });

  it("reads decimal commas in geographic pairs and projected coordinate rows", () => {
    expect(near(gotoCandidates("45,9636; -66,6431")[0])).toBe(true);
    const e = E.toFixed(3).replace(".", ","), n = N.toFixed(3).replace(".", ",");
    for (const text of [`101;${n};${e};12,3;IP`, `E ${e} N ${n}`]) {
      expect(near(gotoCandidates(text, FRED)[0])).toBe(true);
    }
  });

  it("adds the minus sign to a west longitude, but ranks it after exact readings", () => {
    const c = gotoCandidates("45.9636 66.6431");
    expect(c[0].westAssumed).toBe(true);
    expect(near(c[0])).toBe(true);
  });

  it("reads projected E, N in either order, nearest the map centre first", () => {
    for (const text of [`${E.toFixed(3)} ${N.toFixed(3)}`, `${N.toFixed(3)}, ${E.toFixed(3)}`]) {
      const c = gotoCandidates(text, [-66, 46]);
      expect(c[0].crs.id).toBe("utm19n");
      expect(near(c[0])).toBe(true);
    }
  });

  it("puts a projection named in the text first, wherever the map is", () => {
    const c = gotoCandidates(`UTM 19 ${E.toFixed(2)} ${N.toFixed(2)}`, [-114, 53]);
    expect(c[0].crs.id).toBe("utm19n");
  });

  it("reads a line from a coordinate file", () => {
    const c = gotoCandidates(`101,${N.toFixed(3)},${E.toFixed(3)},12.300,IP`, [-66.5, 46]);
    expect(c[0].crs.id).toBe("utm19n");
    expect(c[0].reading).toBe("N, E");
  });

  it("reads labelled values", () => {
    const c = gotoCandidates(`N ${N.toFixed(1)} E ${E.toFixed(1)}`, [-66, 46]);
    expect(c[0].crs.id).toBe("utm19n");
  });

  it("finds MTM and provincial readings", () => {
    const [e5, n5] = forward(getCrs("mtm5")!, -63.5752, 44.6488);
    expect(gotoCandidates(`${e5} ${n5}`, [-63.5, 44.6])[0].crs.id).toBe("mtm5");
    const [es, ns] = forward(getCrs("nb-stereo")!, -64.7782, 46.0878);
    expect(gotoCandidates(`${es} ${ns}`, [-64.8, 46.1])[0].crs.id).toBe("nb-stereo");
  });

  it("returns nothing for text that isn't a coordinate", () => {
    expect(gotoCandidates("hello")).toEqual([]);
  });
});
