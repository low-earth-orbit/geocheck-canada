import { describe, expect, it } from "vitest";
import { loadTestGeoid } from "@/lib/geo/geoid.fixture";
import { analyze, check, type Analysis } from "./check";
import { conversionBlocked, csvCell, exportName, heightsBlocked, toCsv, type ExportOptions } from "./export";
import { applyFix } from "./fix";
import { setField } from "./label";
import { SAMPLES } from "./samples";
import { pointsFromText } from "@/lib/cogo/output";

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

  it("drops the previous frame version and reopens an ITRF label with no version", () => {
    const a = analyze("# NAD83(CSRS) v8, epoch 2010.0\nPoint,Lat,Lon\n1,45.96,-66.65");
    expect(setField(a.label, "frame", "NAD83(CSRS)").version.value).toBe("v8");
    const { text, back } = roundTrip({ ...a, label: setField(a.label, "frame", "ITRF") });
    expect(text).toContain("# Frame: ITRF, version unknown");
    expect(back.label.frame.value).toBe("ITRF");
    expect(back.label.version.value).toBeUndefined();
    expect(back.label.epoch.value).toBe("2010.0");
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

  it("reopens multiline codes and point names starting with a comment marker", () => {
    const original = 'Point,Northing,Easting,Code\n"#5",5091234,681234,"iron pin\n// field note"\n";2",5091240,681240,control';
    const { back } = roundTrip(analyze(original));
    expect(back.dataset.rows).toEqual([["#5", "5091234", "681234", "iron pin\n// field note"], [";2", "5091240", "681240", "control"]]);
  });

  it("keeps a projected point with an empty ID at the start of a semicolon record", () => {
    const a = analyze("; NAD83(CSRS) UTM 19N\n;5091234,123;681234,567;12,3\n2;5091240,000;681250,000;12,9");
    expect(a.dataset.comments).toEqual(["NAD83(CSRS) UTM 19N"]);
    expect(a.dataset.rows[0]).toEqual(["", "5091234,123", "681234,567", "12,3"]);
    expect(check(a, { geoid }).points).toHaveLength(2);
    const { text, back } = roundTrip(a);
    expect(text).toContain("\n,5091234.123,681234.567,12.3\n");
    expect(back.dataset.rows[0]).toEqual(["", "5091234.123", "681234.567", "12.3"]);
    expect(check(back, { geoid }).points).toHaveLength(2);
  });

  it.each([
    ["Ellipsoidal height,Orthometric height", "12.5,34.5", "h", "12.5"],
    ["Orthometric height,Ellipsoidal height", "34.5,12.5", "CGVD2013", "34.5"],
  ])("imports the height type of the first column in %s", (headers, values, type, height) => {
    const file = `# UTM 19N, CGVD2013\nPoint,Northing,Easting,${headers}\nP1,5091234,681234,${values}`;
    const pasted = pointsFromText(file);
    expect(pasted.label.heights).toBe(type);
    expect(pasted.points[0].h).toBe(height);
  });

  it("preserves additional names and descriptions through repeated exports", () => {
    const source = "Point,Northing,Easting,Code,Station,Remarks\nP1,5091234,681234,IP,Old P1,Found cap";
    const first = roundTrip(analyze(source)).back;
    const second = roundTrip(first).back;
    for (const a of [first, second]) {
      expect(a.dataset.headers).toEqual(["Point", "Northing", "Easting", "Code", "Station", "Remarks"]);
      expect(a.dataset.rows[0]).toEqual(["P1", "5091234", "681234", "IP", "Old P1", "Found cap"]);
    }
  });

  it("preserves point names, codes and other text through export and COGO paste", () => {
    const source = "Point;Northing;Easting;Height;Code;Parcel\n001,02;5091234,10;681234,50;12,00;04,05;006,07";
    const { text, back } = roundTrip(analyze(source));
    expect(back.dataset.rows[0]).toEqual(["001,02", "5091234.10", "681234.50", "12.00", "04,05", "006,07"]);
    for (const file of [source, text]) {
      expect(pointsFromText(file).points[0]).toMatchObject({ name: "001,02", code: "04,05", e: "681234.50", n: "5091234.10", h: "12.00" });
    }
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

  it("takes the exported label from its named fields even when a note describes another system", () => {
    const a = analyze("# WGS84, UTM 19N, units: m\nPoint,Northing,Easting\nP1,5091234,681234");
    const { back } = roundTrip(a, { notes: ["Note: older control used NAD83(CSRS) v8, EPSG:2953 and US survey feet."] });
    expect(back.label.frame.value).toBe("WGS84");
    expect(back.label.projection.value).toBe("utm19n");
    expect(back.label.units.value).toBe("m");
  });
  it("reads the label from the comments, not a stale file name", () => {
    const s = sample("wrong-projection");
    const a = fixAll(analyze(s.text, s.filename));
    expect(a.label.projection.value).toBe("utm19n");
    const { back } = roundTrip(a, {}, s.filename); // job-2041-mtm-checked.csv
    expect(back.label.projection.value).toBe("utm19n");
    expect(rules(back)).toEqual([]);
  });

  it.each([
    ["ft", "feet", false],
    ["international feet", "ft", true],
    ["international ft", "ft", true],
    ["US survey ft", "US survey ft", true],
    ["US survey feet", "US survey ft", true],
  ])("preserves the meaning of a projected file labelled %s", (original, unit, known) => {
    const s = sample("feet");
    const a = analyze(`# Units: ${original}\n${s.text}`);
    expect(a.label.units.value).toBe(unit);
    const { back } = roundTrip(a);
    expect(back.label.units.value).toBe(unit);
    expect(conversionBlocked(input(back)) === undefined).toBe(known);
    expect(check(back).points[0].x).toBe(check(a).points[0].x);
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
    expect(a.label.units.value).toBe("feet");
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

  it("retains height units on geographic CSVs and writes metre heights when projecting them", () => {
    const a = analyze(`# Units: US survey ft\n${text}`);
    const { back } = roundTrip(a);
    expect(back.label.units.value).toBe("US survey ft");
    const expectedHeight = -3.5 * 1200 / 3937;
    expect(check(back).points[0].h).toBeCloseTo(expectedHeight, 9);
    const projected = roundTrip(a, { target: "utm19n" }).back;
    expect(projected.label.units.value).toBe("m");
    expect(check(projected).points[0].h).toBeCloseTo(expectedHeight, 3);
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
