"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { analyze, check, type Analysis } from "@/lib/checker/check";
import { setField } from "@/lib/checker/label";
import { CLEAN, SAMPLES } from "@/lib/checker/samples";
import { applyFix, swapKinds } from "@/lib/checker/fix";
import type { ColumnKind, Finding, LabelKey } from "@/lib/checker/types";
import { LabelForm, questionsFor, type Asked } from "./LabelForm";
import { LocalPlot } from "./LocalPlot";
import { WhatIf } from "./WhatIf";
import { RowTable } from "./RowTable";
import { readAs } from "@/lib/checker/readings";
import { getCrs } from "@/lib/geo/crs";
import { loadGeoid, type GeoidGrid } from "@/lib/geo/geoid";
import { Report } from "./Report";
import { ExportPanel } from "./ExportPanel";

const MapView = dynamic(() => import("@/components/map/MapView"), {
  ssr: false,
  loading: () => <div className="map map-loading">Loading map…</div>,
});

const KINDS: { value: ColumnKind; text: string }[] = [
  { value: "id", text: "Point id" }, { value: "northing", text: "Northing" }, { value: "easting", text: "Easting" },
  { value: "lat", text: "Latitude" }, { value: "lon", text: "Longitude" },
  { value: "height-ellipsoidal", text: "Ellipsoidal height (h)" }, { value: "height-orthometric", text: "Orthometric height (H)" },
  { value: "height-unknown", text: "Height, kind unknown" }, { value: "code", text: "Description" }, { value: "unknown", text: "Ignore" },
];

