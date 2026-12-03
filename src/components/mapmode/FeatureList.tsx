"use client";

import { useEffect, useRef, useState } from "react";
import type { Crs } from "@/lib/geo/crs";
import { dmsAngle, ellipsoidalArea, gridArea, segments } from "@/lib/geo/measure";
import { MAX_HEIGHT_VERTICES, type MapFeature } from "@/lib/mapmode/features";
import { ActionsMenu } from "@/components/ActionsMenu";

const m = (v: number | undefined, dp = 2) => (v === undefined ? "—" : `${v.toFixed(dp)} m`);
const area = (a: number) => (a >= 10000 ? `${(a / 10000).toFixed(4)} ha` : `${a.toFixed(1)} m²`);
const KIND: Record<MapFeature["kind"], string> = { pin: "Pin", line: "Line", shape: "Area" };

type Props = {
  features: MapFeature[];
  crs: Crs;
  selectedId: string | null;
  checked: Set<string>;
  /** Ellipsoidal height h at a feature's vertex, when known (for ground distances). */
  hAt: (f: MapFeature, i: number) => number | undefined;
  onSelect: (id: string) => void;
  onCheck: (id: string, on: boolean) => void;
  onRename: (id: string, patch: { name?: string; code?: string }) => void;
  onDelete: (id: string) => void;
  onShow: (f: MapFeature) => void;
  /** Phones: one Actions menu per row instead of three buttons. */
  compact?: boolean;
};

/** Name and code as text; Rename opens the two fields, Done closes them. */
function RenameForm({ f, onRename, onDone }: { f: MapFeature; onRename: Props["onRename"]; onDone: () => void }) {
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  return (
    <form className="mm-rename" onSubmit={(e) => { e.preventDefault(); onDone(); }}>
      <div>
        <label htmlFor={`mm-name-${f.id}`}>Name</label>
        <input ref={first} id={`mm-name-${f.id}`} type="text" value={f.name} onChange={(e) => onRename(f.id, { name: e.target.value })} />
      </div>
      <div>
        <label htmlFor={`mm-code-${f.id}`}>Code</label>
        <input id={`mm-code-${f.id}`} type="text" placeholder="e.g. IP, FENCE" value={f.code} onChange={(e) => onRename(f.id, { code: e.target.value })} />
      </div>
      <button type="submit" className="primary">Done</button>
    </form>
  );
}

export function FeatureList({ features, crs, selectedId, checked, hAt, onSelect, onCheck, onRename, onDelete, onShow, compact }: Props) {
  const [renaming, setRenaming] = useState<string | null>(null);
  if (!features.length) return <p className="note">Nothing drawn yet. Choose the Point, Line or Area tool to drop pins and draw.</p>;
  const grid = crs.kind === "projected";
  return (
    <ol className="mm-list">
      {features.map((f) => {
        const ring = f.kind === "shape" ? [...f.coords, f.coords[0]] : f.coords;
        const heights = f.coords.map((_, i) => hAt(f, i));
        const missing = heights.filter((h) => h === undefined).length;
        const seg = f.kind === "pin" ? [] : segments(ring, crs, f.kind === "shape" ? [...heights, heights[0]] : heights);
        const sum = (k: "ellipsoidal" | "grid" | "ground") => (seg.every((s) => s[k] !== undefined) ? seg.reduce((t, s) => t + s[k]!, 0) : undefined);
        const show = () => { onSelect(f.id); onShow(f); };
        return (
          <li key={f.id} className={`mm-item${f.id === selectedId ? " mm-selected" : ""}`}>
            <div className="mm-item-head">
              <input type="checkbox" aria-label={`Include ${f.name} in export`} checked={checked.has(f.id)} onChange={(e) => onCheck(f.id, e.target.checked)} />
              <span className="grow" title={f.code ? `${f.name} ${f.code}` : f.name}>
                <span className="mm-kind">{KIND[f.kind]}</span>
                <span className="mm-item-name">{f.name}</span>
                {f.code && <span className="mm-item-code">{f.code}</span>}
              </span>
              {compact ? (
                <ActionsMenu
                  name={f.name}
                  items={[
                    { text: "Show", run: show },
                    { text: "Rename…", run: () => setRenaming(f.id) },
                    "-",
                    { text: "Delete", label: `Delete ${f.name}`, danger: true, run: () => onDelete(f.id) },
                  ]}
                />
              ) : (
                <span className="mm-acts">
                  <button className="link" onClick={show}>Show</button>
                  <button className="link" aria-expanded={renaming === f.id} aria-label={`Rename ${f.name}`} onClick={() => setRenaming(renaming === f.id ? null : f.id)}>Rename</button>
                  <button className="link danger" aria-label={`Delete ${f.name}`} onClick={() => onDelete(f.id)}>Delete</button>
                </span>
              )}
            </div>
            {renaming === f.id && <RenameForm f={f} onRename={onRename} onDone={() => setRenaming(null)} />}
            {f.kind !== "pin" && (
              <>
                <p className="mm-totals">
                  {f.kind === "shape" ? "Perimeter" : "Length"}: {m(sum("ellipsoidal"))} on the ellipsoid
                  {grid ? `, ${m(sum("grid"))} on the grid` : ""}, {sum("ground") !== undefined ? `${m(sum("ground"))} at ground level` : `ground distance needs heights at ${missing} more ${missing === 1 ? "vertex" : "vertices"}`}
                </p>
                {missing > 0 && f.coords.length > MAX_HEIGHT_VERTICES && (
                  <p className="note">The map requests heights for the first {MAX_HEIGHT_VERTICES} vertices of each feature. CSV includes every vertex and the heights available at export.</p>
                )}
                {f.kind === "shape" && (
                  <p className="mm-totals">
                    Area: {area(ellipsoidalArea(f.coords).area)} on the ellipsoid{grid ? `, ${area(gridArea(crs, f.coords))} on the grid` : ""}
                  </p>
                )}
                <details>
                  <summary>Segments</summary>
                  <table className="mm-seg">
                    <thead>
                      <tr><th>From–to</th><th>Ellipsoid</th>{grid && <th>Grid</th>}<th>Ground</th>{grid && <th>Grid bearing</th>}<th>Azimuth</th></tr>
                    </thead>
                    <tbody>
                      {seg.map((s) => (
                        <tr key={s.from}>
                          <td>{s.from + 1}–{(s.to % f.coords.length) + 1}</td>
                          <td>{m(s.ellipsoidal)}</td>
                          {grid && <td>{m(s.grid)}</td>}
                          <td>{m(s.ground)}</td>
                          {grid && <td>{dmsAngle(s.bearing!, 0)}</td>}
                          <td>{dmsAngle(s.azimuth, 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}
