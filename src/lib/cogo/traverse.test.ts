import { describe, expect, it } from "vitest";
import { analyze, check } from "@/lib/checker/check";
import { MISPLACED } from "@/lib/checker/export";
import { dms } from "./angles";
import fx from "./fixtures.json";
import { crsOf, emptyJob, groundBlocked, newId, parseJob, resolvePoints, type Job } from "./job";
import { cogoCsv, COGO_NOTES, jobFromImport, serializeCogoImport } from "./output";
import { inverseLine, type EN } from "./reduce";
import { COGO_SAMPLES } from "./samples";
import { computeTraverse } from "./traverse";

const sample = (id: string) => COGO_SAMPLES.find((s) => s.id === id)!.make();
const run = (job: Job) => computeTraverse({ job, pts: resolvePoints(job), crs: crsOf(job.label) });

describe("sample link traverse (fixture computed with PROJ and GeographicLib)", () => {
  const t = fx.traverse;

  it("uses the fixture's observations", () => {
    const job = sample("traverse");
    expect(job.traverse.legs.map((l) => l.dir).concat(job.traverse.closeAngle)).toEqual(t.angles);
    expect(job.traverse.legs.map((l) => l.dist)).toEqual(t.distances);
    expect(job.label.newHeight).toBe(t.newHeight.toFixed(1));
    for (const p of job.points) {
      expect(Number(p.e)).toBe(t.known[p.name as keyof typeof t.known].e);
      expect(Number(p.n)).toBe(t.known[p.name as keyof typeof t.known].n);
    }
  });

  it("gives the fixture's angular and linear misclosure", () => {
    const r = run(sample("traverse"));
    expect(r.errors).toEqual({});
    expect(r.angular!.misclosureSec).toBeCloseTo(t.raw.angularMisclosureSec, 2);
    expect(r.angular!.count).toBe(5);
    expect(r.linear!.dE).toBeCloseTo(t.raw.dE, 4);
    expect(r.linear!.dN).toBeCloseTo(t.raw.dN, 4);
    expect(r.linear!.perimeterKind).toBe("ground");
    expect(r.linear!.ratio).toBeGreaterThan(50000);
  });

  it("balances the angles, applies the compass rule and gives the fixture's adjusted coordinates", () => {
    const job = sample("traverse");
    job.traverse.adjusted = true;
    const r = run(job);
    expect(r.linear!.dE).toBeCloseTo(t.balanced.dE, 4);
    expect(r.linear!.dN).toBeCloseTo(t.balanced.dN, 4);
    expect(r.angular!.correctionSec).toBeCloseTo(-t.raw.angularMisclosureSec / 5, 3);
    r.adjusted!.forEach((p, i) => {
      expect(p[0]).toBeCloseTo(t.adjusted[i][0], 4);
      expect(p[1]).toBeCloseTo(t.adjusted[i][1], 4);
    });
    // The adjusted traverse ends on the known point.
    expect(r.adjusted!.at(-1)).toEqual([t.known.C.e, t.known.C.n]);
  });

  it("undo is the flag: unadjusted again gives the raw misclosure", () => {
    const job = sample("traverse");
    job.traverse.adjusted = true;
    run(job);
    job.traverse.adjusted = false;
    const r = run(job);
    expect(r.adjusted).toBeUndefined();
    expect(r.linear!.dE).toBeCloseTo(t.raw.dE, 4);
  });

  it("the textbook chain agrees with the ellipsoid route on every leg", () => {
    const r = run(sample("traverse"));
    for (const l of r.legs) expect(l.red!.check.ok).toBe(true);
    expect(r.notes).toEqual([]);
  });

  it("far outside the projection's area, a failed cross-check points at the label, not at a bug", () => {
    // The New Brunswick coordinates read as PEI Stereographic land on the other side of the globe, where the
    // stereographic t − T formula is millimetres out. The page has to say why, and on which legs.
    const job = sample("traverse");
    job.label.projection = "pei-stereo";
    const r = run(job);
    expect(r.legs.every((l) => !l.red!.check.ok && l.red!.check.outside)).toBe(true);
    const note = r.notes.find((n) => n.includes("textbook chain"))!;
    expect(note).toMatch(/on 4 legs \(most on T1 to T2\)/);
    expect(note).toContain("outside the usual area of Prince Edward Island Stereographic");
    expect(note).not.toContain("bug");
  });
});

describe("ground-as-grid mistake", () => {
  it("misclosure many times larger; fixing the label makes it close", () => {
    const bad = run(sample("ground-as-grid"));
    const good = run(sample("traverse"));
    expect(bad.linear!.length).toBeGreaterThan(8 * good.linear!.length);
    expect(bad.linear!.length).toBeGreaterThan(0.25);
    expect(bad.linear!.perimeterKind).toBe("grid");
    const fixed = sample("ground-as-grid");
    fixed.label.distKind = "ground";
    expect(run(fixed).linear!.length).toBeCloseTo(good.linear!.length, 6);
  });
});