type Tab = "findings" | "rows" | "whatif" | "download";
const PREVIEW_ROWS = 3;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function Checker() {
  const [text, setText] = useState("");
  const [filename, setFilename] = useState("");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [focus, setFocus] = useState<number[] | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [sampleId, setSampleId] = useState("");
  const [tiles, setTiles] = useState(false);
  const [asked, setAsked] = useState<Asked>({ frame: false, heightRef: false });
  const [editText, setEditText] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [tab, setTab] = useState<Tab>("findings");
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = (t: string, name: string, sample = "") => {
    setSampleId(sample);
    setText(t);
    setFilename(name);
    setFocus(null);
    setPreview(null);
    const a = t.trim() ? analyze(t, name) : null;
    setAnalysis(a);
    if (a) setAsked(questionsFor(a.label, a.columns));
  };
  const openFile = async (f: File | undefined) => {
    if (!f) return;
    load(await f.text(), f.name);
    setEditText(false);
    setRenaming(false);
    setTab("findings");
  };

  // The geoid grid (about 1.2 MB) loads only for files with heights.
  const [geoid, setGeoid] = useState<GeoidGrid | null>(null);
  const [geoidState, setGeoidState] = useState<"idle" | "loading" | "failed">("idle");
  const wantsGeoid = !!analysis?.columns.some((c) => c.kind.startsWith("height"));
  useEffect(() => {
    if (!wantsGeoid || geoid || geoidState !== "idle") return;
    setGeoidState("loading");
    loadGeoid()
      .then((g) => { setGeoid(g); setGeoidState("idle"); })
      .catch(() => setGeoidState("failed"));
  }, [wantsGeoid, geoid, geoidState]);

  const result = useMemo(() => (analysis ? check(analysis, { geoid: geoid ?? undefined }) : null), [analysis, geoid]);
  // A "what if" projection preview is drawn like a likely fix: hollow points with lines from where they landed.
  const mapFindings = useMemo(() => {
    if (!result) return [];
    const crs = getCrs(preview ?? undefined);
    const read = analysis && result && crs ? readAs({ ...analysis, points: result.points }, crs) : undefined;
    return read ? [...result.findings, { rule: "what-if", severity: "info" as const, message: "", likelyFix: read }] : result.findings;
  }, [analysis, result, preview]);

  const onLabel = (k: LabelKey, v: string) => {
    setAnalysis((a) => (a ? { ...a, label: setField(a.label, k, v) } : a));
    setPreview(null);
  };
  const onKind = (i: number, kind: ColumnKind) =>
    analysis &&
    setAnalysis({
      ...analysis,
      columns: analysis.columns.map((c) => (c.index === i ? { ...c, kind, confidence: 1, evidence: "set by you" } : c)),
    });

  const swapNE = () => analysis && setAnalysis({ ...analysis, columns: swapKinds(analysis.columns, "northing", "easting") });

  const onApply = (f: Finding) => {
    if (!analysis || !f.apply) return;
    setAnalysis(applyFix(analysis, f));
    setFocus(null);
  };
  // An assumed local grid can't go on the map, so draw it on its own grid instead.
  const showLocal = !!result?.findings.some((f) => f.rule === "R12") && !result.points.some((p) => p.lonLat);
  const columnName = (i: number) => (analysis?.dataset.headers?.[i] ? `"${analysis.dataset.headers[i]}"` : `column ${i + 1}`);
  const hasNE = !!analysis?.columns.some((c) => c.kind === "northing") && !!analysis?.columns.some((c) => c.kind === "easting");

  const describe = (row: number) => {
    if (!analysis || !result) return [];
    const r = analysis.dataset.rows[row];
    const p = result.points[row];
    const rules = result.findings.filter((f) => f.rows?.includes(row)).map((f) => f.rule);
    return [
      `Point ${p.id ?? row + 1}${p.code ? ` (${p.code})` : ""}, line ${analysis.dataset.lines[row]}`,
      `In the file: ${r.join(", ")}`,
      p.lonLat ? `Plotted at ${p.lonLat[1].toFixed(6)}, ${p.lonLat[0].toFixed(6)}` : "Not plotted",
      rules.length ? `Flagged by ${rules.join(", ")}` : "No findings",
    ];
  };

  const TABS: { id: Tab; text: string }[] = [
    { id: "findings", text: `Findings (${result?.findings.length ?? 0})` },
    { id: "rows", text: `Rows (${analysis?.dataset.rows.length ?? 0})` },
    { id: "whatif", text: "What if" },
    { id: "download", text: "Download" },
  ];
  const onTabKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.id === tab);
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const t = TABS[(next + TABS.length) % TABS.length].id;
    setTab(t);
    document.getElementById(`tab-${t}`)?.focus();
  };
  const sampleSelect = (text: string) => (
    <div className="samples">
      <label htmlFor="sample">{text}</label>
      <select
        id="sample"
        value={sampleId}
        onChange={(e) => {
          const smp = SAMPLES.find((x) => x.id === e.target.value);
          if (smp) { load(smp.text, smp.filename, smp.id); setEditText(false); setRenaming(false); setTab("findings"); }
        }}
      >
        <option value="">Choose a synthetic file…</option>
        <optgroup label="Files with a problem">
          {SAMPLES.filter((x) => !CLEAN.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
        </optgroup>
        <optgroup label="Clean files">
          {SAMPLES.filter((x) => CLEAN.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
        </optgroup>
      </select>
      <span className="note">All samples are made up; no real survey data.</span>
    </div>
  );
  const counts = result ? (["error", "warning", "info"] as const).map((sv) => result.findings.filter((f) => f.severity === sv).length) : [0, 0, 0];
  const worst = counts[0] ? "error" : counts[1] ? "warning" : "";
  const plottedCount = result?.points.filter((p) => p.lonLat).length ?? 0;

  return (
    <>
      <header className="pagehead">
        <div className="band">
          <h1>Coordinate file checker</h1>
          <p className="lede">
            Paste a coordinate file or open one. The checker reads what the file says about itself, lets you fill in the rest,
            plots the points and flags what doesn&apos;t add up.
          </p>
          <p className="note privacy">
            Your file stays in this browser tab. Nothing is uploaded, and the map makes no requests beyond this site unless you turn on the street map background.
          </p>
        </div>
      </header>
      <main className="band checker">
        <input
          ref={fileInput}
          type="file"
          hidden
          aria-label="Open a file"
          accept=".csv,.txt,.xyz,.pnezd,.penzd,text/plain,text/csv"
          onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ""; }}
        />
        <section className="panel input" aria-labelledby="input-h">
          <h2 id="input-h">Input file</h2>
          <div className="panel-body">
            {!text.trim() && !editText ? (
              <>
                <div
                  className={`dropzone${dragOver ? " over" : ""}`}
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => { e.preventDefault(); setDragOver(false); void openFile(e.dataTransfer.files?.[0]); }}
                >
                  <p className="big">Drop a coordinate file here</p>
                  <p className="note">CSV or text, with or without a header row. For example: point, northing, easting, height, description, or latitude and longitude.</p>
                  <p className="btns">
                    <button className="primary" onClick={() => fileInput.current?.click()}>Open a file</button>
                    <button onClick={() => setEditText(true)}>Paste text</button>
                  </p>
                </div>
                {sampleSelect("Or try a sample")}
              </>
            ) : (
              <>
                <div className="filebar">
                  <div className="fileline">
                    {renaming ? (
                      <form className="fileline" onSubmit={(e) => { e.preventDefault(); setRenaming(false); }}>
                        <label htmlFor="file-name">File name</label>
                        <input id="file-name" type="text" value={filename} autoFocus onChange={(e) => load(text, e.target.value, sampleId)} />
                        <button type="submit" className="primary">Done</button>
                      </form>
                    ) : (
                      <>
                        <span className="fname">{filename || "Pasted text"}</span>
                        <button className="link" aria-label={filename ? "Rename the file" : "Name the file"} onClick={() => setRenaming(true)}>{filename ? "Rename" : "Add a name"}</button>
                      </>
                    )}
                    <span className="note">
                      {analysis ? `${plural(analysis.dataset.rows.length, "row")}, ${plural(analysis.columns.length, "column")}. ` : ""}
                      The name is read for label hints and used for the download.
                    </span>
                  </div>
                  <div className="btns">
                    <button onClick={() => fileInput.current?.click()}>Open another file</button>
                    <button aria-expanded={editText} aria-controls="file-text" onClick={() => setEditText((v) => !v)}>{editText ? "Hide the text" : "Edit the text"}</button>
                  </div>
                </div>
                {editText && (
                  <div className="io">
                    <label htmlFor="file-text">File contents</label>
                    <textarea
                      id="file-text"
                      value={text}
                      spellCheck={false}
                      rows={8}
                      placeholder={"1,5091234.123,681234.567,12.300,IP\n2,5091240.001,681250.112,12.950,CP"}
                      onChange={(e) => load(e.target.value, filename)}
                    />
                  </div>
                )}
                {sampleSelect("Sample")}
              </>
            )}

            {analysis && result && (
              <section className="columns" aria-label="Columns">
                <p className="note">
                  {analysis.dataset.headers
                    ? "Read from the header row."
                    : hasNE
                      ? "No header row, so P, N, E, Z, D order is assumed. Many exports use P, E, N, Z, D instead."
                      : "No header row, so the columns are guessed from their values."}{" "}
                  Change any column heading that is wrong.
                </p>
                <div className="colwrap">
                  <table className="coltable">
                    <thead>
                      <tr>
                        {analysis.columns.map((c) => {
                          const head = analysis.dataset.headers?.[c.index];
                          return (
                            <th scope="col" key={c.index} title={c.evidence}>
                              {head && <span className="note">{head}</span>}
                              <select aria-label={`${head ? `"${head}"` : `Column ${c.index + 1}`} holds`} value={c.kind} onChange={(e) => onKind(c.index, e.target.value as ColumnKind)}>
                                {KINDS.map((k) => <option key={k.value} value={k.value}>{k.text}</option>)}
                              </select>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {analysis.dataset.rows.slice(0, PREVIEW_ROWS).map((r, i) => (
                        <tr key={i}>{analysis.columns.map((c) => <td key={c.index}>{r[c.index] ?? ""}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="colfoot">
                  <span className="note">
                    Showing the first {Math.min(PREVIEW_ROWS, analysis.dataset.rows.length)} of {plural(analysis.dataset.rows.length, "row")}.
                  </span>
                  {hasNE && <button onClick={swapNE}>Swap northing and easting</button>}
                </div>
              </section>
            )}
          </div>
        </section>

        {analysis && result && (
          <>
            <div className={`status ${worst}`} role="status">
              {worst && <span className={`dot ${worst === "error" ? "bad" : "meh"}`} aria-hidden="true" />}
              <span>
                <strong>
                  {result.findings.length
                    ? `${[counts[0] && plural(counts[0], "error"), counts[1] && plural(counts[1], "warning"), counts[2] && plural(counts[2], "note")].filter(Boolean).join(", ")}.`
                    : "No problems found."}
                </strong>{" "}
                {plural(result.points.length, "point")}, {plottedCount} on the map.
                {focus && <> <button className="link" onClick={() => setFocus(null)}>Show all points</button></>}
              </span>
            </div>

            <div className="workspace">
              <section className="panel" aria-labelledby="label-h">
                <h2 id="label-h">Label</h2>
                <div className="panel-body">
                  <LabelForm label={analysis.label} columns={analysis.columns} asked={asked} columnName={columnName} onChange={onLabel} />
                </div>
              </section>
              <div>
                <figure className="panel mapfig" aria-labelledby="map-h">
                  <h2 id="map-h" className="panel-title">Map</h2>
                  {showLocal ? (
                    <LocalPlot points={result.points} />
                  ) : (
                    <>
                      <MapView points={result.points} findings={mapFindings} focusRows={focus} tiles={tiles} describe={describe} />
                      <figcaption>
                        <span className="lg-key"><span className="dot ok" /> No findings</span>
                        <span className="lg-key"><span className="dot meh" /> Warning</span>
                        <span className="lg-key"><span className="dot bad" /> Error</span>
                        <span className="lg-key"><span className="dot ghost" /> Likely position or preview</span>
                        <label className="inline tiles">
                          <input type="checkbox" checked={tiles} onChange={(e) => setTiles(e.target.checked)} /> Street map background
                          (OpenStreetMap). When on, the tile server sees which area you view, but never your file.
                        </label>
                      </figcaption>
                    </>
                  )}
                </figure>

                <div className="tabs" role="tablist" aria-label="Result sections" onKeyDown={onTabKey}>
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
                {TABS.map((t) => (
                  <div key={t.id} className="tabpanel" role="tabpanel" id={`panel-${t.id}`} aria-labelledby={`tab-${t.id}`} hidden={tab !== t.id}>
                    {t.id === "findings" && <Report result={result} onFocus={setFocus} onApply={onApply} columnName={columnName} />}
                    {t.id === "rows" && <RowTable analysis={analysis} result={result} focused={focus} onFocus={setFocus} />}
                    {t.id === "whatif" && (
                      <WhatIf
                        input={{ ...analysis, points: result.points, geoid: geoid ?? undefined }}
                        result={result}
                        preview={preview}
                        onPreview={(id) => { setPreview(id); setFocus(null); }}
                        onAccept={(id) => onLabel("projection", id)}
                      />
                    )}
                    {t.id === "download" && <ExportPanel analysis={analysis} result={result} geoid={geoid ?? undefined} filename={filename} />}
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </main>
    </>
  );
}
