"use client";

import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { LocalPlot, type PlotLine, type PlotPoint } from "@/components/checker/LocalPlot";
import { downloadText } from "@/lib/download";
import { useShortcuts } from "@/components/Shortcuts";
import { loadGeoid, type GeoidGrid } from "@/lib/geo/geoid";
import { IMPORT_KEY, MAX_IMPORT } from "@/lib/mapmode/features";
import { crsOf, emptyJob, groundBlocked, JOB_KEY, newId, newPointHeight, parseJob, resolvePoints, type CogoLabel, type Job } from "@/lib/cogo/job";
import { COGO_IMPORT_KEY, cogoCsv, jobFromImport, MAX_COGO_IMPORT, toMapImport, type CogoImport, type OutPoint } from "@/lib/cogo/output";
import { COGO_SAMPLES } from "@/lib/cogo/samples";
import { computeTraverse } from "@/lib/cogo/traverse";
import { footMismatch, TO_M } from "@/lib/cogo/units";
import { CogoLabelForm } from "./CogoLabelForm";
import { CogoReport } from "./CogoReport";
import { InverseTab, type NamedPoint } from "./InverseTab";
import { PointsPanel, type ComputedPoint } from "./PointsPanel";
import { TraverseTab } from "./TraverseTab";
import { plural } from "./fmt";

type Tab = "traverse" | "inverse";
const TABS: { id: Tab; text: string }[] = [
  { id: "traverse", text: "Traverse" },
  { id: "inverse", text: "Inverse" },
];

/** A message about what just replaced the job, with the job it replaced so it can come back. */
type Replaced = { text: string; previous?: Job };

