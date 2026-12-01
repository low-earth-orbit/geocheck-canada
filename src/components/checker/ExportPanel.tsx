"use client";

import { useState } from "react";
import type { Analysis, CheckResult } from "@/lib/checker/check";
import { conversionBlocked, exportName, heightsBlocked, MISPLACED, toCsv, type ExportInput, type HeightConversion } from "@/lib/checker/export";
import { CRS_LIST, getCrs } from "@/lib/geo/crs";
import { COGO_IMPORT_KEY, importFromLonLat, MAX_COGO_IMPORT, type CogoImport } from "@/lib/cogo/output";
import type { HeightType } from "@/lib/cogo/job";
import { TO_M, type CoordUnit } from "@/lib/cogo/units";
import type { GeoidGrid } from "@/lib/geo/geoid";
import { downloadText } from "@/lib/download";
import { IMPORT_KEY, MAX_IMPORT, type ImportedPoints } from "@/lib/mapmode/features";

type Props = { analysis: Analysis; result: CheckResult; geoid?: GeoidGrid; filename: string };

const GROUPS = ["Geographic", "UTM", "MTM", "Provincial"] as const;
const today = () => new Date().toISOString().slice(0, 10);

/** Save the file as checked: corrected columns, the label in comment lines, optional conversions. */
export function ExportPanel({ analysis, result, geoid, filename }: Props) {
  const [target, setTarget] = useState("");
  const [heights, setHeights] = useState<"" | HeightConversion>("");
  const [latLon, setLatLon] = useState(false);
  const [findings, setFindings] = useState(true);

  const input: ExportInput = { ...analysis, result, geoid };
  const blocked = conversionBlocked(input);
  // A choice made before the conversion became blocked no longer applies.
  const tgt = blocked ? "" : target;
  const hBlocked = { "add-H": heightsBlocked(input, "add-H"), "add-h": heightsBlocked(input, "add-h") };
  const hasHeights = analysis.columns.some((c) => c.kind.startsWith("height-"));
  const anyFindings = result.findings.some((f) => f.rows?.length);
  const outGeographic = tgt === "geographic" || (!tgt && analysis.columns.some((c) => c.kind === "lat"));

  const opts = {
    target: tgt || undefined,
    heights: heights && !hBlocked[heights] ? heights : undefined,
    latLon: latLon && !blocked && !outGeographic,
    findings: findings && anyFindings,
    date: today(),
  };
  const text = toCsv(input, opts);
  const name = exportName(filename);

  const download = () => downloadText(name, text, "text/csv");

  const plotted = result.points.filter((p) => p.lonLat);
  const mapBlocked = result.findings.some((f) => MISPLACED.includes(f.rule))
    ? "Map mode opens the points once none of them are misplaced: apply or dismiss the fixes for the location findings first."
    : !plotted.length ? "No point has a position to show." : "";
  const openOnMap = () => {
    const imp: ImportedPoints = {
      name: filename,
      points: plotted.slice(0, MAX_IMPORT).map((p) => ({ id: p.id ?? `row ${p.row + 1}`, code: p.code, lonLat: p.lonLat! })),
    };
    sessionStorage.setItem(IMPORT_KEY, JSON.stringify(imp));
    window.location.assign("/map/");
  };

  // COGO takes grid coordinates: projected files go as they are, latitudes and longitudes are converted on the way.
  const geographic = analysis.columns.some((c) => c.kind === "lat");
  const gridPoints = result.points.filter((p) => p.x !== undefined && p.y !== undefined);
  const cogoBlocked = result.findings.some((f) => MISPLACED.includes(f.rule))
    ? "COGO opens the points once none of them are misplaced: apply or dismiss the fixes for the location findings first."
    : (geographic ? !plotted.length : !gridPoints.length) ? "No point has coordinates to send." : "";
  const openInCogo = () => {
    const L = analysis.label;
    const ref = L.heightRef.value;
    const heights: HeightType = ref === "ellipsoidal" ? "h" : ref === "CGVD2013" || ref === "CGVD28" ? ref
      : analysis.columns.some((c) => c.kind === "height-ellipsoidal") ? "h" : "";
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
        points: gridPoints.map((p) => ({ name: p.id ?? String(p.row + 1), code: p.code, e: p.x! / TO_M[unit], n: p.y! / TO_M[unit], h: p.h })),
      };
    }
    sessionStorage.setItem(COGO_IMPORT_KEY, JSON.stringify(imp));
    window.location.assign("/cogo/");
  };

  return (
    <section className="export" aria-label="Export">
      <h2>Download the checked file</h2>
      <p className="note">
        Columns in the corrected order with standard names, the label in comment lines at the top, every row kept. Values are copied
        as they are in the file unless you convert them. Made in this tab; nothing is uploaded.
      </p>
      <p className="btns">
        <button className="primary" onClick={download}>Download {name}</button>
        <button disabled={!!mapBlocked} onClick={openOnMap}>Open the points in map mode</button>
        <button disabled={!!cogoBlocked} onClick={openInCogo}>Open the points in COGO</button>
      </p>
      {cogoBlocked && !mapBlocked ? <p className="note">{cogoBlocked}</p> : !cogoBlocked && (geographic ? plotted : gridPoints).length > MAX_COGO_IMPORT ? <p className="note">COGO takes the first {MAX_COGO_IMPORT} points.</p> : null}
      {mapBlocked ? <p className="note">{mapBlocked}</p> : plotted.length > MAX_IMPORT ? <p className="note">Map mode takes the first {MAX_IMPORT} points.</p> : null}
      <details className="ex-options">
        <summary>Options</summary>
        <div className="ex-grid">
          <label htmlFor="ex-target">Convert coordinates to</label>
          <div>
            <select id="ex-target" value={tgt} disabled={!!blocked} aria-describedby="ex-target-note" onChange={(e) => setTarget(e.target.value)}>
              <option value="">Keep as in the file</option>
              {GROUPS.map((g) => (
                <optgroup key={g} label={g}>
                  {CRS_LIST.filter((c) => c.group === g).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </optgroup>
              ))}
            </select>
            <p className="note" id="ex-target-note">{blocked ?? "Same frame and epoch, so the conversion is exact (1 mm). Changing frame or epoch needs NRCan TRX."}</p>
          </div>

          {hasHeights && (
            <>
              <label htmlFor="ex-heights">Heights</label>
              <div>
                <select id="ex-heights" value={heights} aria-describedby="ex-heights-note" onChange={(e) => setHeights(e.target.value as "" | HeightConversion)}>
                  <option value="">Keep as in the file</option>
                  <option value="add-H" disabled={!!hBlocked["add-H"]}>Add orthometric H (CGVD2013) = h − N</option>
                  <option value="add-h" disabled={!!hBlocked["add-h"]}>Add ellipsoidal h = H + N</option>
                </select>
                <p className="note" id="ex-heights-note">
                  {hBlocked["add-H"] && hBlocked["add-h"]
                    ? hBlocked[analysis.columns.some((c) => c.kind === "height-orthometric") ? "add-h" : "add-H"]
                    : "Approximate: the 4′ geoid grid is about 1 cm typical, up to 0.3 m in steep mountains. The original column is kept."}
                </p>
              </div>
            </>
          )}
        </div>
        {(!outGeographic || anyFindings) && (
          <div className="ex-checks">
            {!outGeographic && (
              <label className="inline">
                <input type="checkbox" checked={latLon && !blocked} disabled={!!blocked} onChange={(e) => setLatLon(e.target.checked)} /> Add decimal latitude and longitude
              </label>
            )}
            {anyFindings && (
              <label className="inline">
                <input type="checkbox" checked={findings} onChange={(e) => setFindings(e.target.checked)} /> Add a column listing each row&apos;s findings
              </label>
            )}
          </div>
        )}
      </details>
      <details className="ex-options">
        <summary>Preview</summary>
        <pre className="ex-preview" aria-label="Export preview">{text.split("\n").slice(0, 14).join("\n")}</pre>
      </details>
    </section>
  );
}
