import { describe, expect, it } from "vitest";
import { loadTestGeoid } from "@/lib/geo/geoid.fixture";
import { analyze, check, type Analysis } from "./check";
import { conversionBlocked, csvCell, exportName, heightsBlocked, toCsv, type ExportOptions } from "./export";
import { applyFix } from "./fix";
import { setField } from "./label";
import { SAMPLES } from "./samples";

const geoid = loadTestGeoid();
const sample = (id: string) => SAMPLES.find((s) => s.id === id)!;
const input = (a: Analysis) => ({ ...a, result: check(a, { geoid }), geoid });
const rules = (a: Analysis) => [...new Set(check(a, { geoid }).findings.map((f) => f.rule))].sort();

/** Apply one-click fixes until none are left (at most a few rounds). */
function fixAll(a: Analysis): Analysis {
  for (let i = 0; i < 5; i++) {
    const f = check(a, { geoid }).findings.find((x) => x.apply);
    if (!f) break;
    a = applyFix(a, f);
  }
  return a;
}

const roundTrip = (a: Analysis, opts: ExportOptions = {}, name = "x.csv") => {
  const text = toCsv(input(a), opts);
  return { text, back: analyze(text, exportName(name)) };
};

describe("csvCell", () => {
  it("quotes only when needed and doubles quotes", () => {
    expect(csvCell("12.5")).toBe("12.5");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell(`45°57'12.3"N`)).toBe(`"45°57'12.3""N"`);
    expect(csvCell(" x")).toBe('" x"');
  });
});

describe("exportName", () => {
  it("adds -checked and a .csv extension", () => {
    expect(exportName("job-2041.txt")).toBe("job-2041-checked.csv");
    expect(exportName("")).toBe("coordinates-checked.csv");
  });
});

describe("toCsv", () => {
  it("writes the corrected column order with the original text", () => {
    const s = sample("penzd");
    const a = fixAll(analyze(s.text, s.filename));
    const text = toCsv(input(a), { date: "2026-12-01" });
    const lines = text.trim().split("\n");
    expect(lines[0]).toBe("# Coordinate file checked with geo.leohong.dev on 2026-12-01");
    expect(lines).toContain("# Frame: NAD83 (unspecified)");
    expect(lines).toContain("# Projection: UTM zone 19N");
    expect(lines).toContain("Point,Northing,Easting,Height,Code");
    const src = s.text.split("\n")[0].split(",");
    expect(lines.find((l) => l.startsWith("101,"))).toBe([src[0], src[2], src[1], src[3], src[4]].join(","));
  });

  it("writes unknown label parts as unknown, never a guess", () => {
    const s = sample("local-grid");
    const text = toCsv(input(analyze(s.text, s.filename)));
    expect(text).toContain("# Frame: unknown");
    expect(text).toContain("# Projection: unknown");
  });

  it("adds a findings column", () => {
    const s = sample("mixed-precision");
    const text = toCsv(input(analyze(s.text, s.filename)), { findings: true });
    const lines = text.trim().split("\n").filter((l) => !l.startsWith("#"));
    expect(lines[0].endsWith(",Findings")).toBe(true);
    expect(lines[5].endsWith(",R14")).toBe(true);
    expect(lines[1].endsWith(",")).toBe(true);
  });

  it("writes decimal commas as points and says so", () => {
    const s = sample("qc-dms");
    const text = toCsv(input(analyze(s.text, s.filename)));
    expect(text).toContain("# Note: decimal commas written as points.");
    expect(text).not.toMatch(/\d,\d{3}\s*$/m);
    expect(text).toMatch(/"46°48'\d\d\.\d{4}""N"/);
  });
});

describe("round trip: an exported file reads back the same", () => {
  for (const s of SAMPLES) {
    it(`${s.id}`, () => {
      const a = fixAll(analyze(s.text, s.filename));
      const { back } = roundTrip(a, {}, s.filename);
      expect(rules(back)).toEqual(rules(a));
      expect(check(back, { geoid }).points.map((p) => p.lonLat?.map((v) => +v.toFixed(7)))).toEqual(
        check(a, { geoid }).points.map((p) => p.lonLat?.map((v) => +v.toFixed(7))),
      );
    });
  }

  it("reads the label from the comments, not a stale file name", () => {
    const s = sample("wrong-projection");
    const a = fixAll(analyze(s.text, s.filename));
    expect(a.label.projection.value).toBe("utm19n");
    const { back } = roundTrip(a, {}, s.filename); // job-2041-mtm-checked.csv
    expect(back.label.projection.value).toBe("utm19n");
    expect(rules(back)).toEqual([]);
  });
});

