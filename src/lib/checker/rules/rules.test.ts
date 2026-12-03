import { describe, expect, it } from "vitest";
import { analyze, check } from "../check";
import { setField } from "../label";
import { SAMPLES } from "../samples";
import type { Analysis } from "../check";
import type { LabelKey } from "../types";
import { loadTestGeoid } from "@/lib/geo/geoid.fixture";

const geoid = loadTestGeoid();

const sample = (id: string) => analyze(SAMPLES.find((s) => s.id === id)!.text, SAMPLES.find((s) => s.id === id)!.filename);
const withLabel = (a: Analysis, fields: Partial<Record<LabelKey, string>>) => ({
  ...a,
  label: Object.entries(fields).reduce((l, [k, v]) => setField(l, k as LabelKey, v!), a.label),
});
const rules = (a: Analysis) => check(a, { geoid }).findings.map((f) => f.rule).sort();
const finding = (a: Analysis, rule: string) => check(a, { geoid }).findings.find((f) => f.rule === rule);
const nearFredericton = ([lon, lat]: [number, number]) => Math.abs(lon + 66.65) < 0.05 && Math.abs(lat - 45.96) < 0.05;

describe("R04 outside Canada", () => {
  it("flags points in the United States", () => {
    const a = analyze("Point,Lat,Lon\n1,39.74,-104.99\n2,45.96,-66.65");
    expect(finding(a, "R04")!.rows).toEqual([0]);
  });
  it("stays quiet for rows another rule explains", () => {
    expect(rules(sample("positive-west"))).not.toContain("R04");
    expect(rules(sample("latlon-swapped"))).not.toContain("R04");
  });
});

describe("R05 wrong projection", () => {
  it("finds the UTM zone behind values labelled MTM 7", () => {
    const f = finding(sample("wrong-projection"), "R05")!;
    expect(f.message).toContain("UTM zone 19N instead");
    expect(f.likelyFix!.lonLat.every(nearFredericton)).toBe(true);
  });
  it("gives no fix when several projections fit equally", () => {
    const a = withLabel(sample("wrong-projection"), { projection: "nb-stereo" });
    const f = finding(a, "R05")!;
    expect(f.likelyFix).toBeUndefined();
    expect(f.message).toMatch(/would fit 16 others, including UTM zone 19N/);
  });
  it("is replaced by R02 when the axes are swapped", () => {
    expect(rules(sample("penzd"))).not.toContain("R05");
  });
});

describe("R07 ambiguous frame", () => {
  it("flags NAD83 and WGS84 but not NAD83(CSRS)", () => {
    expect(finding(sample("export"), "R07")!.message).toContain("NAD83 (original, 1986) or NAD83(CSRS)");
    expect(finding(withLabel(sample("export"), { frame: "WGS84" }), "R07")!.message).toContain("1 to 2 m");
    expect(finding(withLabel(sample("export"), { frame: "NAD83(CSRS)" }), "R07")).toBeUndefined();
  });
});

describe("R08 epoch", () => {
  it("is an error for ITRF and a warning for NAD83(CSRS)", () => {
    expect(finding(withLabel(sample("export"), { frame: "ITRF" }), "R08")!.severity).toBe("error");
    expect(finding(withLabel(sample("export"), { frame: "NAD83(CSRS)" }), "R08")!.severity).toBe("warning");
    expect(finding(withLabel(sample("export"), { frame: "NAD83(CSRS)", epoch: "2010.0" }), "R08")).toBeUndefined();
  });
});

describe("R09 and R10 heights", () => {
  it("R09: flags a header that contradicts the label", () => {
    const a = withLabel(sample("latlon-swapped"), { heightRef: "CGVD2013" });
    expect(finding(a, "R09")!.message).toContain("header says ellipsoidal");
  });
  it("R10: flags orthometric heights with no datum", () => {
    const a = withLabel(sample("complete"), { heightRef: "" });
    expect(rules(a)).toEqual(["R10"]);
  });
  it.each(["Ellipsoidal height,Orthometric height", "Orthometric height,Ellipsoidal height"])("requires an orthometric datum for %s", (headers) => {
    const a = analyze(`Point,Lat,Lon,${headers}\n1,45.96,-66.65,20,40`);
    const column = a.columns.find((c) => c.kind === "height-orthometric")!.index;
    expect(a.label.heightRef.source).toBe("missing");
    expect(finding(a, "R10")?.column).toBe(column);
    expect(finding(withLabel(a, { heightRef: "CGVD28" }), "R10")).toBeUndefined();
    expect(finding(withLabel(a, { heightRef: "ellipsoidal" }), "R09")?.column).toBe(column);
  });
  it("R10: flags a file that mentions both datums", () => {
    const a = analyze("# heights CGVD28, some re-observed in CGVD2013\nPoint,Lat,Lon,Orth Ht\n1,45.96,-66.65,20.1");
    expect(finding(a, "R10")!.message).toContain("both CGVD2013 and CGVD28");
  });
});

describe("R11 units", () => {
  it("reads feet and puts the fix back near Fredericton", () => {
    const f = finding(sample("feet"), "R11")!;
    expect(f.message).toContain("Read as feet");
    expect(f.likelyFix!.lonLat.every(nearFredericton)).toBe(true);
  });
  it("is satisfied once the units are set to feet", () => {
    expect(rules(withLabel(sample("feet"), { units: "ft" }))).toEqual([]);
    expect(check(withLabel(sample("feet"), { units: "ft" })).points.every((p) => nearFredericton(p.lonLat!))).toBe(true);
  });
});