describe("curve leg and area", () => {
  it("a lot with a curved front closes and its area includes the segment", () => {
    const job = sample("curved-lot");
    const r = run(job);
    expect(r.errors).toEqual({});
    expect(r.linear!.length).toBeLessThan(0.001);
    const delta = 2 * Math.asin(15 / 25);
    const segment = (25 * 25 * (delta - Math.sin(delta))) / 2;
    expect(r.area!.grid).toBeCloseTo(1200 + segment, 1);
    expect(r.area!.segments).toBe(1);
    // ground area = grid area ÷ CSF², with CSF below 1 on this part of UTM
    expect(r.area!.ground!).toBeCloseTo(r.area!.grid / r.area!.csf! ** 2, 6);
    expect(r.area!.ground!).toBeGreaterThan(r.area!.grid);
  });

  it("a left-hand curve on the same chord takes the segment off instead", () => {
    const job = sample("curved-lot");
    const c = job.traverse.legs[1];
    c.curve!.side = "L";
    c.dir = "126.5212"; // 90° + Δ/2
    const r = run(job);
    const delta = 2 * Math.asin(15 / 25);
    expect(r.area!.grid).toBeCloseTo(1200 - (25 * 25 * (delta - Math.sin(delta))) / 2, 1);
  });

  it("an arc length gives the same chord", () => {
    const job = sample("curved-lot");
    const c = job.traverse.legs[1];
    c.curve!.by = "arc";
    c.dist = (25 * 2 * Math.asin(15 / 25)).toFixed(3);
    expect(run(job).linear!.length).toBeLessThan(0.002);
  });
});

describe("an exact loop closes to zero", () => {
  it("on the ellipsoid, with true azimuths and ground distances taken from the inverse", () => {
    const job = sample("traverse");
    const crs = crsOf(job.label)!;
    const corners: EN[] = [[2506146.094, 7494445.57], [2507300, 7495100], [2508200, 7494200], [2507000, 7493600]];
    const h = 100;
    job.label = { ...job.label, dirKind: "true", angleFormat: "decimal", newHeight: String(h) };
    job.points = [{ id: newId("p"), name: "S", code: "", e: String(corners[0][0]), n: String(corners[0][1]), h: String(h) }];
    job.traverse = { ...job.traverse, kind: "loop", start: "S", closeAngle: "", legs: [] };
    corners.forEach((c, i) => {
      const next = corners[(i + 1) % corners.length];
      const inv = inverseLine(crs, { en: c, h }, { en: next, h });
      job.traverse.legs.push({ id: newId("l"), to: "", dir: inv.red!.az.toFixed(10), dist: inv.red!.ground!.distance.toFixed(6) });
    });
    const r = run(job);
    expect(r.errors).toEqual({});
    expect(r.linear!.length).toBeLessThan(1e-4);
    r.stations.slice(1, -1).forEach((s, i) => {
      expect(Math.hypot(s.en[0] - corners[i + 1][0], s.en[1] - corners[i + 1][1])).toBeLessThan(1e-4);
    });
  });

  it("on a local grid with angles right", () => {
    const job = emptyJob();
    job.label = { ...job.label, projection: "local", distKind: "grid", dirKind: "angle-right" };
    job.points = [
      { id: "a", name: "1", code: "", e: "1000", n: "1000", h: "" },
      { id: "b", name: "BS", code: "", e: "1000", n: "900", h: "" },
    ];
    // A 100 m square, clockwise: interior angles right of 90° turned from the backsight.
    job.traverse = {
      ...job.traverse, kind: "loop", start: "1", orient: "backsight", backsight: "BS", closeAngle: "90.0000",
      legs: [
        { id: "1", to: "2", dir: "180.0000", dist: "100" },
        { id: "2", to: "3", dir: "270.0000", dist: "100" },
        { id: "3", to: "4", dir: "270.0000", dist: "100" },
        { id: "4", to: "", dir: "270.0000", dist: "100" },
      ],
    };
    const r = run(job);
    expect(r.errors).toEqual({});
    expect(r.linear!.length).toBeLessThan(1e-9);
    expect(r.angular!.misclosureSec).toBeCloseTo(0, 6);
    expect(r.area!.grid).toBeCloseTo(10000, 6);
  });
});

