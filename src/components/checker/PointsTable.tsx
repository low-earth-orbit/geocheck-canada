"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Analysis, CheckResult } from "@/lib/checker/check";
import type { ColumnKind } from "@/lib/checker/types";
import { severityByRow } from "@/lib/mapdata/geojson";

const LIMIT = 500;
const MIN_H = 120;

export const KINDS: { value: ColumnKind; text: string }[] = [
  { value: "id", text: "Point id" }, { value: "northing", text: "Northing" }, { value: "easting", text: "Easting" },
  { value: "lat", text: "Latitude" }, { value: "lon", text: "Longitude" },
  { value: "height-ellipsoidal", text: "Ellipsoidal height (h)" }, { value: "height-orthometric", text: "Orthometric height (H)" },
  { value: "height-unknown", text: "Height, kind unknown" }, { value: "code", text: "Description" }, { value: "unknown", text: "Ignore" },
];
const NUMERIC = new Set<ColumnKind>(["northing", "easting", "lat", "lon", "height-ellipsoidal", "height-orthometric", "height-unknown"]);

type Props = {
  analysis: Analysis;
  result: CheckResult;
  /** Rows to mark, from a finding, a click in the table or a click on the map. */
  highlight: number[] | null;
  /** The user picked a row: find it on the map. */
  onPick: (row: number) => void;
  onKind: (column: number, kind: ColumnKind) => void;
  onSwap?: () => void;
  /** How the columns were read, shown above the table. */
  hint: string;
  /** Step to the next (1) or previous (-1) point with the arrow keys while the table has the focus. */
  onStep?: (row: number) => void;
  /** Right-click on a row. */
  onRowMenu?: (at: { x: number; y: number }, row: number) => void;
};

/**
 * Every row of the file, docked under the map. Each column heading says what the checker reads the column as and can
 * be changed. Clicking a row finds the point on the map.
 */
