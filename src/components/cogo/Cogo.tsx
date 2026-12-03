"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { LocalPlot, type PlotLine, type PlotPoint } from "@/components/checker/LocalPlot";
import { browserStorage, transferPoints } from "@/lib/browser-storage";
import { downloadText } from "@/lib/download";
import { useShortcuts } from "@/components/Shortcuts";
import { loadGeoid, type GeoidGrid } from "@/lib/geo/geoid";
import { IMPORT_KEY, MAX_IMPORT } from "@/lib/mapmode/features";
import { crsOf, emptyJob, groundBlocked, JOB_KEY, newId, newPointHeight, parseJob, resolvePoints, type CogoLabel, type Job, type KnownPoint } from "@/lib/cogo/job";
import { COGO_IMPORT_KEY, cogoCsv, jobFromImport, MAX_COGO_IMPORT, toMapImport, type CogoImport, type OutPoint } from "@/lib/cogo/output";
import { COGO_SAMPLES } from "@/lib/cogo/samples";
import { computeTraverse } from "@/lib/cogo/traverse";
import { footMismatch, TO_M } from "@/lib/cogo/units";
import { useSlidingTabs } from "@/components/SlidingTabs";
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
  const [transferError, setTransferError] = useState("");
  const [saveFailed, setSaveFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [replaced, setReplaced] = useState<Replaced | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [tab, setTab] = useState<Tab>("traverse");

  const initialized = useRef(false);
  const [jobRevision, setJobRevision] = useState(0);
  const tabsRef = useSlidingTabs<HTMLDivElement>("[aria-selected=true]", `${tab}:${jobRevision}`);

  // Points handed over by the checker or map mode come first (read once); otherwise the saved job.
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const saved = parseJob(browserStorage.get(JOB_KEY));
    let imp: CogoImport | null = null;
    try { imp = JSON.parse(sessionStorage.getItem(COGO_IMPORT_KEY) ?? "null") as CogoImport | null; } catch { imp = null; }
    try { sessionStorage.removeItem(COGO_IMPORT_KEY); } catch { /* storage unavailable */ }
    if (imp && Array.isArray(imp.points) && imp.points.length) {
      const j = jobFromImport(imp);
      setJob(j);
      const cut = (imp.total ?? imp.points.length) > MAX_COGO_IMPORT ? ` Only the first ${MAX_COGO_IMPORT} were taken.` : "";
      setReplaced({ text: `${plural(j.points.length, "point")} from ${imp.source}.${imp.note ? ` ${imp.note}` : ""}${cut}`, previous: saved });
      setTab("inverse");
    } else if (saved) setJob(saved);
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded) setSaveFailed(!browserStorage.set(JOB_KEY, JSON.stringify(job)));
  }, [job, loaded]);

  const update = (patch: Partial<Job>) => setJob((j) => ({ ...j, ...patch }));
  const setLabel = (patch: Partial<CogoLabel>) => setJob((j) => ({ ...j, label: { ...j.label, ...patch } }));
  const replace = (next: Job, text: string) => {
    setReplaced({ text, previous: job });
    setNotes([]);
    setJob(next);
    setJobRevision((v) => v + 1);
  };

  const pastePoints = (points: KnownPoint[], label: Partial<CogoLabel>, notes: string[]) => {
    const hasPoints = job.points.some((p) => [p.name, p.e, p.n, p.h, p.code].some((v) => v.trim()));
    const hasLegs = job.traverse.legs.some((l) => l.dir || l.dist || l.to || l.curve);
    const inUse = hasPoints || hasLegs;
    if (inUse) {
      const fields = { projection: "projection", frame: "reference frame", epoch: "epoch", coordUnits: "coordinate units", heights: "height reference" } as const;
      for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
        const saved = job.label[key], incoming = label[key];
        if (!saved || !incoming || saved === incoming) continue;
        if (key === "epoch" && Number(saved) === Number(incoming)) continue;
        return `Check the ${fields[key]} before adding points. The pasted text gives ${incoming} and the job label gives ${saved}. Use a separate job if both labels are correct.`;
      }
    }
    const merged = hasPoints ? [...job.points, ...points] : points;
    const inverse = job.inverse.from || merged.length < 2 ? job.inverse : { from: merged[0].name, to: merged[1].name };
    const distUnits = !inUse && job.label.distUnits === job.label.coordUnits ? label.coordUnits ?? job.label.distUnits : job.label.distUnits;
    update({ points: merged, inverse, label: { ...job.label, ...label, distUnits } });
    setNotes([`Added ${plural(points.length, "point")}.`, ...notes]);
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
  // Something typed for the label to apply to: a leg's direction or distance, or an inverse between two points.
  const observed = job.traverse.legs.some((l) => l.dir.trim() || l.dist.trim()) || !!(job.inverse.from && job.inverse.to);
  const needsGround = job.label.distKind === "ground" || job.traverse.legs.some((l) => l.distKind === "ground");
  const start = pts.byName.get(job.traverse.start.trim());
  const nh = newPointHeight(job.label, start, geoid);

  // Computed points: every station but the start and the closing point, adjusted when the traverse is.
  const computed: (ComputedPoint & { h?: number })[] = useMemo(() => {
    const last = trav.closing ? trav.stations.length - 1 : trav.stations.length;
    // A known point of the same name wins. It is the station's own copy while it still matches to the 3 decimals
    // "Copy as known" writes; once a leg changes and the station moves, the two differ and that's worth a warning.
    const tol = 0.0005 * TO_M[job.label.coordUnits] + 1e-9;
    return trav.stations.slice(1, last).map((s, j) => {
      const en = trav.adjusted?.[j + 1] ?? s.en;
      const known = pts.byName.get(s.name);
      const same = known && Math.abs(known.en[0] - en[0]) <= tol && Math.abs(known.en[1] - en[1]) <= tol;
      return { name: s.name, en, h: s.h, clash: known ? (same ? "copied" : "differs") : undefined };
    });
  }, [trav, pts, job.label.coordUnits]);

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
    transferPoints(IMPORT_KEY, JSON.stringify({ ...imp, points: imp.points.slice(0, MAX_IMPORT) }), "/map/", setTransferError);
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
        <div className="band cogo-head">
          <div>
            <h1>COGO check</h1>
            <p className="lede">Check a traverse or calculate an inverse between two points on a Canadian projection.</p>
            <p className="note privacy">Jobs stay in this browser. Results are for checking survey computations.</p>
          </div>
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
        </div>
      </header>
      <main className="band cogo no-print">
        <div className="cogo-bar">
          <nav className="cogo-jump" aria-label="COGO sections">
            <a href="#cogo-points-h">Points</a>
            <a href="#cogo-compute">Computation</a>
            <a href="#cogo-label-h">Job label</a>
            {plotPoints.length > 0 && <a href="#cogo-plot-h">Plot</a>}
          </nav>
          <div className="btns">
            <button onClick={download} disabled={!out.length}>Download CSV</button>
            <button onClick={toMap} disabled={!!mapBlocked} aria-describedby={mapBlocked && out.length > 0 ? "cogo-map-note" : undefined}>Open in map mode</button>
            <button onClick={() => window.print()}>Print report</button>
            <button onClick={() => replace(emptyJob(), "Started a new job.")}>Clear job</button>
          </div>
        </div>
        {mapBlocked && out.length > 0 && <p id="cogo-map-note" className="note">{mapBlocked}</p>}
        {transferError && <p role="alert" className="note warn">{transferError}</p>}
        {saveFailed && <p role="alert" className="note warn">The browser couldn’t save this job. Download the points and print the report before closing the tab.</p>}
        {replaced && (
          <div className="status" role="status">
            <span>
              {replaced.text}{" "}
              {replaced.previous && (
                <button className="link" onClick={() => { setJob(replaced.previous!); setJobRevision((v) => v + 1); setNotes([]); setReplaced(null); }}>Restore the previous job</button>
              )}
            </span>
            <button className="link cogo-dismiss" aria-label="Dismiss" onClick={() => setReplaced(null)}>×</button>
          </div>
        )}
        {notes.map((n) => <p key={n} className="note warn">{n}</p>)}
        {warnings.map((w) => (
          <div key={w} className="status warning" role="status"><span className="dot meh" aria-hidden="true" /><span>{w}</span></div>
        ))}

        <div className="cogo-workspace" key={jobRevision}>
          <div className="cogo-work">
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
                  onPasted={pastePoints}
                  onCopy={(c) => update({
                    points: [...job.points, { id: newId("p"), name: pts.byName.has(c.name) ? `${c.name}'` : c.name, code: "", e: (c.en[0] / k).toFixed(3), n: (c.en[1] / k).toFixed(3), h: "" }],
                  })}
                />
              </div>
            </section>
            <div id="cogo-compute" ref={tabsRef} className="tabs" role="tablist" aria-label="Computations" onKeyDown={onTabKey}>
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

          </div>
          <div className="cogo-reference">
            <section className="panel" aria-labelledby="cogo-label-h">
              <h2 id="cogo-label-h">Job label</h2>
              <div className="panel-body">
                <CogoLabelForm label={job.label} onChange={setLabel} newHeight={nh} groundNeeded={needsGround ? blocked : undefined} urgent={observed} />
              </div>
            </section>
            {plotPoints.length > 0 && (
              <section className="panel cogo-plot" aria-labelledby="cogo-plot-h">
                <h2 id="cogo-plot-h">Plot</h2>
                <LocalPlot
                  points={plotPoints}
                  lines={plotLines}
                  arrow={showArrow ? { at: trav.closing!.known, dE: trav.linear!.dE, dN: trav.linear!.dN } : undefined}
                  labels
                  ariaLabel={`Plot of ${plural(pts.list.length, "known point")}${computed.length ? ` and ${computed.length} computed` : ""} on the grid${trav.legs.length ? `, with ${plural(trav.legs.length, "traverse leg")}` : ""}`}
                  caption={(times) => (
                    <>
                      <span className="lg-key"><span className="lp-key known" aria-hidden="true" /> Known</span>
                      <span className="lg-key"><span className="lp-key computed" aria-hidden="true" /> Computed{trav.adjusted ? " (adjusted)" : ""}</span>
                      {showArrow && <span>The red arrow shows the misclosure{times > 1 ? `, drawn ${times.toLocaleString()} times its size` : ""}.</span>}
                      <span className="note">Drawn on the grid, north up.</span>
                    </>
                  )}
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