describe("heights and labels", () => {
  it("ground work is blocked until the height type is known", () => {
    const job = sample("traverse");
    job.label.heights = "";
    const r = run(job);
    expect(r.blocked).toMatch(/height type isn't given/);
    expect(groundBlocked({ ...job.label, heights: "CGVD28" }, undefined)).toMatch(/HT2/);
    expect(groundBlocked({ ...job.label, heights: "CGVD2013" }, undefined)).toMatch(/CGG2013a/);
  });

  it("grid observations don't need heights", () => {
    const job = sample("curved-lot");
    job.label.heights = "";
    const r = run(job);
    expect(r.blocked).toBeUndefined();
    expect(r.area!.ground).toBeUndefined();
  });

  it("a missing backsight or unknown point is tied to its field", () => {
    const job = sample("traverse");
    job.traverse.backsight = "Z";
    expect(run(job).errors.backsight).toMatch(/No known point is called Z/);
  });

  it("an impossible DDD.MMSS angle is tied to its leg", () => {
    const job = sample("traverse");
    job.traverse.legs[1].dir = "214.6032";
    const r = run(job);
    expect(r.errors[`leg-${job.traverse.legs[1].id}-dir`]).toMatch(/minutes under 60/);
    expect(r.linear).toBeUndefined();
  });

  it("feet: coordinates and distances in their own units", () => {
    const job = sample("curved-lot");
    job.label.coordUnits = "ft";
    job.points[0].e = (445210 / 0.3048).toFixed(4);
    job.points[0].n = (5029650 / 0.3048).toFixed(4);
    const r = run(job);
    expect(r.linear!.length).toBeLessThan(0.001);
    expect(r.stations[1].en[1] - r.stations[0].en[1]).toBeCloseTo(40, 3);
  });
});

describe("storage", () => {
  it("a job survives a round trip, and junk is refused", () => {
    const job = sample("curved-lot");
    expect(parseJob(JSON.stringify(job))).toEqual(job);
    expect(parseJob("{")).toBeUndefined();
    expect(parseJob(JSON.stringify({ v: 2 }))).toBeUndefined();
    const partial = parseJob(JSON.stringify({ v: 1, label: { distUnits: "rods" } }))!;
    expect(partial.label.distUnits).toBe("m");
    expect(partial.traverse.legs).toHaveLength(1);
  });
});

describe("CSV out and back into the checker", () => {
  it("loads with the label unchanged, no misplacement findings, and the Computed column kept", () => {
    const job = sample("traverse");
    const pts = resolvePoints(job);
    const r = run(job);
    const out = [
      ...pts.list.map((p) => ({ name: p.name, code: p.code, en: p.en, hTyped: p.hTyped, computed: false })),
      ...r.stations.filter((s, i) => s.computed && i < r.stations.length - 1).map((s) => ({ name: s.name, code: "", en: s.en, computed: true })),
    ];
    const csv = cogoCsv(job, out, "2026-12-01");
    for (const n of COGO_NOTES) expect(csv).toContain(`# ${n}`);
    const a = analyze(csv, "cogo.csv");
    expect(a.label.frame.value).toBe("NAD83(CSRS)");
    expect(a.label.projection.value).toBe("nb-stereo");
    expect(a.label.units.value).toBe("m");
    expect(a.label.heightRef.value).toBe("ellipsoidal");
    expect(a.label.epoch.value).toBe("2010.0");
    const res = check(a);
    expect(res.findings.filter((f) => MISPLACED.includes(f.rule))).toEqual([]);
    const ci = a.dataset.headers!.indexOf("Computed");
    expect(a.columns[ci].kind).toBe("unknown");
    expect(a.dataset.rows.filter((row) => row[ci] === "yes")).toHaveLength(3);
    // and through the checker's own export again
    const again = cogoCsv(job, out, "2026-12-01");
    expect(again).toBe(csv);
  });

  it("writes only the first 500 points to the handoff while retaining the original count", () => {
    const points = Array.from({ length: 502 }, (_, i) => ({ name: String(i), e: i, n: i }));
    const stored = JSON.parse(serializeCogoImport({ source: "map", label: { projection: "utm19n", coordUnits: "m", heights: "" }, points }));
    expect(stored.total).toBe(502);
    expect(stored.points).toEqual(points.slice(0, 500));
  });

  it("an import starts a job with the points and their label", () => {
    const job = jobFromImport({
      source: "the checker", label: { projection: "utm18n", frame: "NAD83(CSRS)", coordUnits: "ft", heights: "CGVD2013" },
      points: [{ name: "1", e: 100.12345, n: 200, h: 5 }, { name: "1", e: 110, n: 210 }],
    });
    expect(job.label.projection).toBe("utm18n");
    expect(job.label.coordUnits).toBe("ft");
    expect(job.label.distUnits).toBe("ft");
    expect(job.points.map((p) => p.name)).toEqual(["1", "1'"]);
    expect(job.points[0].e).toBe("100.1235");
    expect(job.inverse).toEqual({ from: "1", to: "1'" });
  });

  it("echoes are in the report's format", () => {
    expect(dms(235.0005555555)).toBe("235°00′02″");
  });
});