export function Cogo() {
  const [job, setJob] = useState<Job>(emptyJob);
  const [loaded, setLoaded] = useState(false);
  const [replaced, setReplaced] = useState<Replaced | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [tab, setTab] = useState<Tab>("traverse");

  // Points handed over by the checker or map mode come first (read once); otherwise the saved job.
  useEffect(() => {
    const saved = parseJob(localStorage.getItem(JOB_KEY));
    let imp: CogoImport | null = null;
    try { imp = JSON.parse(sessionStorage.getItem(COGO_IMPORT_KEY) ?? "null") as CogoImport | null; } catch { imp = null; }
    sessionStorage.removeItem(COGO_IMPORT_KEY);
    if (imp && Array.isArray(imp.points) && imp.points.length) {
      const j = jobFromImport(imp);
      setJob(j);
      const cut = imp.points.length > MAX_COGO_IMPORT ? ` Only the first ${MAX_COGO_IMPORT} were taken.` : "";
      setReplaced({ text: `${plural(j.points.length, "point")} from ${imp.source}.${imp.note ? ` ${imp.note}` : ""}${cut}`, previous: saved?.points.length ? saved : undefined });
      setTab("inverse");
    } else if (saved) setJob(saved);
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded) localStorage.setItem(JOB_KEY, JSON.stringify(job));
  }, [job, loaded]);

  const update = (patch: Partial<Job>) => setJob((j) => ({ ...j, ...patch }));
  const setLabel = (patch: Partial<CogoLabel>) => setJob((j) => ({ ...j, label: { ...j.label, ...patch } }));
  const replace = (next: Job, text: string) => {
    setReplaced({ text, previous: job.points.length || job.traverse.legs.some((l) => l.dir || l.dist) ? job : undefined });
    setNotes([]);
    setJob(next);
  };

  // The geoid grid (about 1.2 MB) loads only for CGVD2013 heights.
  const [geoid, setGeoid] = useState<GeoidGrid | undefined>();
  const [geoidState, setGeoidState] = useState<"idle" | "loading" | "failed">("idle");
  const wantsGeoid = job.label.heights === "CGVD2013";
  useEffect(() => {
    if (!wantsGeoid || geoid || geoidState !== "idle") return;
    setGeoidState("loading");
    loadGeoid()
      .then((g) => { setGeoid(g); setGeoidState("idle"); })
      .catch(() => setGeoidState("failed"));
  }, [wantsGeoid, geoid, geoidState]);

  const crs = crsOf(job.label);
  const pts = useMemo(() => resolvePoints(job, geoid), [job, geoid]);
  const trav = useMemo(() => computeTraverse({ job, pts, crs, geoid, geoidState }), [job, pts, crs, geoid, geoidState]);
  const blocked = groundBlocked(job.label, geoid, geoidState);
  const needsGround = job.label.distKind === "ground" || job.traverse.legs.some((l) => l.distKind === "ground");
  const start = pts.byName.get(job.traverse.start.trim());
  const nh = newPointHeight(job.label, start, geoid);

  // Computed points: every station but the start and the closing point, adjusted when the traverse is.
  const computed: (ComputedPoint & { h?: number })[] = useMemo(() => {
    const last = trav.closing ? trav.stations.length - 1 : trav.stations.length;
    return trav.stations.slice(1, last).map((s, j) => ({
      name: s.name,
      en: trav.adjusted?.[j + 1] ?? s.en,
      h: s.h,
      clash: pts.byName.has(s.name),
    }));
  }, [trav, pts]);

  const named: NamedPoint[] = [
    ...pts.list.map((p) => ({ name: p.name, en: p.en, hTyped: p.hTyped, h: p.h, N: p.N, computed: false })),
    ...computed.filter((c) => !c.clash).map((c) => ({ name: c.name, en: c.en, h: c.h, computed: true })),
  ];
  const heightOf = (name: string) => {
    const p = pts.byName.get(name);
    return p ? { name, hTyped: p.hTyped, h: p.h, N: p.N } : { name };
  };
  const out: OutPoint[] = [
    ...pts.list.map((p) => ({ name: p.name, code: p.code, en: p.en, hTyped: p.hTyped, computed: false })),
    ...computed.filter((c) => !c.clash).map((c) => ({ name: c.name, code: "", en: c.en, computed: true })),
  ];

  // The plot: known points as squares, computed ones as circles, legs as lines and arcs.
  const stationEN = (i: number) => trav.adjusted?.[i] ?? trav.stations[i]?.en;
  const plotPoints: PlotPoint[] = [
    ...pts.list.map((p) => ({ id: p.name, x: p.en[0], y: p.en[1] })),
    ...computed.filter((c) => !c.clash).map((c) => ({ id: c.name, x: c.en[0], y: c.en[1], computed: true })),
  ];
  const plotLines: PlotLine[] = trav.legs.map((l, i) => ({
    a: stationEN(i) ?? l.start,
    b: stationEN(i + 1) ?? l.end,
    curve: l.curve && { radius: l.curve.radius, side: l.curve.side, large: l.curve.delta > 180 },
  }));
  const showArrow = !trav.adjusted && trav.closing && trav.linear && trav.linear.length >= 0.0005;

  const download = () => {
    const date = new Date().toISOString().slice(0, 10);
    downloadText(`cogo-${date}.csv`, cogoCsv(job, out, date), "text/csv");
  };
  const toMap = () => {
    const imp = toMapImport(job, out);
    if (!imp) return;
    sessionStorage.setItem(IMPORT_KEY, JSON.stringify({ ...imp, points: imp.points.slice(0, MAX_IMPORT) }));
    location.assign("/map/");
  };
  const mapBlocked = !crs
    ? job.label.projection === "local" ? "A local grid can't be placed on the map." : "Set the projection in the label to open the points in map mode."
    : !out.length ? "No points yet." : undefined;

  const onTabKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const t = TABS[(next + TABS.length) % TABS.length];
    setTab(t.id);
    document.getElementById(`tab-${t.id}`)?.focus();
  };

  useShortcuts([
    { keys: "mod+s", label: "Download the CSV", group: "COGO", when: out.length > 0, run: download },
    { keys: "mod+p", label: "Print the report", group: "COGO" },
    { keys: "Enter", label: "Add a row, from the last cell of a table", group: "COGO" },
  ]);

  const warnings = [footMismatch(job.label.coordUnits, job.label.distUnits), ...pts.warnings].filter(Boolean) as string[];
  const k = TO_M[job.label.coordUnits];

  return (
    <>
      <header className="pagehead no-print">
        <div className="band">
          <h1>COGO check</h1>
          <p className="lede">
            Inverse between points and run a traverse on a real projection: ground, ellipsoid and grid, with every reduction shown.
            For checking a computation, not for producing a survey record.
          </p>
          <p className="note privacy">Your points stay in this browser. Nothing is uploaded; the job is saved in this browser only.</p>
        </div>
      </header>
      <main className="band cogo no-print">
        <div className="cogo-bar">
          <div>
            <label htmlFor="cogo-sample">Load a sample</label>
            <select
              id="cogo-sample"
              value=""
              onChange={(e) => {
                const s = COGO_SAMPLES.find((x) => x.id === e.target.value);
                if (!s) return;
                replace(s.make(), `Loaded the sample: ${s.title}. ${s.description}`);
                setTab("traverse");
              }}
            >
              <option value="">Choose a sample…</option>
              {COGO_SAMPLES.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </div>
          <div className="btns">
            <button onClick={download} disabled={!out.length}>Download CSV</button>
            <button onClick={toMap} disabled={!!mapBlocked} aria-describedby={mapBlocked ? "cogo-map-note" : undefined}>Open in map mode</button>
            <button onClick={() => window.print()}>Print report</button>
            <button onClick={() => replace(emptyJob(), "Started a new job.")}>Clear job</button>
          </div>
        </div>
        {mapBlocked && out.length > 0 && <p id="cogo-map-note" className="note">{mapBlocked}</p>}
        {replaced && (
          <div className="status" role="status">
            <span>
              {replaced.text}{" "}
              {replaced.previous && (
                <button className="link" onClick={() => { setJob(replaced.previous!); setReplaced(null); }}>Restore the previous job</button>
              )}
            </span>
            <button className="link cogo-dismiss" aria-label="Dismiss" onClick={() => setReplaced(null)}>×</button>
          </div>
        )}
        {notes.map((n) => <p key={n} className="note warn">{n}</p>)}
        {warnings.map((w) => (
          <div key={w} className="status warning" role="status"><span className="dot meh" aria-hidden="true" /><span>{w}</span></div>
        ))}

        <div className="workspace">
          <div className="cogo-left">
            <section className="panel" aria-labelledby="cogo-label-h">
              <h2 id="cogo-label-h">Label</h2>
              <div className="panel-body">
                <CogoLabelForm label={job.label} onChange={setLabel} newHeight={nh} groundNeeded={needsGround ? blocked : undefined} />
              </div>
            </section>
            <section className="panel" aria-labelledby="cogo-points-h">
              <h2 id="cogo-points-h">Points</h2>
              <div className="panel-body">
                <PointsPanel
                  label={job.label}
                  points={job.points}
                  resolved={pts}
                  computed={computed}
                  adjusted={!!trav.adjusted}
                  onChange={(points) => update({ points })}
                  onPasted={(points, label, n) => {
                    setJob((j) => {
                      const blank = j.points.every((p) => !p.name.trim() && !p.e.trim() && !p.n.trim());
                      const merged = blank ? points : [...j.points, ...points];
                      const names = merged.map((p) => p.name);
                      const inverse = j.inverse.from || names.length < 2 ? j.inverse : { from: names[0], to: names[1] };
                      return { ...j, points: merged, inverse, label: { ...j.label, ...label, ...(label.coordUnits ? { distUnits: label.coordUnits } : {}) } };
                    });
                    setNotes([`Added ${plural(points.length, "point")}.`, ...n]);
                  }}
                  onCopy={(c) => update({
                    points: [...job.points, { id: newId("p"), name: pts.byName.has(c.name) ? `${c.name}'` : c.name, code: "", e: (c.en[0] / k).toFixed(3), n: (c.en[1] / k).toFixed(3), h: "" }],
                  })}
                />
              </div>
            </section>
          </div>

          <div>
            <div className="tabs" role="tablist" aria-label="Computations" onKeyDown={onTabKey}>
              {TABS.map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-controls={`panel-${t.id}`}
                  aria-selected={tab === t.id}
                  tabIndex={tab === t.id ? 0 : -1}
                  onClick={() => setTab(t.id)}
                >
                  {t.text}
                </button>
              ))}
            </div>
            <div className="tabpanel" role="tabpanel" id="panel-traverse" aria-labelledby="tab-traverse" hidden={tab !== "traverse"}>
              <TraverseTab
                label={job.label}
                spec={job.traverse}
                known={pts.list.map((p) => p.name)}
                result={trav}
                crs={crs}
                heightOf={heightOf}
                onChange={(traverse) => update({ traverse })}
              />
            </div>
            <div className="tabpanel" role="tabpanel" id="panel-inverse" aria-labelledby="tab-inverse" hidden={tab !== "inverse"}>
              <InverseTab
                label={job.label}
                crs={crs}
                points={named}
                from={job.inverse.from}
                to={job.inverse.to}
                onChange={(from, to) => update({ inverse: { from, to } })}
                groundBlocked={blocked}
              />
            </div>

            {plotPoints.length > 0 && (
              <section className="panel cogo-plot" aria-labelledby="cogo-plot-h">
                <h2 id="cogo-plot-h">Plot</h2>
                <LocalPlot
                  points={plotPoints}
                  lines={plotLines}
                  arrow={showArrow ? { at: trav.closing!.known, dE: trav.linear!.dE, dN: trav.linear!.dN } : undefined}
                  labels
                  ariaLabel={`Plot of ${plural(pts.list.length, "known point")}${computed.length ? ` and ${computed.length} computed` : ""} on the grid${trav.legs.length ? `, with ${plural(trav.legs.length, "traverse leg")}` : ""}`}
                  caption={
                    <>
                      <span className="lg-key"><span className="lp-key known" aria-hidden="true" /> Known</span>
                      <span className="lg-key"><span className="lp-key computed" aria-hidden="true" /> Computed{trav.adjusted ? " (adjusted)" : ""}</span>
                      {showArrow && <span className="lg-key">The arrow is the misclosure, enlarged so it can be seen.</span>}
                      <span className="note">Drawn on the grid, north up.</span>
                    </>
                  }
                />
              </section>
            )}
          </div>
        </div>
      </main>
      <CogoReport job={job} crs={crs} points={out} result={trav} named={named} />
    </>
  );
}
