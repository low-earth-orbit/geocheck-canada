"use client";

import { useMemo, useState } from "react";
import type { Analysis, CheckResult } from "@/lib/checker/check";
import { conversionBlocked, exportName, footClarification, heightsBlocked, MISPLACED, toCsv, type ExportInput, type HeightConversion } from "@/lib/checker/export";
import { CRS_LIST, getCrs } from "@/lib/geo/crs";
import { COGO_IMPORT_KEY, serializeCogoImport, importedHeightType, importFromLonLat, MAX_COGO_IMPORT, type CogoImport } from "@/lib/cogo/output";
import { TO_M, type CoordUnit } from "@/lib/cogo/units";
import type { GeoidGrid } from "@/lib/geo/geoid";
import { transferPoints } from "@/lib/browser-storage";
import { downloadText } from "@/lib/download";
import { IMPORT_KEY, MAX_IMPORT, type ImportedPoints } from "@/lib/mapmode/features";

const GROUPS = ["Geographic", "UTM", "MTM", "Provincial"] as const;
const today = () => new Date().toISOString().slice(0, 10);

/** What the user chose for the download. Kept by the checker so the panel's Download button uses the same choices. */
export type ExportChoices = { target: string; heights: "" | HeightConversion; latLon: boolean; findings: boolean };
export const DEFAULT_CHOICES: ExportChoices = { target: "", heights: "", latLon: false, findings: true };

/** Everything the download and the "open in" buttons need, worked out from the file and the choices. */
export function prepareExport(analysis: Analysis, result: CheckResult, geoid: GeoidGrid | undefined, filename: string, c: ExportChoices, report: (message: string) => void) {
  const input: ExportInput = { ...analysis, result, geoid };
  const blocked = conversionBlocked(input);
  // A choice made before the conversion became blocked no longer applies.
  const target = blocked ? "" : c.target;
  const hBlocked = { "add-H": heightsBlocked(input, "add-H"), "add-h": heightsBlocked(input, "add-h") };
  const hasHeights = analysis.columns.some((col) => col.kind.startsWith("height-"));
  const anyFindings = result.findings.some((f) => f.rows?.length);
  const outGeographic = target === "geographic" || (!target && analysis.columns.some((col) => col.kind === "lat"));
  const opts = {
    target: target || undefined,
    heights: c.heights && !hBlocked[c.heights] ? c.heights : undefined,
    latLon: c.latLon && !blocked && !outGeographic,
    findings: c.findings && anyFindings,
    date: today(),
  };
  const csv = () => toCsv(input, opts);
  const name = exportName(filename);
  const download = () => downloadText(name, csv(), "text/csv");

  const plotted = result.points.filter((p) => p.lonLat);
  const geographic = analysis.columns.some((col) => col.kind === "lat");
  const misplaced = result.findings.some((f) => MISPLACED.includes(f.rule));
  const foot = footClarification(analysis.label);
  const locationIssue = misplaced ? "Resolve the findings about misplaced points before opening them in another tool." : undefined;
  const mapBlocked = locationIssue || (!geographic && foot) || (!plotted.length && "No point has a position to show.");
  const openOnMap = () => {
    const imp: ImportedPoints = {
      name: filename,
      points: plotted.slice(0, MAX_IMPORT).map((p) => ({ id: p.id ?? `row ${p.row + 1}`, code: p.code, lonLat: p.lonLat! })),
    };
    transferPoints(IMPORT_KEY, JSON.stringify(imp), "/map/", report);
  };

  // COGO takes grid coordinates: projected files go as they are, latitudes and longitudes are converted on the way.
  const gridPoints = result.points.filter((p) => p.x !== undefined && p.y !== undefined);
  const cogoCount = (geographic ? plotted : gridPoints).length;
  const cogoBlocked = locationIssue || foot || (!cogoCount && "No point has coordinates to send.");
  const openInCogo = () => {
    const L = analysis.label;
    const heights = importedHeightType(analysis);
    const source = `the checker (${filename})`;
    const extra = { frame: L.frame.value, epoch: L.epoch.value, heights };
    let imp: CogoImport;
    if (geographic) {
      imp = importFromLonLat(source, plotted.map((p) => ({ name: p.id ?? String(p.row + 1), code: p.code, lonLat: p.lonLat!, h: p.h })), undefined, extra);
    } else {
      const unit: CoordUnit = L.units.value === "US survey ft" ? "usft" : L.units.value === "ft" ? "ft" : "m";
      const crs = getCrs(L.projection.value);
      imp = {
        source,
        label: { ...extra, projection: crs?.kind === "projected" ? crs.id : "", coordUnits: unit },
        points: gridPoints.map((p) => ({ name: p.id ?? String(p.row + 1), code: p.code, e: p.x! / TO_M[unit], n: p.y! / TO_M[unit], h: p.h === undefined ? undefined : p.h / TO_M[unit] })),
      };
    }
    transferPoints(COGO_IMPORT_KEY, serializeCogoImport(imp), "/cogo/", report);
  };

  return {
    name, csv, download, blocked, target, hBlocked, hasHeights, anyFindings, outGeographic,
    plotted: plotted.length, mapBlocked, openOnMap, cogoBlocked, cogoCount, openInCogo,
  };
}

