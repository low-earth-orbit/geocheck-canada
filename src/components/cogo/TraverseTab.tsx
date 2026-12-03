"use client";

import { useState, type KeyboardEvent, type ReactNode } from "react";
import { dms, parseAngleRight, parseBearing, parseDeflection, quadrant, seconds, type Parsed } from "@/lib/cogo/angles";
import { DIR_KINDS, DIST_KINDS, emptyLeg, isAngleKind, type CogoLabel, type DirKind, type DistKind, type Leg, type TraverseSpec } from "@/lib/cogo/job";
import { activeLegs, legNames, type TraverseResult } from "@/lib/cogo/traverse";
import { parseLength, showLength, TO_M, UNIT_SHORT } from "@/lib/cogo/units";
import type { Crs } from "@/lib/geo/crs";
import { ActionsMenu } from "../ActionsMenu";
import { AngularTolerance, V } from "./Formulas";
import { brg, len, plural, signed } from "./fmt";
import { ReductionSteps, type EndHeight } from "./Steps";

type Props = {
  label: CogoLabel;
  spec: TraverseSpec;
  known: string[];
  result: TraverseResult;
  crs?: Crs;
  /** Heights at each station for the steps (h, and H and N when converted). */
  heightOf: (name: string) => EndHeight;
  onChange: (t: TraverseSpec) => void;
};

const dirShort: Record<DirKind, string> = { "angle-right": "angle right", deflection: "deflection", grid: "grid bearing", true: "true azimuth" };
const distShort: Record<DistKind, string> = { ground: "ground", grid: "grid" };

function parseDir(text: string, kind: DirKind, label: CogoLabel): Parsed {
  if (kind === "angle-right") return parseAngleRight(text, label.angleFormat);
  if (kind === "deflection") return parseDeflection(text, label.angleFormat);
  return parseBearing(text, label.angleFormat);
}
const echoDir = (p: Parsed, kind: DirKind) => (p.ok ? (kind === "deflection" ? `${dms(Math.abs(p.deg))} ${p.deg < 0 ? "L" : "R"}` : dms(p.deg)) : "");

