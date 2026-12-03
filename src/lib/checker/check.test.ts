import { describe, expect, it } from "vitest";
import { analyze, check } from "./check";
import { setField } from "./label";
import { SAMPLES } from "./samples";
import { loadTestGeoid } from "@/lib/geo/geoid.fixture";

const geoid = loadTestGeoid();
const run = (text: string, filename?: string) => {
  const a = analyze(text, filename);
  return { a, r: check(a, { geoid }) };
};

describe("sample files", () => {
  for (const s of SAMPLES) {
    it(`${s.id}: triggers ${s.expect.join(", ") || "nothing"}`, () => {
      const { r } = run(s.text, s.filename);
      expect(r.findings.map((f) => f.rule).sort()).toEqual([...s.expect].sort());
    });
  }

  it("plots every point of the clean export in New Brunswick", () => {
    const s = SAMPLES.find((x) => x.id === "export")!;
    const { r } = run(s.text, s.filename);
    expect(r.points.every((p) => p.lonLat && p.lonLat[0] > -67 && p.lonLat[0] < -66 && p.lonLat[1] > 45.9)).toBe(true);
  });

  it("puts the likely fix for swapped N/E back near Fredericton", () => {
    const s = SAMPLES.find((x) => x.id === "penzd")!;
    const { r } = run(s.text, s.filename);
    const fix = r.findings.find((f) => f.rule === "R02")!.likelyFix!;
    expect(fix.rows).toHaveLength(12);
    for (const [lon, lat] of fix.lonLat) {
      expect(lon).toBeCloseTo(-66.65, 1);
      expect(lat).toBeCloseTo(45.96, 1);
    }
  });

  it("plots positive-west points in Asia and fixes them to New Brunswick", () => {
    const s = SAMPLES.find((x) => x.id === "positive-west")!;
    const { r } = run(s.text, s.filename);
    expect(r.points[0].lonLat![0]).toBeGreaterThan(60);
    expect(r.findings.find((f) => f.rule === "R03")!.likelyFix!.lonLat[0][0]).toBeCloseTo(-66.65, 1);
  });
});

describe("label extraction", () => {
  it("reads frame and zone from the file name", () => {
    const { a } = run(SAMPLES[0].text, SAMPLES[0].filename);
    expect(a.label.frame).toMatchObject({ value: "NAD83 (unspecified)", source: "file" });
    expect(a.label.projection).toMatchObject({ value: "utm19n", source: "file" });
    expect(a.label.units).toMatchObject({ value: "m", source: "guessed" });
    expect(a.label.heightRef.source).toBe("missing");
  });

  it("reads all five parts from a comment line", () => {
    const s = SAMPLES.find((x) => x.id === "complete")!;
    const { a } = run(s.text, s.filename);
    expect(a.label.frame.value).toBe("NAD83(CSRS)");
    expect(a.label.version.value).toBe("v8");
    expect(a.label.epoch.value).toBe("2010.0");
    expect(a.label.heightRef.value).toBe("CGVD2013");
    expect(a.label.units.value).toBe("m");
  });

  it("clears R09 once the surveyor fills in the height reference", () => {
    const { a } = run(SAMPLES[0].text, SAMPLES[0].filename);
    const r = check({ ...a, label: setField(a.label, "heightRef", "CGVD2013") });
    expect(r.findings.map((f) => f.rule)).not.toContain("R09");
  });

  it("cannot plot projected points until a projection is given", () => {
    const { a } = run(SAMPLES[0].text);
    expect(a.label.projection.source).toBe("missing");
    expect(check(a).points.every((p) => p.lonLat === undefined)).toBe(true);
  });
});

describe("column guessing", () => {
  it("assumes P, N, E, Z, D for headerless projected files", () => {
    const { a } = run(SAMPLES[0].text);
    expect(a.columns.map((c) => c.kind)).toEqual(["id", "northing", "easting", "height-unknown", "code"]);
  });
  it("reads header names", () => {
    const s = SAMPLES.find((x) => x.id === "latlon-swapped")!;
    expect(analyze(s.text).columns.map((c) => c.kind)).toEqual(["id", "lat", "lon", "height-ellipsoidal"]);
  });
  it("assigns headerless lat/lon from values", () => {
    expect(analyze("A,-66.65,45.96\nB,-66.64,45.97").columns.map((c) => c.kind)).toEqual(["id", "lon", "lat"]);
  });
});