export type PreparedExport = ReturnType<typeof prepareExport>;

type Props = { analysis: Analysis; ex: PreparedExport; choices: ExportChoices; onChoices: (c: ExportChoices) => void };

/** Download options: conversions, extra columns, a preview, and the other tools the points can open in. */
export function ExportPanel({ analysis, ex, choices, onChoices }: Props) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const preview = useMemo(() => previewOpen ? ex.csv().split("\n", 14).join("\n") : null, [previewOpen, ex]);
  const set = (c: Partial<ExportChoices>) => onChoices({ ...choices, ...c });
  return (
    <section className="export" aria-label="Export">
      <h2>Download the checked file</h2>
      <p className="note">
        Columns in the corrected order with standard names, the label in comment lines at the top, every row kept. Values are copied
        as they are in the file unless you convert them below. Made in this tab; nothing is uploaded.
      </p>
      <div className="ex-grid">
        <label htmlFor="ex-target">Convert coordinates to</label>
        <select id="ex-target" value={ex.target} disabled={!!ex.blocked} aria-describedby="ex-target-note" onChange={(e) => set({ target: e.target.value })}>
          <option value="">Keep as in the file</option>
          {GROUPS.map((g) => (
            <optgroup key={g} label={g}>
              {CRS_LIST.filter((c) => c.group === g).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </optgroup>
          ))}
        </select>
        <p className="note" id="ex-target-note">{ex.blocked ?? "Same frame and epoch, so the conversion is exact (1 mm). Changing frame or epoch needs NRCan TRX."}</p>

        {ex.hasHeights && (
          <>
            <label htmlFor="ex-heights">Heights</label>
            <select id="ex-heights" value={choices.heights} aria-describedby="ex-heights-note" onChange={(e) => set({ heights: e.target.value as "" | HeightConversion })}>
              <option value="">Keep as in the file</option>
              <option value="add-H" disabled={!!ex.hBlocked["add-H"]}>Add orthometric H (CGVD2013) = h − N</option>
              <option value="add-h" disabled={!!ex.hBlocked["add-h"]}>Add ellipsoidal h = H + N</option>
            </select>
            <p className="note" id="ex-heights-note">
              {ex.hBlocked["add-H"] && ex.hBlocked["add-h"]
                ? ex.hBlocked[analysis.columns.some((c) => c.kind === "height-orthometric") ? "add-h" : "add-H"]
                : "Approximate: the 4′ geoid grid is about 1 cm typical, up to 0.3 m in steep mountains. The original column is kept."}
            </p>
          </>
        )}
      </div>
      {(!ex.outGeographic || ex.anyFindings) && (
        <div className="ex-checks">
          {!ex.outGeographic && (
            <label className="inline">
              <input type="checkbox" checked={choices.latLon && !ex.blocked} disabled={!!ex.blocked} onChange={(e) => set({ latLon: e.target.checked })} /> Add decimal latitude and longitude
            </label>
          )}
          {ex.anyFindings && (
            <label className="inline">
              <input type="checkbox" checked={choices.findings} onChange={(e) => set({ findings: e.target.checked })} /> Add a column listing each row&apos;s findings
            </label>
          )}
        </div>
      )}
      <details className="ex-options" onToggle={(e) => setPreviewOpen(e.currentTarget.open)}>
        <summary>Preview</summary>
        {preview !== null && <pre className="ex-preview" aria-label="Export preview">{preview}</pre>}
      </details>
      <div className="ex-options">
        <h2>Open the points in another tool</h2>
        <div className="ex-open">
          <p className="btns">
            <button disabled={!!ex.mapBlocked} onClick={ex.openOnMap}>Open the points in map mode</button>
            <button disabled={!!ex.cogoBlocked} onClick={ex.openInCogo}>Open the points in COGO</button>
          </p>
          {ex.mapBlocked && ex.mapBlocked === ex.cogoBlocked ? (
            <p className="note">{ex.mapBlocked}</p>
          ) : (
            <>
              {ex.mapBlocked ? <p className="note">{ex.mapBlocked}</p> : ex.plotted > MAX_IMPORT ? <p className="note">Map mode takes the first {MAX_IMPORT} points.</p> : null}
              {ex.cogoBlocked ? <p className="note">{ex.cogoBlocked}</p> : ex.cogoCount > MAX_COGO_IMPORT ? <p className="note">COGO takes the first {MAX_COGO_IMPORT} points.</p> : null}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