export function TraverseTab({ label, spec, known, result, crs, heightOf, onChange }: Props) {
  const [kindsFor, setKindsFor] = useState<string | null>(null);
  const [stepsFor, setStepsFor] = useState(0);
  const set = (patch: Partial<TraverseSpec>) => onChange({ ...spec, ...patch });
  const setLeg = (id: string, patch: Partial<Leg>) => set({ legs: spec.legs.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
  const active = activeLegs(spec.legs);
  const names = legNames({ label, traverse: spec } as never);
  const kindOf = (l: Leg) => ({ dir: l.dirKind ?? label.dirKind, dist: l.distKind ?? label.distKind });
  const firstAngle = spec.legs[0] && isAngleKind(kindOf(spec.legs[0]).dir);
  const anyAngle = spec.legs.some((l) => isAngleKind(kindOf(l).dir));
  const closingName = spec.kind === "loop" ? spec.start : spec.end;
  const err = result.errors;
  const u = UNIT_SHORT[label.distUnits];
  // The start and closing points are asked for quietly until they are touched or a leg is typed, so a blank job
  // doesn't open with errors.
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const touch = (id: string) => { if (!touched.has(id)) setTouched(new Set(touched).add(id)); };
  const typed = spec.legs.some((l) => l.dir.trim() || l.dist.trim());
  const selectErr = (id: string, key?: string) => (key && (typed || touched.has(id)) ? err[key] : undefined);

  const focusLeg = (id: string) => setTimeout(() => document.getElementById(`leg-${id}-to`)?.focus(), 0);
  const addLeg = (at = spec.legs.length) => {
    const l = emptyLeg();
    set({ legs: [...spec.legs.slice(0, at), l, ...spec.legs.slice(at)] });
    focusLeg(l.id);
  };
  const onLastCell = (e: KeyboardEvent, i: number) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (i === spec.legs.length - 1) addLeg();
    else focusLeg(spec.legs[i + 1].id);
  };

  const select = (id: string, text: string, value: string, onPick: (v: string) => void, describe?: string) => {
    const e = selectErr(id, describe);
    return (
      <div>
        <label htmlFor={id}>{text}</label>
        <select id={id} value={value} aria-invalid={!!e} aria-describedby={e ? `${id}-err` : undefined} onChange={(ev) => { touch(id); onPick(ev.target.value); }} onBlur={() => touch(id)}>
          <option value="">Choose…</option>
          {known.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        {/* The line under the field is kept even when empty, so a message arriving doesn't push the form down. */}
        <span id={`${id}-err`} className={e ? "field-error" : "echo"}>{e}</span>
      </div>
    );
  };
  const textField = (id: string, text: string, value: string, onType: (v: string) => void, errKey: string, echo?: ReactNode, mode: "text" | "decimal" = "text") => (
    <div>
      <label htmlFor={id}>{text}</label>
      <input id={id} type="text" inputMode={mode} spellCheck={false} value={value} aria-invalid={!!err[errKey]} aria-describedby={`${id}-echo`} onChange={(e) => onType(e.target.value)} />
      <span id={`${id}-echo`} className={err[errKey] ? "field-error" : "echo"}>{err[errKey] ?? echo ?? ""}</span>
    </div>
  );
  const bearingKind = (id: string, value: "grid" | "true", onPick: (v: "grid" | "true") => void) => (
    <div>
      <label htmlFor={id}>Kind</label>
      <select id={id} value={value} onChange={(e) => onPick(e.target.value as "grid" | "true")}>
        <option value="grid">Grid bearing</option>
        <option value="true">True azimuth</option>
      </select>
    </div>
  );
  const bearingEcho = (t: string) => { const p = parseBearing(t, label.angleFormat); return p.ok ? `= ${dms(p.deg)}` : ""; };

  // ---- Legs ----
  const legInput = (l: Leg, i: number, f: "to" | "dir" | "dist", name: string, extra: { mode?: "decimal"; echo?: string; last?: boolean; kind?: string } = {}) => {
    const id = `leg-${l.id}-${f}`;
    const e = err[id];
    return (
      <>
        <input
          id={id}
          type="text"
          spellCheck={false}
          inputMode={extra.mode}
          aria-label={`Leg ${i + 1} ${name}`}
          aria-invalid={!!e}
          aria-describedby={e || extra.echo || extra.kind ? `${id}-echo` : undefined}
          value={l[f]}
          placeholder={f === "to" ? `T${i + 1}` : undefined}
          onChange={(ev) => setLeg(l.id, { [f]: ev.target.value })}
          onKeyDown={extra.last ? (ev) => onLastCell(ev, i) : undefined}
        />
        {/* A leg's own direction or distance type, set from its Actions menu, sits with the value it applies to. */}
        <span id={`${id}-echo`} className={e ? "field-error" : "echo"}>{extra.kind && <span className="tag">{extra.kind}</span>}{e ?? extra.echo}</span>
      </>
    );
  };
  const distEcho = (l: Leg) => {
    if (label.distUnits === "m") return undefined;
    const p = parseLength(l.dist, label.distUnits);
    return p.ok ? `= ${p.m.toFixed(3)} m` : undefined;
  };

  // ---- Results ----
  const r = result;
  const lin = r.linear, ang = r.angular;
  // K√n written as math, so the root's bar covers n (a bare "√4" reads as plain text).
  const toleranceText = ang && Number.isFinite(ang.toleranceSec)
    ? <>allowed ±{ang.toleranceSec.toFixed(1)}″ <AngularTolerance k={spec.tolerance} n={ang.count} brackets /></>
    : "no tolerance set";
  const kC = TO_M[label.coordUnits];
  const cu = UNIT_SHORT[label.coordUnits];
  const linText = (l: NonNullable<TraverseResult["linear"]>) => l.length < 0.0005 ? "under 0.5 mm" :
    `${l.length.toFixed(3)} m toward ${brg(l.bearing, "dms")} (ΔE ${signed(l.dE)}, ΔN ${signed(l.dN)})`;
  const ratioText = (l: NonNullable<TraverseResult["linear"]>) =>
    l.length < 0.0005
      ? `closes to the millimetre (${l.perimeterKind} perimeter ${l.perimeter.toFixed(3)} m)`
      : `1 : ${Math.round(l.ratio).toLocaleString("en-CA")} (${l.perimeterKind} perimeter ${l.perimeter.toFixed(3)} m)`;
  const stepLeg = r.legs[Math.min(stepsFor, r.legs.length - 1)];

  const kindsRow = (l: Leg, i: number) => (
    <tr key={`${l.id}-k`} className="lf-edit cogo-kinds">
      <td colSpan={5}>
        <div className="cl-two">
          <div>
            <label htmlFor={`k-dir-${l.id}`}>Leg {i + 1} direction kind</label>
            <select id={`k-dir-${l.id}`} value={l.dirKind ?? ""} onChange={(e) => setLeg(l.id, { dirKind: (e.target.value || undefined) as DirKind | undefined })}>
              <option value="">As the label ({dirShort[label.dirKind]})</option>
              {DIR_KINDS.map((k) => <option key={k.id} value={k.id}>{k.text}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`k-dist-${l.id}`}>Leg {i + 1} distance kind</label>
            <select id={`k-dist-${l.id}`} value={l.distKind ?? ""} onChange={(e) => setLeg(l.id, { distKind: (e.target.value || undefined) as DistKind | undefined })}>
              <option value="">As the label ({distShort[label.distKind]})</option>
              {DIST_KINDS.map((k) => <option key={k.id} value={k.id}>{k.text}</option>)}
            </select>
          </div>
        </div>
        <div className="btns"><button className="primary" onClick={() => setKindsFor(null)}>Done</button></div>
      </td>
    </tr>
  );

  const cell = (l: string, c: ReactNode, cls?: string) => <td data-l={l} className={cls}>{c}</td>;

  return (
    <section aria-label="Traverse">
      <h2>Traverse</h2>
      <div className="cogo-setup">
        <fieldset className="cogo-kind">
          <legend>Kind</legend>
          <label className="choice"><input type="radio" name="tv-kind" checked={spec.kind === "link"} onChange={() => set({ kind: "link" })} /> <span>Link: closes on a second known point</span></label>
          <label className="choice"><input type="radio" name="tv-kind" checked={spec.kind === "loop"} onChange={() => set({ kind: "loop" })} /> <span>Loop: closes on its start</span></label>
        </fieldset>
        <div className="cogo-grid">
          {select("tv-start", "Start at", spec.start, (v) => set({ start: v }), "start")}
          {spec.kind === "link" && select("tv-end", "Closes on", spec.end, (v) => set({ end: v }), "end")}
        </div>
        {firstAngle && (
          <fieldset>
            <legend>Orientation of the first leg</legend>
            <label className="choice"><input type="radio" name="tv-orient" checked={spec.orient === "backsight"} onChange={() => set({ orient: "backsight" })} /> <span>Backsight to a known point</span></label>
            <label className="choice"><input type="radio" name="tv-orient" checked={spec.orient === "bearing"} onChange={() => set({ orient: "bearing" })} /> <span>A bearing for the first leg</span></label>
            <div className="cogo-grid">
              {spec.orient === "backsight"
                ? select("tv-bs", "Backsight", spec.backsight, (v) => set({ backsight: v }), "backsight")
                : (
                  <>
                    {textField("tv-sb", "Bearing of leg 1", spec.startBearing, (v) => set({ startBearing: v }), "startBearing", bearingEcho(spec.startBearing))}
                    {bearingKind("tv-sbk", spec.startBearingKind, (v) => set({ startBearingKind: v }))}
                  </>
                )}
            </div>
          </fieldset>
        )}
      </div>

      <h3>Legs</h3>
      <p className="note">
        Directions are {dirShort[label.dirKind]}s and distances {distShort[label.distKind]} in {u}, as the label says. Enter in a distance adds a leg.
      </p>
      <div className="cogo-tablewrap">
        <table className="cogo-input-table cogo-legs stack">
          <thead>
            <tr>
              <th scope="col">Leg</th>
              <th scope="col">To</th>
              <th scope="col">Direction</th>
              <th scope="col">Distance ({u})</th>
              <th scope="col"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {spec.legs.map((l, i) => {
              const k = kindOf(l);
              const closing = i === active.length - 1 && !!closingName.trim();
              const p = parseDir(l.dir, k.dir, label);
              const fromBearing = i === 0 && firstAngle && spec.orient === "bearing";
              return [
                <tr key={l.id} className={l.curve ? "is-curve" : undefined}>
                  {cell("Leg", i + 1)}
                  {cell("To", closing ? <span className="cogo-closing">{names[i]} <span className="tag">closing</span></span> : legInput(l, i, "to", "to"))}
                  {cell(
                    l.curve ? "Tangent direction" : "Direction",
                    fromBearing ? <span className="note">From the start bearing</span> : legInput(l, i, "dir", l.curve ? "tangent direction" : "direction", { echo: l.dir.trim() && p.ok ? `= ${echoDir(p, k.dir)}${k.dir === "true" && !l.dirKind ? " true" : ""}` : undefined, kind: l.dirKind && dirShort[l.dirKind] }),
                  )}
                  {cell(
                    l.curve ? (l.curve.by === "arc" ? "Arc length" : "Chord") : `Distance (${u})`,
                    <>
                      {legInput(l, i, "dist", l.curve ? (l.curve.by === "arc" ? "arc length" : "chord") : "distance", { mode: "decimal", echo: distEcho(l), last: !l.curve, kind: l.distKind && `${distShort[l.distKind]} distance` })}
                      {l.curve && (
                        <div className="cogo-curve">
                          <label htmlFor={`leg-${l.id}-radius`}>Radius</label>
                          <input
                            id={`leg-${l.id}-radius`}
                            type="text"
                            inputMode="decimal"
                            value={l.curve.radius}
                            aria-invalid={!!err[`leg-${l.id}-radius`]}
                            aria-describedby={err[`leg-${l.id}-radius`] ? `leg-${l.id}-radius-echo` : undefined}
                            onChange={(e) => setLeg(l.id, { curve: { ...l.curve!, radius: e.target.value } })}
                            onKeyDown={(e) => onLastCell(e, i)}
                          />
                          <label htmlFor={`leg-${l.id}-by`} className="sr-only">Leg {i + 1} distance is</label>
                          <select id={`leg-${l.id}-by`} value={l.curve.by} onChange={(e) => setLeg(l.id, { curve: { ...l.curve!, by: e.target.value as "arc" | "chord" } })}>
                            <option value="arc">Arc length</option>
                            <option value="chord">Chord</option>
                          </select>
                          <label htmlFor={`leg-${l.id}-side`} className="sr-only">Leg {i + 1} curves</label>
                          <select id={`leg-${l.id}-side`} value={l.curve.side} onChange={(e) => setLeg(l.id, { curve: { ...l.curve!, side: e.target.value as "L" | "R" } })}>
                            <option value="R">Curves right</option>
                            <option value="L">Curves left</option>
                          </select>
                          {err[`leg-${l.id}-radius`] && <span id={`leg-${l.id}-radius-echo`} className="field-error">{err[`leg-${l.id}-radius`]}</span>}
                        </div>
                      )}
                    </>,
                  )}
                  {cell(
                    "",
                    <ActionsMenu
                      name={`leg ${i + 1}`}
                      items={[
                        // This leg; more legs; then the one that removes, in red after a divider.
                        kindsFor === l.id
                          ? { text: "Hide the kind settings", run: () => setKindsFor(null) }
                          : { text: "Change direction or distance kind…", run: () => setKindsFor(l.id) },
                        l.curve
                          ? { text: "Make it straight", run: () => setLeg(l.id, { curve: undefined }) }
                          : { text: "Make it a curve", run: () => setLeg(l.id, { curve: { radius: "", by: "arc", side: "R" } }) },
                        "-",
                        { text: "Insert a leg above", run: () => addLeg(i) },
                        { text: "Insert a leg below", run: () => addLeg(i + 1) },
                        "-",
                        spec.legs.length > 1
                          ? { text: "Delete leg", label: `Delete leg ${i + 1}`, danger: true, run: () => set({ legs: spec.legs.filter((x) => x.id !== l.id) }) }
                          : { text: "Clear leg", label: `Clear leg ${i + 1}`, danger: true, run: () => set({ legs: [emptyLeg()] }) },
                      ]}
                    />,
                  )}
                </tr>,
                kindsFor === l.id ? kindsRow(l, i) : null,
              ];
            })}
          </tbody>
        </table>
      </div>
      <p className="btns"><button onClick={() => addLeg()}>Add a leg</button></p>
      <p className="note">
        A curve leg: the direction is the tangent at its start, the distance is the arc length or the chord, and it becomes a chord bearing and chord
        distance. The next angle is turned from the chord.
      </p>

      {anyAngle && (
        <div className="cogo-closing-setup">
          <h3>Closing</h3>
          <div className="cogo-grid">
            {textField(
              "tv-close",
              `Closing angle at ${closingName || "the closing point"} (${dirShort[kindOf(active.at(-1) ?? spec.legs[0]).dir]})`,
              spec.closeAngle,
              (v) => set({ closeAngle: v }),
              "closeAngle",
              (() => { const k = kindOf(active.at(-1) ?? spec.legs[0]).dir; const p = parseDir(spec.closeAngle, k, label); return spec.closeAngle.trim() && p.ok ? `= ${echoDir(p, k)}` : "Optional: without it there is no angular check."; })(),
            )}
            {textField("tv-tol", "Allowed misclosure K (seconds)", spec.tolerance, (v) => set({ tolerance: v }), "tolerance", <>The angles may close within <AngularTolerance /> seconds for <V v="n" /> angles. Take <V v="K" /> from your standard: no provincial value is assumed.</>, "decimal")}
          </div>
          {spec.kind === "loop" ? (
            <p className="note">Turned to {spec.orient === "backsight" ? `the backsight, ${spec.backsight || "not chosen yet"}` : `the first new point, ${names[0]}`}.</p>
          ) : (
            <fieldset>
              <legend>Turned to</legend>
              <label className="choice"><input type="radio" name="tv-closeto" checked={spec.closeTo === "point"} onChange={() => set({ closeTo: "point" })} /> <span>A known foresight point</span></label>
              <label className="choice"><input type="radio" name="tv-closeto" checked={spec.closeTo === "bearing"} onChange={() => set({ closeTo: "bearing" })} /> <span>A line of known bearing</span></label>
              <div className="cogo-grid">
                {spec.closeTo === "point"
                  ? select("tv-fs", "Foresight", spec.closePoint, (v) => set({ closePoint: v }), "closePoint")
                  : (
                    <>
                      {textField("tv-cb", "Known bearing", spec.closeBearing, (v) => set({ closeBearing: v }), "closeBearing", bearingEcho(spec.closeBearing))}
                      {bearingKind("tv-cbk", spec.closeBearingKind, (v) => set({ closeBearingKind: v }))}
                    </>
                  )}
              </div>
            </fieldset>
          )}
        </div>
      )}

      <h3>Result</h3>
      {r.blocked ? (
        <div className="status warning" role="status"><span className="dot meh" aria-hidden="true" /><span>{r.blocked}</span></div>
      ) : Object.keys(err).length ? (
        <div className="status warning" role="status"><span className="dot meh" aria-hidden="true" /><span>{Object.keys(err).length === 1 ? "1 field needs" : `${Object.keys(err).length} fields need`} attention: {Object.values(err)[0]}</span></div>
      ) : !lin ? (
        <p className="note">Enter the legs to see the misclosure.</p>
      ) : (
        <>
          <div className={`status ${ang && !ang.ok ? "error" : ""}`} role="status">
            <span>
              <strong>{(r.rawLinear ?? lin).length < 0.0005 ? "Closes to the millimetre." : `Precision ${ratioText(r.rawLinear ?? lin)}.`}</strong>{" "}
              {ang ? `Angular misclosure ${seconds(ang.misclosureSec, 1)}, ${ang.ok ? "within" : "over"} the tolerance.` : "No angular check."}
            </span>
          </div>
          <table className="kv cogo-results" aria-label="Misclosure">
            <tbody>
              {ang && (
                <tr>
                  <th scope="row">Angular misclosure</th>
                  <td>
                    <span className={ang.ok ? "ok" : "bad"}>{seconds(ang.misclosureSec, 2)}</span> over {plural(ang.count, "angle")}; {toleranceText}
                    <span className="src">Computed minus known direction at {closingName}{ang.kind === "grid" ? ", compared on the grid" : ", as geodetic azimuths"}.</span>
                  </td>
                </tr>
              )}
              {r.rawLinear && spec.adjusted && r.rawAngular && (
                <tr><th scope="row">Linear, as observed</th><td>{linText(r.rawLinear)}</td></tr>
              )}
              <tr>
                <th scope="row">{spec.adjusted && r.rawAngular ? "Linear, angles balanced" : "Linear misclosure"}</th>
                <td>{linText(lin)}<span className="src">Computed minus known position of {closingName}.</span></td>
              </tr>
              <tr><th scope="row">Precision</th><td>{ratioText(r.rawLinear ?? lin)}{spec.adjusted && r.rawAngular && <span className="src">From the misclosure as observed, before any adjustment.</span>}</td></tr>
              {r.area && (
                <tr>
                  <th scope="row">Area</th>
                  <td>
                    {r.area.grid.toFixed(2)} m² on the grid{r.area.ground !== undefined && <>; {r.area.ground.toFixed(2)} m² at the ground ({(r.area.ground / 10000).toFixed(4)} ha)</>}
                    <span className="src">
                      {r.area.fromAdjusted ? "From the adjusted coordinates" : "From the unadjusted coordinates: adjust for the final figure"}
                      {r.area.segments ? `, ${plural(r.area.segments, "curve segment")} included` : ""}.
                      {r.area.csf !== undefined && ` Ground = grid ÷ CSF², CSF ${r.area.csf.toFixed(8)} (mean of the corners).`}
                    </span>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="btns">
            {spec.adjusted
              ? <button onClick={() => set({ adjusted: false })}>Undo the adjustment</button>
              : <button className="primary" onClick={() => set({ adjusted: true })}>{ang ? "Balance the angles and adjust (compass rule)" : "Adjust (compass rule)"}</button>}
          </p>
          {spec.adjusted && (
            <p className="note">
              {ang ? `Each of the ${ang.count} angles corrected by ${seconds(ang.correctionSec, 2)}, then ` : ""}
              the linear misclosure spread over the legs in proportion to their grid lengths (compass rule, on the grid).
            </p>
          )}

          <h3>Stations</h3>
          <div className="cogo-tablewrap">
            <table className="stack cogo-stations">
              <thead>
                <tr>
                  <th scope="col">Station</th>
                  <th scope="col">Easting ({cu})</th>
                  <th scope="col">Northing ({cu})</th>
                  {r.adjusted && <th scope="col">Adjusted E</th>}
                  {r.adjusted && <th scope="col">Adjusted N</th>}
                </tr>
              </thead>
              <tbody>
                {r.stations.map((s, i) => (
                  <tr key={i}>
                    <td data-l="Station">{s.name}{i === r.stations.length - 1 ? <span className="tag">closing, computed</span> : !s.computed ? <span className="tag">known</span> : null}</td>
                    <td data-l={`Easting (${cu})`}>{(s.en[0] / kC).toFixed(3)}</td>
                    <td data-l={`Northing (${cu})`}>{(s.en[1] / kC).toFixed(3)}</td>
                    {r.adjusted && <td data-l="Adjusted E">{(r.adjusted[i][0] / kC).toFixed(3)}</td>}
                    {r.adjusted && <td data-l="Adjusted N">{(r.adjusted[i][1] / kC).toFixed(3)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <details className="cogo-details">
            <summary>Reductions for each leg</summary>
            <div className="cogo-tablewrap">
              <table className="cogo-red">
                <thead>
                  <tr>
                    <th scope="col">Leg</th>
                    <th scope="col">Observed</th>
                    <th scope="col">Direction used</th>
                    <th scope="col">Distance</th>
                    <th scope="col">Ellipsoidal</th>
                    <th scope="col">Grid</th>
                    <th scope="col">Combined factor</th>
                    <th scope="col">t − T</th>
                  </tr>
                </thead>
                <tbody>
                  {r.legs.map((l) => (
                    <tr key={l.id}>
                      <td>{l.from} → {l.to}{l.curve && <span className="tag">curve</span>}</td>
                      <td>{l.angle !== undefined ? `${dms(Math.abs(l.angle), 1)}${l.dirKind === "deflection" ? (l.angle < 0 ? " L" : " R") : ""}` : dirShort[l.dirKind]}</td>
                      <td>{l.direction.kind === "geodetic" ? `${dms(l.direction.value, 1)} az.` : `${dms(l.direction.value, 1)} grid`}</td>
                      <td>{showLength(l.distance, label.distUnits)} {distShort[l.distKind]}{l.curve && <span className="src">chord; arc {l.curve.arc.toFixed(3)} m, Δ {dms(l.curve.delta, 1)}, R {l.curve.radius.toFixed(3)} m</span>}</td>
                      <td>{l.red ? l.red.ellipsoidal.toFixed(4) : "—"}</td>
                      <td>{l.red ? l.red.grid.toFixed(4) : Math.hypot(l.end[0] - l.start[0], l.end[1] - l.start[1]).toFixed(4)}</td>
                      <td>{l.red?.ground ? l.red.ground.csf.toFixed(8) : "—"}</td>
                      <td>{l.red ? seconds(l.red.tT.sec, 2) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="note">
              {r.legs.some((l) => l.route === "ellipsoid")
                ? "Legs with angles, true azimuths or ground distances are computed on the ellipsoid (GeographicLib) and projected; grid bearings with grid distances stay on the plane."
                : "Grid bearings with grid distances: solved on the plane, which is exact for a grid."}{" "}
              {crs && r.newHeight && `New points are taken at ${r.newHeight.text}${r.newHeight.h !== undefined ? ` (h ${r.newHeight.h.toFixed(2)} m)` : ""}.`}
            </p>
            {crs && stepLeg?.red && (
              <>
                <label htmlFor="tv-steps">Show the working for</label>
                <select id="tv-steps" value={Math.min(stepsFor, r.legs.length - 1)} onChange={(e) => setStepsFor(+e.target.value)}>
                  {r.legs.map((l, i) => <option key={l.id} value={i}>Leg {i + 1}: {l.from} → {l.to}</option>)}
                </select>
                <ReductionSteps
                  red={stepLeg.red}
                  crs={crs}
                  unit={label.distUnits}
                  ends={[{ ...heightOf(stepLeg.from), h: stepLeg.h1 }, { ...heightOf(stepLeg.to), h: stepLeg.h2 }]}
                  noGround={stepLeg.distKind === "grid" ? "Grid distance: no ground reduction." : undefined}
                />
              </>
            )}
          </details>
        </>
      )}
      {r.notes.map((n) => <p key={n} className="note warn">{n}</p>)}
      {label.angleFormat === "quadrant" && lin && <p className="note">Misclosure bearing as a quadrant bearing: {quadrant(lin.bearing, 0)}.</p>}
    </section>
  );
}
