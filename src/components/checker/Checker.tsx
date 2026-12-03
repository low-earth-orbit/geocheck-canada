"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { analyze, check, type Analysis } from "@/lib/checker/check";
import { extractLabel, setField } from "@/lib/checker/label";
import { CLEAN, SAMPLES } from "@/lib/checker/samples";
import { applyFix, swapKinds } from "@/lib/checker/fix";
import type { ColumnKind, Finding, Label, LabelKey, Point } from "@/lib/checker/types";
import { LabelForm } from "./LabelForm";
import { useSlidingTabs } from "@/components/SlidingTabs";
import { PanelResizer } from "@/components/PanelResizer";
import { LocalPlot } from "./LocalPlot";
import { WhatIf } from "./WhatIf";
import { PointsTable } from "./PointsTable";
import { readAs } from "@/lib/checker/readings";
import { getCrs } from "@/lib/geo/crs";
import { loadGeoid, type GeoidGrid } from "@/lib/geo/geoid";
import { Report, type Quick } from "./Report";
import { DEFAULT_CHOICES, ExportPanel, prepareExport, type ExportChoices } from "./ExportPanel";
import { useShortcuts } from "@/components/Shortcuts";
import { copyText, useContextMenu, type MenuItem } from "@/components/ContextMenu";

const MapView = dynamic(() => import("@/components/map/MapView"), {
  ssr: false,
  loading: () => <div className="map map-loading">Loading map…</div>,
});

type View = "label" | "download";
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
// Stable empties, so the map doesn't refit on every render before a file is open.
const NO_POINTS: Point[] = [];
const NO_FINDINGS: Finding[] = [];
const HEIGHT_SHORT: Record<string, string> = { ellipsoidal: "ellipsoidal heights (h)", CGVD2013: "CGVD2013 heights", CGVD28: "CGVD28 heights" };
const FOOT_LABEL: Record<string, string> = { ft: "international feet", "US survey ft": "US survey feet", feet: "feet (type unspecified)" };

/** The label in one line: "NAD83(CSRS) v8, 2010.0 · UTM zone 19N · heights not stated". */
function labelLine(label: Label, hasHeights: boolean): string {
  const frame = label.frame.value
    ? `${label.frame.value}${label.version.value ? ` ${label.version.value}` : ""}${label.epoch.value ? `, ${label.epoch.value}` : ""}`
    : "frame not stated";
  const crs = getCrs(label.projection.value)?.name ?? "projection not stated";
  const units = FOOT_LABEL[label.units.value ?? ""];
  const heights = hasHeights ? (HEIGHT_SHORT[label.heightRef.value ?? ""] ?? "heights not stated") : "";
  return [frame, crs, units, heights].filter(Boolean).join(" · ");
}

const FileIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
    <path d="M14 3v6h6" />
  </svg>
);

