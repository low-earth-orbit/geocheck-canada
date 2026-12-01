"use client";

import Link from "next/link";
import type { CheckResult } from "@/lib/checker/check";
import { RULE_IDS } from "@/lib/checker/rules";
import type { Finding, Severity } from "@/lib/checker/types";

const ORDER: Severity[] = ["error", "warning", "info"];
const WORD: Record<Severity, string> = { error: "Error", warning: "Warning", info: "Note" };

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

type Props = {
  result: CheckResult;
  onFocus: (rows: number[] | null) => void;
  onApply?: (f: Finding) => void;
  columnName?: (i: number) => string;
};

function SevIcon({ s }: { s: Severity }) {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
      {s === "error" ? <circle cx="7" cy="7" r="6" fill="currentColor" />
        : s === "warning" ? <path d="M7 1l6 11H1z" fill="currentColor" />
        : <circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" />}
    </svg>
  );
}

/** The findings as one table, errors first. */
export function Report({ result, onFocus, onApply, columnName }: Props) {
  const { points, findings } = result;
  const plotted = points.filter((p) => p.lonLat).length;
  const sorted = [...findings].sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity));
  return (
    <section className="report" aria-label="Report">
      {plotted === 0 && points.length > 0 && !findings.some((f) => f.rule === "R12") && (
        <p className="note">Nothing can be plotted yet. Projected coordinates need a projection in the label.</p>
      )}
      {findings.length === 0 ? (
        <p className="ok">No problems found. Checks run: {RULE_IDS.join(", ")}.</p>
      ) : (
        <div className="ftable-wrap">
          <table className="ftable">
            <thead>
              <tr>
                <th scope="col">Severity</th>
                <th scope="col">Rule</th>
                <th scope="col">Applies to</th>
                <th scope="col">Finding and suggestion</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((f, i) => (
                <tr key={i}>
                  <td><span className={`sev ${f.severity}`}><SevIcon s={f.severity} />{WORD[f.severity]}</span></td>
                  <td className="rule">{f.rule}</td>
                  <td>
                    {f.column !== undefined && columnName ? cap(columnName(f.column)) : null}
                    {f.column !== undefined && columnName && f.rows?.length ? <br /> : null}
                    {f.rows?.length ? plural(f.rows.length, "row") : null}
                    {f.column === undefined && !f.rows?.length ? "—" : null}
                  </td>
                  <td>
                    <p>{f.message}</p>
                    {f.suggestion && <p className="note">{f.suggestion}</p>}
                    {(f.apply && onApply) || f.rows?.some((r) => points[r]?.lonLat) || f.likelyFix || f.learn ? (
                      <div className="f-actions">
                        {f.apply && onApply && <button onClick={() => onApply(f)}>{f.apply.text}</button>}
                        {f.rows?.some((r) => points[r]?.lonLat) || f.likelyFix ? <button onClick={() => onFocus(f.rows!)}>Show on map</button> : null}
                        {f.learn && <Link href={f.learn}>Why this matters</Link>}
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
