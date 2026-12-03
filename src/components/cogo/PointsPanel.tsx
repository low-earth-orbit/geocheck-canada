"use client";

import { useState } from "react";
import { newId, type CogoLabel, type KnownPoint, type PointsResult } from "@/lib/cogo/job";
import { pointsFromText } from "@/lib/cogo/output";
import type { EN } from "@/lib/cogo/reduce";
import { TO_M, UNIT_SHORT } from "@/lib/cogo/units";
import { plural } from "./fmt";

/** `clash`: a known point has the same name and is used instead, either as this point's copy or with other coordinates. */
export type ComputedPoint = { name: string; en: EN; clash?: "copied" | "differs" };

type Props = {
  label: CogoLabel;
  points: KnownPoint[];
  resolved: PointsResult;
  computed: ComputedPoint[];
  adjusted: boolean;
  onChange: (points: KnownPoint[]) => void;
  onPasted: (points: KnownPoint[], label: Partial<CogoLabel>, notes: string[]) => string | undefined;
  onCopy: (p: ComputedPoint) => void;
};

const H_HEAD: Record<CogoLabel["heights"], string> = { h: "h", CGVD2013: "H", CGVD28: "H", "": "Height" };

/** Known points as a table of inputs; computed points under it, read-only. */
export function PointsPanel({ label, points, resolved, computed, adjusted, onChange, onPasted, onCopy }: Props) {
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [pasteError, setPasteError] = useState("");
  const u = UNIT_SHORT[label.coordUnits];
  const k = TO_M[label.coordUnits];
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const leave = (id: string) => { if (!left.has(id)) setLeft(new Set(left).add(id)); };
  const set = (id: string, patch: Partial<KnownPoint>) => onChange(points.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const add = () => {
    const id = newId("p");
    onChange([...points, { id, name: "", code: "", e: "", n: "", h: "" }]);
    setTimeout(() => document.getElementById(`pt-${id}-name`)?.focus(), 0);
  };
  const read = () => {
    const r = pointsFromText(text);
    if (r.error) { setPasteError(r.error); return; }
    const conflict = onPasted(r.points, r.label, r.notes);
    if (conflict) { setPasteError(conflict); return; }
    setPasting(false);
    setText("");
    setPasteError("");
  };

  const input = (p: KnownPoint, i: number, f: "name" | "e" | "n" | "h" | "code", name: string, decimal = false) => {
    const id = `pt-${p.id}-${f}`;
    // A blank field isn't an error until it has been left blank; a wrong value is one as soon as it's typed.
    const err = p[f].trim() || left.has(id) ? resolved.errors[id] : undefined;
    return (
      <>
        <input
          id={id}
          type="text"
          inputMode={decimal ? "decimal" : undefined}
          spellCheck={false}
          aria-label={`Point ${i + 1} ${name}`}
          aria-invalid={!!err}
          aria-describedby={err ? `${id}-err` : undefined}
          value={p[f]}
          onChange={(e) => set(p.id, { [f]: e.target.value })}
          onBlur={() => leave(id)}
        />
        {/* Kept when empty, so a message arriving doesn't make the row taller. */}
        <span id={`${id}-err`} className={err ? "field-error" : "echo"}>{err}</span>
      </>
    );
  };

  return (
    <div className="cogo-points">
      <p className="note">Known points: control, found monuments, anything not computed here. Coordinates in {u}.</p>
      {points.length > 0 && (
        <div className="cogo-tablewrap">
          <table className="cogo-input-table stack">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Easting ({u})</th>
                <th scope="col">Northing ({u})</th>
                <th scope="col">{H_HEAD[label.heights]} ({u})</th>
                <th scope="col">Code</th>
                <th scope="col"><span className="sr-only">Delete</span></th>
              </tr>
            </thead>
            <tbody>
              {points.map((p, i) => (
                <tr key={p.id}>
                  <td data-l="Name">{input(p, i, "name", "name")}</td>
                  <td data-l={`Easting (${u})`}>{input(p, i, "e", "easting", true)}</td>
                  <td data-l={`Northing (${u})`}>{input(p, i, "n", "northing", true)}</td>
                  <td data-l={`${H_HEAD[label.heights]} (${u})`}>{input(p, i, "h", "height", true)}</td>
                  <td data-l="Code">{input(p, i, "code", "code")}</td>
                  <td data-l="">
                    <button className="link danger cogo-del" aria-label={`Delete point ${p.name || i + 1}`} title={`Delete point ${p.name || i + 1}`} onClick={() => onChange(points.filter((x) => x.id !== p.id))}>
                      {/* × beside the inputs on wide screens, the word on stacked phone cards. */}
                      <span className="cogo-del-x" aria-hidden="true">×</span>
                      <span className="cogo-del-t" aria-hidden="true">Delete</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="btns">
        <button onClick={add}>Add a point</button>
        <button aria-expanded={pasting} aria-controls="cogo-paste" onClick={() => setPasting((v) => !v)}>Paste points</button>
      </p>
      {pasting && (
        <div className="io" id="cogo-paste">
          <label htmlFor="cogo-paste-text">Points to add (a checker CSV, or point, northing, easting, height, code)</label>
          <textarea
            id="cogo-paste-text"
            rows={6}
            spellCheck={false}
            value={text}
            aria-describedby={pasteError ? "cogo-paste-err" : undefined}
            placeholder={"Point,Northing,Easting,Ellipsoidal height,Code\nA,7494445.570,2506146.094,96.2,CONTROL"}
            onChange={(e) => setText(e.target.value)}
          />
          {pasteError && <p id="cogo-paste-err" className="field-error" role="alert">{pasteError}</p>}
          <p className="btns">
            <button className="primary" onClick={read} disabled={!text.trim()}>Add these points</button>
            <button onClick={() => { setPasting(false); setPasteError(""); }}>Cancel</button>
          </p>
        </div>
      )}

      {computed.length > 0 && (
        <>
          <h3>Computed {adjusted ? "(adjusted)" : ""}</h3>
          <p className="note">From the traverse. They recompute when a leg changes; copy one to make it a known point you can edit.</p>
          <div className="cogo-tablewrap">
            <table className="stack cogo-computed">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Easting ({u})</th>
                  <th scope="col">Northing ({u})</th>
                  <th scope="col"><span className="sr-only">Copy</span></th>
                </tr>
              </thead>
              <tbody>
                {computed.map((c) => (
                  <tr key={c.name}>
                    <td data-l="Name">
                      {c.name} <span className="tag">computed</span>
                      {c.clash === "copied" && <span className="echo">Copied to known points.</span>}
                      {c.clash === "differs" && <span className="field-error">The known point {c.name} has other coordinates; the known one is used.</span>}
                    </td>
                    <td data-l={`Easting (${u})`}>{(c.en[0] / k).toFixed(3)}</td>
                    <td data-l={`Northing (${u})`}>{(c.en[1] / k).toFixed(3)}</td>
                    <td data-l="">{c.clash !== "copied" && <button className="link" aria-label={`Copy ${c.name} as a known point`} onClick={() => onCopy(c)}>Copy as known</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {resolved.list.length > 0 && <p className="note">{plural(resolved.list.length, "known point")}{computed.length ? `, ${computed.length} computed` : ""}.</p>}
    </div>
  );
}