describe("R01", () => {
  it("flags out-of-range latitudes", () => {
    const { r } = run("Point,Lat,Lon\nA,95.1,-66.6\nB,45.9,-66.6");
    const f = r.findings.find((x) => x.rule === "R01")!;
    expect(f.rows).toEqual([0]);
  });
});

describe("regional samples", () => {
  const where: Record<string, { crs: string; lon: number; lat: number }> = {
    "ns-mtm": { crs: "mtm5", lon: -63.57, lat: 44.65 },
    "ab-10tm": { crs: "ab-10tm-resource", lon: -113.49, lat: 53.55 },
    "qc-dms": { crs: "geographic", lon: -71.2, lat: 46.81 },
    "nb-epsg": { crs: "nb-stereo", lon: -64.77, lat: 46.09 },
  };
  for (const [id, w] of Object.entries(where)) {
    it(`${id}: reads the projection and plots every point near ${w.lat}, ${w.lon}`, () => {
      const s = SAMPLES.find((x) => x.id === id)!;
      const { a, r } = run(s.text, s.filename);
      expect(a.label.projection.value).toBe(w.crs);
      expect(r.points).toHaveLength(12);
      for (const p of r.points) {
        expect(p.lonLat![0]).toBeCloseTo(w.lon, 1);
        expect(p.lonLat![1]).toBeCloseTo(w.lat, 1);
      }
    });
  }

  it("reads French headers and decimal-comma heights", () => {
    const s = SAMPLES.find((x) => x.id === "qc-dms")!;
    const { a, r } = run(s.text, s.filename);
    expect(a.dataset.delimiter).toBe(";");
    expect(a.columns.map((c) => c.kind)).toEqual(["id", "lat", "lon", "height-unknown", "code"]);
    expect(a.label.frame.value).toBe("NAD83(CSRS)");
    expect(a.label.epoch.value).toBe("2010.0");
    expect(r.points[0].h).toBeGreaterThan(70);
  });

  it("takes frame, version and projection from an EPSG code alone", () => {
    const s = SAMPLES.find((x) => x.id === "nb-epsg")!;
    const { a } = run(s.text.replace("NAD83(CSRS) v6, ", ""), "x.csv");
    expect(a.label.projection.value).toBe("nb-stereo");
    expect(a.label.frame).toMatchObject({ value: "NAD83(CSRS)", source: "file" });
  });

  it("reads MTM, Quebec Lambert, PEI and 10-TM Forest from file names", () => {
    expect(analyze("1,1,1", "site_MTM zone 8.csv").label.projection.value).toBe("mtm8");
    expect(analyze("1,1,1", "Quebec Lambert export.csv").label.projection.value).toBe("qc-lambert");
    expect(analyze("1,1,1", "PEI Stereo job.csv").label.projection.value).toBe("pei-stereo");
    expect(analyze("1,1,1", "10TM Forest.csv").label.projection.value).toBe("ab-10tm-forest");
    expect(analyze("1,1,1", "EPSG32198.csv").label).toMatchObject({
      projection: { value: "qc-lambert" },
      frame: { value: "NAD83 (unspecified)" },
    });
  });

  it("flags swapped N/E in NB Stereographic, where both values are in the millions", () => {
    const s = SAMPLES.find((x) => x.id === "nb-epsg")!;
    const swapped = s.text.split("\n").map((l) => {
      const c = l.split(",");
      return /^\d/.test(l) ? [c[0], c[2], c[1], c[3], c[4]].join(",") : l;
    }).join("\n");
    const { r } = run(swapped, s.filename);
    const f = r.findings.find((x) => x.rule === "R02")!;
    expect(f.message).toContain("New Brunswick Stereographic");
    expect(f.likelyFix!.lonLat[0][0]).toBeCloseTo(-64.78, 1);
  });
});

it("reads a large headered file including an extra column on its last row", () => {
  const text = "Point,Northing,Easting\n" + "A,5091234,681234\n".repeat(150000) + "B,5091240,681240,note";
  const a = analyze(text);
  expect(a.dataset.rows).toHaveLength(150001);
  expect(a.columns.map((c) => c.kind)).toEqual(["id", "northing", "easting", "unknown"]);
});

it("checks precision when a row has only one of its two coordinates", () => {
  const { r } = run("Point,Northing,Easting\n" + "A,5091234.123,681234.123\n".repeat(16) + "B,5091240.123");
  expect(r.points).toHaveLength(17);
  expect(r.points.at(-1)?.lonLat).toBeUndefined();
});
