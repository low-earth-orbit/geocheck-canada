import { describe, expect, it } from "vitest";
import { analyze, check } from "@/lib/checker/check";
import { getCrs } from "@/lib/geo/crs";
import { loadTestGeoid } from "@/lib/geo/geoid.fixture";
import { decodeHash, encodeHash, exportPoints, nextName, parseStored, pointsToCsv, toGeoJson, toKml, type MapFeature } from "./features";

const pin = (name: string, lon: number, lat: number, code = ""): MapFeature => ({ id: name, kind: "pin", name, code, coords: [[lon, lat]] });
const line: MapFeature = { id: "l", kind: "line", name: "L1", code: "", coords: [[-66.64, 45.96], [-66.63, 45.96], [-66.63, 45.97]] };
const shape: MapFeature = { id: "a", kind: "shape", name: "A1", code: "lot 12", coords: [[-66.64, 45.96], [-66.63, 45.96], [-66.63, 45.97]] };
const z19 = getCrs("utm19n")!;
const heights = () => ({ H: 18.43, h: -3.5 });

describe("nextName", () => {
  it("fills the first free number per kind", () => {
    expect(nextName([pin("P1", 0, 0), pin("P3", 0, 0)], "pin")).toBe("P2");
    expect(nextName([pin("P1", 0, 0)], "line")).toBe("L1");
  });
});

describe("link", () => {
  it("round-trips view, projection and pins with awkward names", () => {
    const h = encodeHash({ view: { lon: -66.6431234, lat: 45.9636, zoom: 14.257 }, projection: "mtm5", pins: [pin("Corner, NE", -66.64, 45.96, "IP & cap"), pin("P2", -66.65, 45.97)] });
    expect(h.startsWith("#v=-66.643123,45.9636,14.26&p=mtm5&pins=")).toBe(true);
    const back = decodeHash(h);
    expect(back.view).toEqual({ lon: -66.643123, lat: 45.9636, zoom: 14.26 });
    expect(back.projection).toBe("mtm5");
    expect(back.pins.map((p) => [p.name, p.code, p.coords[0]])).toEqual([["Corner, NE", "IP & cap", [-66.64, 45.96]], ["P2", "", [-66.65, 45.97]]]);
  });

  it("reads valid pins even with a damaged projection and missing coordinate fields", () => {
    const state = decodeHash("#p=%E0%A4%A&v=,46,8&pins=,46,empty;-66,,missing;-66,46,valid;0,0,origin");
    expect(state.view).toBeUndefined();
    expect(state.pins.map((p) => p.name)).toEqual(["valid", "origin"]);
  });

  it("ignores junk", () => {
    expect(decodeHash("#v=abc&pins=1,2,x;999,999;%E0%A4%A,45,bad")).toEqual({ pins: [{ id: "link-0", kind: "pin", name: "x", code: "", coords: [[1, 2]] }] });
  });
});

describe("storage", () => {
  it("keeps a device accuracy only when it is a sensible number", () => {
    const text = JSON.stringify([
      { id: "a", kind: "pin", name: "P1", code: "", coords: [[-66, 46]], accuracy: 12.5 },
      { id: "b", kind: "pin", name: "P2", code: "", coords: [[-66, 46]], accuracy: "far" },
    ]);
    const [a, b] = parseStored(text);
    expect(a.accuracy).toBe(12.5);
    expect("accuracy" in b).toBe(false);
  });

  it("recovers pins with malformed stored heights and preserves a valid zero height", () => {
    const places = [null, { H: "NaN" }, { H: "invalid", h: 0 }, { H: -3 }];
    const stored = places.map((typed, i) => ({ ...pin(`P${i}`, -66, 46), typed }));
    expect(parseStored(JSON.stringify(stored)).map((p) => p.typed)).toEqual([undefined, undefined, { h: 0 }, { H: -3 }]);
  });

  it("keeps only well-formed features", () => {
    const text = JSON.stringify([pin("P1", -66, 46), { id: "x", kind: "pin", name: "bad", coords: [["a", 1]] }, { kind: "circle" }]);
    expect(parseStored(text).map((f) => f.name)).toEqual(["P1"]);
    expect(parseStored("not json")).toEqual([]);
  });
});