describe("R12 local grid", () => {
  it("flags small values even when a projection is set, without also raising R05", () => {
    const a = withLabel(sample("local-grid"), { projection: "utm19n", frame: "NAD83 (original)" });
    expect(rules(a)).toEqual(["R12"]);
  });
  it("leaves real Quebec Lambert values alone", () => {
    // EPSG:32198 is plain NAD83, so R07 still asks which realization.
    expect(rules(analyze("# EPSG:32198\nPoint,Northing,Easting\n1,150000.0,-55000.0\n2,150010.0,-55020.0"))).toEqual(["R07"]);
  });
});

describe("R14 precision", () => {
  it("flags rows with fewer decimals", () => {
    expect(finding(sample("mixed-precision"), "R14")!.rows).toEqual([4, 9]);
  });
  it("flags coarse latitudes and longitudes", () => {
    const a = analyze("# NAD83(CSRS) v8 epoch 2010.0\nPoint,Lat,Lon\n1,45.9581,-66.6512\n2,45.9585,-66.6506");
    expect(finding(a, "R14")!.message).toContain("about 10 m");
  });
  it("reports the scale of whole degrees and the declared unit of whole grid coordinates", () => {
    const geo = analyze("Point,Lat,Lon\nA,46,-66");
    expect(finding(geo, "R14")!.message).toContain("about 100 km in latitude");
    const grid = analyze("# Units: US survey feet\nPoint,Northing,Easting\nA,15000000,2000000");
    expect(finding(grid, "R14")!.message).toContain("whole feet");
  });
  it("does not blame exporters that drop trailing zeros", () => {
    const rows = Array.from({ length: 20 }, (_, i) => `${i},${(5090000.123 + i * 1.111).toFixed(3).replace(/0+$/, "")},${(681000.457 + i * 2.222).toFixed(3).replace(/0+$/, "")}`);
    rows.push("99,5090100.1,681100.2");
    const a = analyze(rows.join("\n"), "NAD83(CSRS) v8 epoch 2010.0 UTM19N.csv");
    expect(finding(a, "R14")).toBeUndefined();
  });
});

describe("alternative readings", () => {
  it("lists UTM zones, nearest the declared one first, and no MTM zones for UTM values", async () => {
    const { alternatives } = await import("../readings");
    const a = sample("wrong-projection");
    const alts = alternatives({ ...a, points: check(a).points });
    expect(alts[0].crs.id).toBe("utm19n");
    expect(alts.every((x) => x.crs.group === "UTM")).toBe(true);
  });
});

describe("R13 geoid", () => {
  const base = sample("gnss-heights");
  const edit = (fn: (cells: string[], i: number) => string[]) => ({
    ...base,
    dataset: { ...base.dataset, rows: base.dataset.rows.map((r, i) => fn([...r], i)) },
  });
  const fixed = edit((c, i) => (i === 2 || i === 7 ? [c[0], c[1], c[2], c[3], (+c[4] - 0.45).toFixed(3), c[5]] : c));

  it("passes heights that fit CGG2013a and flags the two that don't", () => {
    expect(rules(fixed)).toEqual([]);
    expect(finding(base, "R13")!.rows).toEqual([2, 7]);
  });
  it("finds the same two discrepancies when the heights are in feet", () => {
    const inFeet = edit((c) => [c[0], c[1], c[2], String(+c[3] / 0.3048), String(+c[4] / 0.3048), c[5]]);
    expect(finding(withLabel(inFeet, { units: "ft" }), "R13")?.rows).toEqual([2, 7]);
  });
  it("flags a systematic offset, as from CGVD28 heights", () => {
    const off = { ...fixed, dataset: { ...fixed.dataset, rows: fixed.dataset.rows.map((c) => [c[0], c[1], c[2], c[3], (+c[4] + 0.5).toFixed(3), c[5]]) } };
    const f = check(off, { geoid }).findings.filter((x) => x.rule === "R13");
    expect(f).toHaveLength(1);
    expect(f[0].message).toMatch(/by -0\.5\d m/);
  });
  it("spots swapped height columns", () => {
    const sw = edit((c) => [c[0], c[1], c[2], c[4], c[3], c[5]]);
    expect(finding(sw, "R13")!.message).toContain("look swapped");
  });
  it("skips CGVD28 and other frames, and says why", () => {
    expect(finding(withLabel(fixed, { heightRef: "CGVD28" }), "R13")!.message).toContain("HT2_0");
    expect(finding(withLabel(fixed, { frame: "ITRF", epoch: "2020.0", version: "ITRF2020" }), "R13")!.severity).toBe("info");
    expect(check(fixed).findings.find((x) => x.rule === "R13")!.message).toContain("hasn't loaded");
  });
});

describe("README demo", () => {
  it("step 2: completing the export's label clears every finding", () => {
    const a = withLabel(sample("export"), { frame: "NAD83(CSRS)", version: "v8", epoch: "2010.0", heightRef: "CGVD2013" });
    expect(rules(a)).toEqual([]);
  });
});