export function Checker() {
  const [text, setText] = useState("");
  const [filename, setFilename] = useState("");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [focus, setFocus] = useState<number[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [sampleId, setSampleId] = useState("");
  // The street map is on from the start; the layers button turns it off for a map that asks nothing of other servers.
  const [tiles, setTiles] = useState(true);
  const [editText, setEditText] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [view, setView] = useState<View>("label");
  const [dragOver, setDragOver] = useState(false);
  const [choices, setChoices] = useState<ExportChoices>(DEFAULT_CHOICES);
  const [fitKey, setFitKey] = useState(0);
  const sourceRequest = useRef(0);
  const [fileError, setFileError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const ctx = useContextMenu();
  const segs = useSlidingTabs<HTMLDivElement>("[aria-selected=true]", `${view}:${!!analysis}`);

  const load = (t: string, name: string, sample = "") => {
    sourceRequest.current++;
    setFileError("");
    setSampleId(sample);
    setText(t);
    setFilename(name);
    setFocus(null);
    setPicked(null);
    setPreview(null);
    const a = t.trim() ? analyze(t, name) : null;
    setAnalysis(a);
  };
  const fresh = () => {
    setEditText(false);
    setRenaming(false);
    setView("label");
  };
  const rename = (name: string) => {
    setRenaming(false);
    if (name === filename) return;
    setFilename(name);
    if (analysis) {
      const label = extractLabel(analysis.dataset, analysis.columns, name, analysis.label);
      setAnalysis({ ...analysis, label });
      setPreview(null);
    }
  };
  const openFile = async (f: File | undefined) => {
    if (!f) return;
    const request = ++sourceRequest.current;
    setFileError("");
    let contents: string;
    try {
      contents = await f.text();
    } catch {
      if (request === sourceRequest.current) setFileError(`Couldn’t read ${f.name}. Try opening it again or paste its contents.`);
      return;
    }
    if (request !== sourceRequest.current) return;
    if (!contents.trim()) {
      setFileError(`${f.name} is empty. Choose a file with coordinate rows.`);
      return;
    }
    load(contents, f.name);
    fresh();
  };

  // Paste anywhere outside a field to check the clipboard's text or file, as dropping a file does.
  const pasteRef = useRef<(e: ClipboardEvent) => void>(() => {});
  pasteRef.current = (e) => {
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const file = e.clipboardData?.files?.[0];
    const pasted = e.clipboardData?.getData("text/plain") ?? "";
    if (!file && !pasted.trim()) return;
    e.preventDefault();
    if (file) void openFile(file);
    else { load(pasted, ""); fresh(); }
  };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => pasteRef.current(e);
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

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
    if (!result) return NO_FINDINGS;
    const crs = getCrs(preview ?? undefined);
    const read = analysis && result && crs ? readAs({ ...analysis, points: result.points }, crs) : undefined;
    return read ? [...result.findings, { rule: "what-if", severity: "info" as const, message: "", likelyFix: read }] : result.findings;
  }, [analysis, result, preview]);
  const highlight = useMemo(() => (picked !== null ? [picked] : focus), [picked, focus]);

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
    setPicked(null);
  };
  const showRows = (rows: number[] | null) => {
    setFocus(rows);
    setPicked(null);
  };
  // One-tap answers to the two questions the file can leave open. They are asked only here; the Label tab shows the result.
  const quick = (f: Finding): Quick[] => {
    if (!analysis) return [];
    if (f.rule === "R07" && analysis.label.frame.value === "NAD83 (unspecified)")
      return [
        { text: "NAD83(CSRS)", run: () => onLabel("frame", "NAD83(CSRS)") },
        { text: "NAD83 (original, 1986)", run: () => onLabel("frame", "NAD83 (original)") },
      ];
    if (f.rule === "R09" && analysis.columns.find((c) => c.index === f.column)?.kind === "height-unknown" && !analysis.label.heightRef.value)
      return [
        { text: "H, CGVD2013", run: () => onLabel("heightRef", "CGVD2013") },
        { text: "H, CGVD28", run: () => onLabel("heightRef", "CGVD28") },
        { text: "h, ellipsoidal", run: () => onLabel("heightRef", "ellipsoidal") },
      ];
    return [];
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

  const showAll = () => {
    showRows(null);
    setFitKey((k) => k + 1);
  };
  const latLon = (ll: [number, number]) => `${ll[1].toFixed(7)}, ${ll[0].toFixed(7)}`;
  const copy = (text: string, what: string) => void copyText(text, what).then(ctx.say);
  /** What a right-click offers for one row of the file, on the map or in the table. */
  const rowItems = (row: number, from: "map" | "table"): MenuItem[] => {
    if (!analysis || !result) return [];
    const p = result.points[row];
    return [
      ...(p?.lonLat
        ? [
            from === "map" ? { text: "Show in the points table", run: () => setPicked(row) } : { text: "Find on the map", run: () => showRows([row]) },
            ...(from === "map" ? [{ text: "Zoom to this point", run: () => showRows([row]) }] : []),
            "-" as const,
          ]
        : []),
      { text: "Copy the row as in the file", run: () => copy(analysis.dataset.rawRows[row], "the row") },
      ...(p?.lonLat ? [{ text: "Copy latitude, longitude", run: () => copy(latLon(p.lonLat!), "latitude, longitude") }] : []),
    ];
  };
  const mapMenu = (at: { x: number; y: number; lonLat: [number, number]; row?: number }) => {
    if (at.row !== undefined && result) {
      const p = result.points[at.row];
      ctx.open(at, `Point ${p?.id ?? at.row + 1}`, rowItems(at.row, "map"));
      return;
    }
    ctx.open(at, "Map", [
      ...(result ? [{ text: "Zoom to points", run: showAll }] : [{ text: "Open a file…", run: () => fileInput.current?.click() }]),
      "-",
      { text: "Copy latitude, longitude here", run: () => copy(latLon(at.lonLat), "latitude, longitude") },
    ]);
  };

  const loaded = !!analysis && !!result;
  useShortcuts([
    { keys: "mod+o", label: "Open a file", group: "Checker", run: () => fileInput.current?.click() },
    { keys: "mod+v", label: "Paste a file's text to check it", group: "Checker" },
    { keys: "mod+s", label: "Download the checked CSV", group: "Checker", when: loaded, run: () => exRef.current?.download() },
    { keys: "ArrowDown", label: "Next point, when the points table has the focus", group: "Checker", when: loaded },
    { keys: "ArrowUp", label: "Previous point, when the points table has the focus", group: "Checker", when: loaded },
    { keys: "Escape", label: "Back to all points", group: "Checker", when: !!focus || picked !== null, run: showAll },
    { keys: "Click", label: "Find a point: click its row, or its dot on the map", group: "Mouse", when: loaded },
    { keys: "Right-click", label: "More for one point: zoom to it, copy its coordinates", group: "Mouse", when: loaded },
    { keys: "Drop", label: "Drop a file anywhere on the page to check it", group: "Mouse" },
  ]);

  const VIEWS: { id: View; text: string }[] = [
    { id: "label", text: "Label" },
    { id: "download", text: "Download" },
  ];
  const onTabKey = (e: KeyboardEvent) => {
    const i = VIEWS.findIndex((t) => t.id === view);
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? VIEWS.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const t = VIEWS[(next + VIEWS.length) % VIEWS.length].id;
    setView(t);
    document.getElementById(`tab-${t}`)?.focus();
  };
  const sampleSelect = (intro: boolean) => (
    <div className={intro ? "samples" : undefined}>
      <label htmlFor="sample" className={intro ? undefined : "sr-only"}>{intro ? "Or try a sample" : "Sample"}</label>
      <select
        id="sample"
        value={intro ? sampleId : ""}
        onChange={(e) => {
          const smp = SAMPLES.find((x) => x.id === e.target.value);
          if (smp) { load(smp.text, smp.filename, smp.id); fresh(); }
        }}
      >
        <option value="">{intro ? "Choose a synthetic file…" : "Try a sample…"}</option>
        <optgroup label="Files with a problem">
          {SAMPLES.filter((x) => !CLEAN.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
        </optgroup>
        <optgroup label="Clean files">
          {SAMPLES.filter((x) => CLEAN.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
        </optgroup>
      </select>
      {intro && <span className="note">All samples are made up; no real survey data.</span>}
    </div>
  );
  const counts = result ? (["error", "warning", "info"] as const).map((sv) => result.findings.filter((f) => f.severity === sv).length) : [0, 0, 0];
  const hasHeights = !!analysis && (analysis.columns.some((c) => c.kind.startsWith("height")) || !!analysis.label.heightRef.value);
  const hint = `${analysis?.dataset.headers
    ? ""
    : hasNE
      ? "No header row, so P, N, E, Z, D order is assumed. "
      : "No header row, so the columns are guessed. "}Click a row to find it on the map.`;
  const ex = useMemo(
    () => analysis && result ? prepareExport(analysis, result, geoid ?? undefined, filename, choices, ctx.say) : null,
    [analysis, result, geoid, filename, choices, ctx.say],
  );
  const plottedCount = ex?.plotted ?? 0;
  const exRef = useRef(ex);
  exRef.current = ex;
  const empty = !text.trim() && !editText;

  const onDragOver = (e: DragEvent) => {
    if (![...e.dataTransfer.types].includes("Files")) return;
    e.preventDefault();
    setDragOver(true);
  };
  const onDragLeave = (e: DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    void openFile(e.dataTransfer.files?.[0]);
  };

  return (
    <main className="ck" data-empty={!analysis || undefined} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <input
        ref={fileInput}
        type="file"
        hidden
        aria-label="Open a file"
        accept=".csv,.txt,.xyz,.pnezd,.penzd,text/plain,text/csv"
        onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ""; }}
      />
      <aside className="ck-side" aria-label="File and findings">
        <PanelResizer edge="side" label="Resize the findings panel" />
        {fileError && <p className="ck-top field-error" role="alert">{fileError}</p>}
        {empty ? (
          <div className="ck-scroll">
            <div className="ck-intro">
              <div>
                <h1>Check a coordinate file</h1>
                <p className="lede">
                  Open a survey export: CSV or text, with or without a header row, in northings and eastings or latitude and longitude.
                  The checker reads what the file says about itself, plots the points and lists anything that doesn&apos;t add up.
                </p>
              </div>
              <div className="dropzone">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 15V4" /><path d="m7 9 5-5 5 5" /><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
                </svg>
                <p className="big">Drop a coordinate file here or on the map</p>
                <button className="primary" aria-keyshortcuts="Control+O Meta+O" onClick={() => fileInput.current?.click()}>Open a file</button>
                <button className="link" onClick={() => setEditText(true)}>Paste text</button>
              </div>
              {sampleSelect(true)}
              <p className="ck-private">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" />
                </svg>
                <span>Your file stays in this browser tab. Nothing is uploaded. Only the street map comes from elsewhere (OpenStreetMap), and you can turn it off under the map&apos;s layers button.</span>
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="ck-top">
              <h1 className="sr-only">Coordinate file checker</h1>
              <div className="ck-file">
                <FileIcon />
                {renaming ? (
                  <form
                    onSubmit={(e) => { e.preventDefault(); rename(String(new FormData(e.currentTarget).get("filename") ?? "")); }}
                    onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setRenaming(false); setTimeout(() => document.querySelector<HTMLElement>(".ck-file button.link")?.focus(), 0); } }}
                  >
                    <label htmlFor="file-name" className="sr-only">File name</label>
                    <input id="file-name" name="filename" type="text" defaultValue={filename} autoFocus />
                    <button type="submit" className="primary">Done</button>
                  </form>
                ) : (
                  <>
                    <span className="fname" title={filename || undefined}>{filename || "Pasted text"}</span>
                    <button className="link" aria-label={filename ? "Rename the file" : "Name the file"} onClick={() => setRenaming(true)}>{filename ? "Rename" : "Name"}</button>
                    <button className="link" aria-label="Change: open another file" onClick={() => fileInput.current?.click()}>Change</button>
                  </>
                )}
              </div>
              <div className="ck-filemore">
                {renaming ? (
                  <span className="note">The name is read for label hints and used for the download.</span>
                ) : (
                  <>
                    <button className="link" aria-expanded={editText} aria-controls="file-text" onClick={() => setEditText((v) => !v)}>{editText ? "Hide the text" : "Edit the text"}</button>
                    {sampleSelect(false)}
                  </>
                )}
              </div>
              {analysis && result && (
                <>
                  <div className="ck-sum">
                    <b>{plural(result.points.length, "point")}{!showLocal && plottedCount < result.points.length ? `, ${plottedCount} on the map` : ""}</b>
                    <span>{labelLine(analysis.label, hasHeights)}</span>
                  </div>
                  <p className="sr-only" role="status">
                    {result.findings.length
                      ? `${[counts[0] && plural(counts[0], "error"), counts[1] && plural(counts[1], "warning"), counts[2] && plural(counts[2], "note")].filter(Boolean).join(", ")}.`
                      : "No problems found."}
                  </p>
                  <h2 className="ck-h">To check ({result.findings.length})</h2>
                </>
              )}
            </div>
            <div className="ck-scroll">
              {editText && (
                <div className="ck-text">
                  <label htmlFor="file-text">File contents</label>
                  <textarea
                    id="file-text"
                    value={text}
                    spellCheck={false}
                    rows={8}
                    placeholder={"1,5091234.123,681234.567,12.300,IP\n2,5091240.001,681250.112,12.950,CP"}
                    onChange={(e) => load(e.target.value, filename)}
                  />
                  {analysis && <p className="btns"><button onClick={() => setEditText(false)}>Done</button></p>}
                </div>
              )}
              {analysis && result && ex && (
                <>
                  <div className="ck-view">
                    <Report result={result} onFocus={showRows} onApply={onApply} columnName={columnName} quick={quick} />
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </aside>
      <div className="ck-main">
        <div className="ck-mapbox">
          {showLocal && result ? (
            <LocalPlot points={result.points} />
          ) : (
            <MapView
              points={result?.points ?? NO_POINTS}
              findings={mapFindings}
              focusRows={focus}
              highlight={highlight}
              tiles={tiles}
              onTiles={setTiles}
              describe={describe}
              onPick={setPicked}
              reveal={picked}
              fitKey={fitKey}
              onMenu={mapMenu}
              onFit={showAll}
              chips={focus && (
                <span className="map-chip">
                  Showing {plural(focus.length, "point")}
                  <button className="link" onClick={showAll}>Show all points</button>
                </span>
              )}
            />
          )}
        </div>
        {analysis && result && (
          <PointsTable
            analysis={analysis}
            result={result}
            highlight={highlight}
            onPick={(i) => showRows([i])}
            onKind={onKind}
            onSwap={hasNE ? swapNE : undefined}
            hint={hint}
            onStep={setPicked}
            onRowMenu={(at, row) => ctx.open(at, `Line ${analysis.dataset.lines[row]}`, rowItems(row, "table"))}
          />
        )}
      </div>
      {analysis && result && ex && (
        <aside className="ck-props" aria-label="Label and download">
          <PanelResizer edge="props" label="Resize the label panel" />
          <div className="ck-top">
            <div className="segs" ref={segs} role="tablist" aria-label="Panel" onKeyDown={onTabKey}>
              {VIEWS.map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-controls={`view-${t.id}`}
                  aria-selected={view === t.id}
                  tabIndex={view === t.id ? 0 : -1}
                  onClick={() => setView(t.id)}
                >
                  {t.text}
                </button>
              ))}
            </div>
          </div>
          <div className="ck-scroll">
            <div className="ck-view" role="tabpanel" id="view-label" aria-labelledby="tab-label" hidden={view !== "label"}>
              <section aria-label="Label">
                <LabelForm label={analysis.label} columns={analysis.columns} onChange={onLabel} />
              </section>
              <WhatIf
                input={{ ...analysis, points: result.points, geoid: geoid ?? undefined }}
                result={result}
                preview={preview}
                onPreview={(id) => { setPreview(id); setFocus(null); }}
                onAccept={(id) => onLabel("projection", id)}
              />
            </div>
            <div className="ck-view" role="tabpanel" id="view-download" aria-labelledby="tab-download" hidden={view !== "download"}>
              <ExportPanel analysis={analysis} ex={ex} choices={choices} onChoices={setChoices} />
            </div>
          </div>
          <div className="ck-foot">
            <button className="primary" title={`Saves ${ex.name}`} aria-keyshortcuts="Control+S Meta+S" onClick={ex.download}>Download checked CSV</button>
            {!ex.mapBlocked && (
              <div className="ck-footlinks">
                <button className="link" onClick={ex.openOnMap}>Open points in Map</button>
              </div>
            )}
          </div>
        </aside>
      )}
      {dragOver && <div className="ck-drop"><span>Drop to open the file</span></div>}
      {ctx.menu}
    </main>
  );
}