describe("export", () => {
  const pts = exportPoints([pin("P1", -66.6431, 45.9636, "IP"), line], heights);

  it("names vertices after their line", () => {
    expect(pts.map((p) => p.name)).toEqual(["P1", "L1.1", "L1.2", "L1.3"]);
    expect(pts[1].code).toBe("line L1");
  });

  it("writes CSV that the checker reads back with the right label and heights", () => {
    const text = pointsToCsv(pts, z19, "2026-12-01");
    expect(text).toContain("# Frame: NAD83(CSRS), version unknown");
    expect(text).toContain("# Projection: UTM zone 19N");
    expect(text).toContain("# Heights: orthometric, CGVD2013; also ellipsoidal heights (h)");
    expect(text).toContain("# Note: points picked on a web map; positions are good to about 5 to 10 m, not survey accuracy.");
    expect(text).toMatch(/\nP1,5\d{6}\.\d,6\d{5}\.\d,18\.4,-3\.5,IP\n/);
    const a = analyze(text, "map-points-checked.csv");
    expect(a.label.projection.value).toBe("utm19n");
    expect(a.label.heightRef.value).toBe("CGVD2013");
    const r = check(a, { geoid: loadTestGeoid() });
    expect(r.points[0].lonLat![0]).toBeCloseTo(-66.6431, 5);
    // Version and epoch are honestly unknown for a point picked on a map, so the checker asks for them.
    expect(r.findings.map((f) => f.rule).sort()).toEqual(["R06", "R08"]);
  });

  it("records partial height coverage and the model chosen for a geographic CSV", () => {
    const points = [pts[0], { ...pts[1], H: undefined, h: undefined }];
    const text = pointsToCsv(points, getCrs("geographic")!, undefined, "dsm");
    expect(text).toContain("surface model");
    expect(text).toContain("heights available for 1 of 2 points");
    expect(text).toContain("# Units: m");
    const reopened = analyze(text);
    expect(reopened.dataset.rows).toHaveLength(2);
    expect(reopened.dataset.rows[1].slice(3, 5)).toEqual(["", ""]);
  });

  it("writes geographic CSV to six decimals", () => {
    expect(pointsToCsv(pts, getCrs("geographic")!)).toMatch(/\nP1,45\.963600,-66\.643100,/);
  });

  it("writes GeoJSON with measurements", () => {
    const g = toGeoJson([pin("P1", -66.6431, 45.9636), line, shape], z19, heights);
    expect(g.features[0].geometry).toEqual({ type: "Point", coordinates: [-66.6431, 45.9636] });
    expect(g.features[0].properties).toMatchObject({ name: "P1", H_cgvd2013: 18.4, frame: "NAD83(CSRS)" });
    expect((g.features[1].properties as unknown as Record<string, number>).length_ellipsoidal_m).toBeGreaterThan(1800);
    const poly = g.features[2];
    expect(poly.geometry.type).toBe("Polygon");
    const area = (poly.properties as unknown as Record<string, number>).area_ellipsoidal_m2;
    expect(area).toBeGreaterThan(400000);
    expect(area).toBeLessThan(460000);
  });

  it("writes KML with escaped names", () => {
    const k = toKml([pin("A & B", -66.6431, 45.9636, "<cap>"), shape]);
    expect(k).toContain("<name>A &amp; B</name><description>&lt;cap&gt;</description><Point><coordinates>-66.6431,45.9636</coordinates></Point>");
    expect(k).toContain("-66.64,45.96 -66.63,45.96 -66.63,45.97 -66.64,45.96");
  });
});