describe("conversion", () => {
  it("converts a clean file to latitude and longitude exactly", () => {
    const s = sample("complete");
    const a = analyze(s.text, s.filename);
    const { text, back } = roundTrip(a, { target: "geographic" });
    expect(text).toContain("# Projection: geographic (latitude and longitude, degrees)");
    expect(text).toContain("Point,Latitude,Longitude,Orthometric height,Code");
    expect(rules(back)).toEqual([]);
    const before = check(a).points, after = check(back).points;
    after.forEach((p, i) => {
      expect(Math.abs(p.lonLat![0] - before[i].lonLat![0])).toBeLessThan(1e-8);
      expect(Math.abs(p.lonLat![1] - before[i].lonLat![1])).toBeLessThan(1e-8);
    });
  });

  it("converts between projections to the millimetre", () => {
    const s = sample("ns-mtm");
    const a = analyze(s.text, s.filename);
    const { text, back } = roundTrip(a, { target: "utm20n" });
    expect(text).toContain("# Projection: UTM zone 20N");
    expect(back.label.projection.value).toBe("utm20n");
    const before = check(a).points, after = check(back).points;
    after.forEach((p, i) => expect(Math.hypot(p.lonLat![0] - before[i].lonLat![0], p.lonLat![1] - before[i].lonLat![1])).toBeLessThan(2e-8));
  });

  it("adds decimal latitude and longitude without turning the file geographic", () => {
    const s = sample("complete");
    const { text, back } = roundTrip(analyze(s.text, s.filename), { latLon: true });
    expect(text).toContain("Decimal latitude,Decimal longitude");
    expect(back.label.projection.value).toBe("utm19n");
    expect(rules(back)).toEqual([]);
  });

  it("refuses to convert while the points may be misplaced", () => {
    const s = sample("penzd");
    const a = analyze(s.text, s.filename);
    expect(conversionBlocked(input(a))).toMatch(/R02/);
    const text = toCsv(input(a), { target: "geographic" });
    expect(text).toContain("Point,Northing,Easting");
  });

  it("needs to know which foot before converting feet to metres", () => {
    const s = sample("feet");
    let a = fixAll(analyze(s.text, s.filename));
    expect(a.label.units.value).toBe("ft");
    expect(conversionBlocked(input(a))).toMatch(/which foot/);
    a = { ...a, label: setField(a.label, "units", "ft") }; // chosen in the form
    expect(conversionBlocked(input(a))).toBeUndefined();
    const { text, back } = roundTrip(a, { target: "utm19n" });
    expect(text).toContain("# Units: m");
    expect(text).toMatch(/# Note: lengths converted to metres \(factor 0\.3048/);
    expect(back.label.units.value).toBe("m");
    expect(rules(back)).toEqual([]);
    const ref = check(analyze(sample("complete").text, "x.csv")).points;
    check(back).points.forEach((p, i) => {
      expect(Math.abs(p.y! - ref[i].y!)).toBeLessThan(0.01);
      expect(Math.abs(p.h! - ref[i].h!)).toBeLessThan(0.01);
    });
  });
});

describe("height conversion", () => {
  const text = "# NAD83(CSRS) v8, epoch 2010.0, ellipsoidal heights\nPoint,Latitude,Longitude,Ell Ht\n" +
    "1,45.95810123,-66.65120456,-3.500\n2,45.96000789,-66.64000321,-1.250\n";

  it("adds H = h - N and the result passes the geoid check", () => {
    const a = analyze(text, "gnss.csv");
    expect(heightsBlocked(input(a), "add-H")).toBeUndefined();
    const { text: out, back } = roundTrip(a, { heights: "add-H" });
    expect(out).toContain("Point,Latitude,Longitude,Ellipsoidal height,Orthometric height");
    expect(out).toContain("# Heights: orthometric, CGVD2013; also ellipsoidal heights (h)");
    expect(out).toMatch(/Use NRCan GPS-H for survey work/);
    const H = Number(out.trim().split("\n").at(-2)!.split(",")[4]);
    expect(H).toBeCloseTo(-3.5 + 21.93, 1);
    expect(back.label.heightRef.value).toBe("CGVD2013");
    expect(rules(back)).toEqual([]);
  });

  it("explains when heights can't be converted", () => {
    expect(heightsBlocked(input(analyze(text, "gnss.csv")), "add-h")).toMatch(/orthometric heights/);
    const g = sample("gnss-heights");
    expect(heightsBlocked(input(analyze(g.text, g.filename)), "add-H")).toMatch(/already has both/);
    const nb = sample("nb-epsg");
    expect(heightsBlocked(input(analyze(nb.text, nb.filename)), "add-h")).toMatch(/CGVD28/);
    const ex = sample("export");
    expect(heightsBlocked(input(analyze(ex.text, ex.filename)), "add-H")).toMatch(/Needs ellipsoidal/);
  });
});
