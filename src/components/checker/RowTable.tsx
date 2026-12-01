"use client";

import { useState } from "react";
import type { Analysis, CheckResult } from "@/lib/checker/check";
import { severityByRow } from "@/lib/mapdata/geojson";

const LIMIT = 500;

type Props = { analysis: Analysis; result: CheckResult; focused: number[] | null; onFocus: (rows: number[] | null) => void };

/** The file's rows, flagged ones highlighted. Selecting a row zooms the map to it. */
export function RowTable({ analysis, result, focused, onFocus }: Props) {
  const sev = severityByRow(result.findings);
  const [onlyFlagged, setOnlyFlagged] = useState(true);
  const { dataset, columns } = analysis;
  const flagged = dataset.rows.map((_, i) => i).filter((i) => sev.has(i));
  const showFlagged = onlyFlagged && flagged.length > 0;
  const rows = (showFlagged ? flagged : dataset.rows.map((_, i) => i)).slice(0, LIMIT);
  const total = showFlagged ? flagged.length : dataset.rows.length;
  const focus = new Set(focused ?? []);
  const heads = columns.map((c) => dataset.headers?.[c.index] ?? `Column ${c.index + 1}`);

  return (
    <section className="rows" aria-label="Rows">
      <p className="note">
        {flagged.length} of {dataset.rows.length} rows have findings.{" "}
        {flagged.length > 0 && (
          <label className="inline">
            <input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} /> Only rows with findings
          </label>
        )}
        {total > LIMIT && ` Showing the first ${LIMIT}.`}
      </p>
      <div className="tablewrap">
        <table className="rowtable">
          <thead>
            <tr>
              <th scope="col">Line</th>
              {heads.map((h, i) => <th scope="col" key={i}>{h}</th>)}
              <th scope="col">Findings</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => {
              const s = sev.get(i);
              const plotted = !!result.points[i]?.lonLat;
              return (
                <tr key={i} className={`${s ? `row-${s.severity}` : ""}${focus.has(i) ? " row-focus" : ""}`}>
                  <td>
                    {plotted ? (
                      <button className="link" onClick={() => onFocus([i])} aria-label={`Show line ${dataset.lines[i]} on the map`}>
                        {dataset.lines[i]}
                      </button>
                    ) : (
                      dataset.lines[i]
                    )}
                  </td>
                  {columns.map((c) => <td key={c.index}>{dataset.rows[i][c.index] ?? ""}</td>)}
                  <td>{s ? s.rules.join(", ") : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