export function PointsTable({ analysis, result, highlight, onPick, onKind, onSwap, hint, onStep, onRowMenu }: Props) {
  const { dataset, columns } = analysis;
  const sev = useMemo(() => severityByRow(result.findings), [result.findings]);
  const [page, setPage] = useState(0);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [height, setHeight] = useState(250);
  const box = useRef<HTMLElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; h: number } | null>(null);
  const rowRefs = useRef(new Map<number, HTMLTableRowElement>());

  const flagged = useMemo(() => [...sev.keys()].sort((a, b) => a - b), [sev]);
  const showFlagged = onlyFlagged && flagged.length > 0;
  const total = showFlagged ? flagged.length : dataset.rows.length;
  const lastPage = Math.max(0, Math.ceil(total / LIMIT) - 1);
  const current = Math.min(page, lastPage);
  const start = current * LIMIT, end = Math.min(start + LIMIT, total);
  const rows = showFlagged ? flagged.slice(start, end) : Array.from({ length: end - start }, (_, i) => start + i);
  const marked = new Set(highlight ?? []);
  const first = highlight?.[0];

  useEffect(() => { setPage(0); }, [dataset]);
  useEffect(() => {
    if (first === undefined) return;
    const index = showFlagged ? flagged.indexOf(first) : first;
    if (index >= 0) setPage(Math.floor(index / LIMIT));
  }, [first, highlight, showFlagged, flagged]);

  useEffect(() => { if (viewport.current) viewport.current.scrollTop = 0; }, [current, showFlagged]);

  // Bring the first marked row into view, for example after a click on the map.
  useEffect(() => {
    if (first === undefined) return;
    rowRefs.current.get(first)?.scrollIntoView?.({ block: "nearest" });
  }, [first, highlight, current]);

  const onTableKey = (e: KeyboardEvent) => {
    // Only from the table itself or a row's line number: the column selects use the arrows themselves.
    if (!onStep || (e.target as HTMLElement).tagName === "SELECT" || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    e.preventDefault();
    const direction = e.key === "ArrowDown" ? 1 : -1;
    const selected = first === undefined ? -1 : rows.indexOf(first);
    let index = selected >= 0 ? start + selected : direction > 0 ? start - 1 : end;
    for (let count = 0; count < total; count++) {
      index = (index + direction + total) % total;
      const row = showFlagged ? flagged[index] : index;
      if (result.points[row]?.lonLat) {
        onStep(row);
        break;
      }
    }
  };

  /** As tall as the map can give up without going under its own minimum, and no taller than the rows need. */
  const room = () => {
    const el = box.current, map = el?.parentElement?.querySelector<HTMLElement>(".ck-mapbox");
    if (!el || !map) return 700;
    return el.offsetHeight + map.offsetHeight - (parseFloat(getComputedStyle(map).minHeight) || 0);
  };
  const maxH = () => {
    const el = box.current, wrap = viewport.current;
    const rowsH = wrap ? [...wrap.children].reduce((sum, c) => sum + (c as HTMLElement).offsetHeight, 0) : 0;
    const natural = el && wrap ? el.offsetHeight - wrap.clientHeight + rowsH : Infinity;
    return Math.max(MIN_H, Math.min(room(), natural));
  };
  // A window made shorter takes the room back, so the page never scrolls past the table.
  useEffect(() => {
    const main = box.current?.parentElement;
    if (!main || typeof ResizeObserver === "undefined") return;
    const fit = () => setHeight((h) => Math.max(MIN_H, Math.min(h, room())));
    const resized = new ResizeObserver(fit);
    resized.observe(main);
    return () => resized.disconnect();
  }, []);
  const clamp = (h: number) => Math.min(maxH(), Math.max(MIN_H, Math.round(h)));
  const onDown = (e: PointerEvent) => {
    drag.current = { y: e.clientY, h: height };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => drag.current && setHeight(clamp(drag.current.h + drag.current.y - e.clientY));
  const onUp = () => (drag.current = null);
  const onGripKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 96 : 24;
    const next = e.key === "ArrowUp" ? height + step : e.key === "ArrowDown" ? height - step : e.key === "Home" ? MIN_H : e.key === "End" ? maxH() : null;
    if (next === null) return;
    e.preventDefault();
    setHeight(clamp(next));
  };

  return (
    <section ref={box} className="pts" aria-label="Points" data-hidden={hidden || undefined} style={hidden ? undefined : { height }}>
      <div
        className="pts-grip"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize the points table"
        aria-valuemin={MIN_H}
        aria-valuemax={maxH()}
        aria-valuenow={height}
        tabIndex={hidden ? -1 : 0}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onGripKey}
      >
        <span />
      </div>
      <div className="pts-head">
        <strong>Points ({dataset.rows.length})</strong>
        <span className="note">{hint}</span>
        <div className="pts-tools">
          {flagged.length > 0 && flagged.length < dataset.rows.length && !hidden && (
            <label className="inline">
              <input type="checkbox" checked={onlyFlagged} onChange={(e) => { setOnlyFlagged(e.target.checked); setPage(0); }} /> Only rows with findings ({flagged.length} of {dataset.rows.length})
            </label>
          )}
          {lastPage > 0 && !hidden && <>
            <button className="link" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous rows</button>
            <span className="note" role="status">{start + 1 === end ? `Row ${end}` : `Rows ${start + 1}–${end}`} of {total}</span>
            <button className="link" disabled={current === lastPage} onClick={() => setPage(current + 1)}>Next rows</button>
          </>}
          {onSwap && !hidden && <button className="link" onClick={onSwap}>Swap northing and easting</button>}
          <button className="link" aria-expanded={!hidden} onClick={() => setHidden(!hidden)}>{hidden ? "Show" : "Hide"}</button>
        </div>
      </div>
      <div ref={viewport} className="pts-wrap" tabIndex={0} role="group" aria-label="Rows of the file" onKeyDown={onTableKey}>
        <table className="pt">
          <thead>
            <tr>
              <th scope="col">Line</th>
              {columns.map((c) => {
                const head = dataset.headers?.[c.index];
                return (
                  <th scope="col" key={c.index} title={c.evidence} className={NUMERIC.has(c.kind) ? "num" : undefined}>
                    {head && <span className="pt-src">{head}</span>}
                    <select aria-label={`${head ? `"${head}"` : `Column ${c.index + 1}`} holds`} value={c.kind} onChange={(e) => onKind(c.index, e.target.value as ColumnKind)}>
                      {KINDS.map((k) => <option key={k.value} value={k.value}>{k.text}</option>)}
                    </select>
                  </th>
                );
              })}
              <th scope="col">Findings</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((i) => {
              const s = sev.get(i);
              const plotted = !!result.points[i]?.lonLat;
              const cls = [s ? `f-${s.severity}` : "", marked.has(i) ? "sel" : "", plotted ? "" : "nopos"].filter(Boolean).join(" ");
              return (
                <tr
                  key={i}
                  ref={(el) => { if (el) rowRefs.current.set(i, el); else rowRefs.current.delete(i); }}
                  className={cls || undefined}
                  onClick={plotted ? () => onPick(i) : undefined}
                  onContextMenu={onRowMenu ? (e) => {
                    e.preventDefault();
                    // Opened from the keyboard's menu key there is no pointer position, so use the row's.
                    const r = e.currentTarget.getBoundingClientRect();
                    onRowMenu(e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : { x: r.left + 40, y: r.bottom - 4 }, i);
                  } : undefined}
                >
                  <td>
                    {plotted ? (
                      <button className="link" onClick={(e) => { e.stopPropagation(); onPick(i); }} aria-label={`Show line ${dataset.lines[i]} on the map`}>
                        {dataset.lines[i]}
                      </button>
                    ) : (
                      dataset.lines[i]
                    )}
                  </td>
                  {columns.map((c) => <td key={c.index} className={NUMERIC.has(c.kind) ? "num" : undefined}>{dataset.rows[i][c.index] ?? ""}</td>)}
                  <td className="pt-rules">{s ? s.rules.join(", ") : ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
