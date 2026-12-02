"use client";

import Link from "next/link";
import { useState } from "react";
import type { CheckResult } from "@/lib/checker/check";
import { RULE_IDS } from "@/lib/checker/rules";
import type { Finding, Severity } from "@/lib/checker/types";

const ORDER: Severity[] = ["error", "warning", "info"];
const WORD: Record<Severity, string> = { error: "Error", warning: "Warning", info: "Note" };

/** A short name for each check, used as the finding's title and in the list of checks that passed. */
export const RULE_TITLE: Record<string, string> = {
  R01: "Coordinates out of range",
  R02: "Columns swapped",
  R03: "Longitudes missing the minus sign",
  R04: "Points outside Canada",
  R05: "Values don't fit the projection",
  R06: "Label incomplete",
  R07: "Which frame?",
  R08: "No epoch",
  R09: "Are the heights h or H?",
  R10: "No vertical datum",
  R11: "Values fit in another unit",
  R12: "Looks like a local grid",
  R13: "h and H disagree with the geoid",
  R14: "Mixed or coarse precision",
};

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** A one-tap answer shown under a finding, such as the height kind for R09. */
export type Quick = { text: string; run: () => void };

type Props = {
  result: CheckResult;
  onFocus: (rows: number[] | null) => void;
  onApply?: (f: Finding) => void;
  columnName?: (i: number) => string;
  quick?: (f: Finding) => Quick[];
};

function SevIcon({ s }: { s: Severity | "ok" }) {
  return (
    <span className={`fl-ic ${s}`} aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        {s === "ok" ? <path d="m6 12 4 4 8-9" /> : s === "info" ? <path d="M12 11v6M12 7h.01" /> : <path d="M12 6v8M12 18h.01" />}
      </svg>
    </span>
  );
}

/** The findings as a list, errors first, then the checks that passed. */
export function Report({ result, onFocus, onApply, columnName, quick }: Props) {
  const { points, findings } = result;
  const [showPassed, setShowPassed] = useState(false);
  const plotted = points.filter((p) => p.lonLat).length;
  const sorted = [...findings].sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity));
  const flagged = new Set(findings.map((f) => f.rule));
  const passed = RULE_IDS.filter((r) => !flagged.has(r));
  return (
    <section className="report" aria-label="Report">
      {plotted === 0 && points.length > 0 && !findings.some((f) => f.rule === "R12") && (
        <p className="fl-note">Nothing can be plotted yet. Projected coordinates need a projection in the label.</p>
      )}
      <ul className="fl">
        {sorted.map((f, i) => {
          const where = [
            f.column !== undefined && columnName ? cap(columnName(f.column)) : "",
            f.rows?.length ? plural(f.rows.length, "row") : "",
          ].filter(Boolean);
          const answers = quick?.(f) ?? [];
          const canShow = f.rows?.some((r) => points[r]?.lonLat) || !!f.likelyFix;
          return (
            <li key={i} className="fl-row">
              <SevIcon s={f.severity} />
              <div className="fl-body">
                <p className="fl-title">
                  <span className="sr-only">{WORD[f.severity]}: </span>
                  {RULE_TITLE[f.rule] ?? f.rule}
                </p>
                <p className="fl-msg">{f.message}</p>
                {f.suggestion && <p className="fl-sug">{f.suggestion}</p>}
                <p className="fl-meta">
                  <span className="fl-rule">{f.rule}</span>
                  {where.length > 0 && <span>{where.join(", ")}</span>}
                </p>
                {(f.apply && onApply) || answers.length || canShow || f.learn ? (
                  <div className="fl-acts">
                    {f.apply && onApply && <button className="soft" onClick={() => onApply(f)}>{f.apply.text}</button>}
                    {answers.map((q) => <button key={q.text} className="soft" onClick={q.run}>{q.text}</button>)}
                    {canShow && <button className="link" onClick={() => onFocus(f.rows!)}>Show on map</button>}
                    {f.learn && <Link href={f.learn}>Why this matters</Link>}
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
        <li className="fl-row fl-ok">
          <SevIcon s="ok" />
          <div className="fl-body">
            <span className={findings.length ? "fl-msg" : "ok"}>
              {findings.length ? `${plural(passed.length, "other check")} passed` : `No problems found. All ${RULE_IDS.length} checks passed.`}
            </span>
            <button className="link" aria-expanded={showPassed} onClick={() => setShowPassed(!showPassed)}>{showPassed ? "Hide" : "Show"}</button>
            {showPassed && (
              <ul className="fl-passed">
                {passed.map((r) => <li key={r}>{r}: {RULE_TITLE[r]}</li>)}
              </ul>
            )}
          </div>
        </li>
      </ul>
    </section>
  );
}
