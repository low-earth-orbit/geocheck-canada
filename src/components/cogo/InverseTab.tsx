"use client";

import { dms, quadrant } from "@/lib/cogo/angles";
import type { CogoLabel } from "@/lib/cogo/job";
import { inverseLine, type EN } from "@/lib/cogo/reduce";
import type { Crs } from "@/lib/geo/crs";
import { brg, factor, len, signed } from "./fmt";
import { ReductionSteps, type EndHeight } from "./Steps";

export type NamedPoint = EndHeight & { en: EN; computed: boolean };

type Props = {
  label: CogoLabel;
  crs?: Crs;
  points: NamedPoint[];
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  /** Why ground values can't be had, if they can't. */
  groundBlocked?: string;
};

/** Inverse between two points: grid, ellipsoid and ground, with the steps. */
export function InverseTab({ label, crs, points, from, to, onChange, groundBlocked }: Props) {
  const a = points.find((p) => p.name === from), b = points.find((p) => p.name === to);
  const r = a && b && a !== b ? inverseLine(crs, { en: a.en, h: a.h }, { en: b.en, h: b.h }) : undefined;
  const red = r?.red;
  const select = (id: string, text: string, value: string, set: (v: string) => void) => (
    <div>
      <label htmlFor={id}>{text}</label>
      <select id={id} value={value} onChange={(e) => set(e.target.value)}>
        <option value="">Choose a point…</option>
        {points.map((p) => <option key={p.name} value={p.name}>{p.name}{p.computed ? " (computed)" : ""}</option>)}
      </select>
    </div>
  );
  const noGround = groundBlocked ?? (a && b && (a.h === undefined || b.h === undefined) ? `No ground distance: ${[a, b].filter((p) => p.h === undefined).map((p) => p.name).join(" and ")} ${a.h === undefined && b.h === undefined ? "have" : "has"} no height.` : undefined);

  return (
    <section aria-label="Inverse">
      <h2>Inverse</h2>
      <p className="note">Distance and direction between two points, on the grid, on the ellipsoid and at the ground.</p>
      <div className="cogo-pick">
        {select("inv-from", "From", from, (v) => onChange(v, to))}
        <button className="cogo-swap" aria-label="Swap from and to" onClick={() => onChange(to, from)}>⇄</button>
        {select("inv-to", "To", to, (v) => onChange(from, v))}
      </div>
      {points.length < 2 && <p className="note">Add two points to the points table, or load a sample.</p>}
      {a && b && a === b && <p className="note">Choose two different points.</p>}
      {r && (
        <>
          <table className="kv cogo-results" aria-label="Inverse results">
            <tbody>
              <tr><th scope="row">Grid distance</th><td>{len(r.grid, label.distUnits)}</td></tr>
              <tr><th scope="row">Grid bearing</th><td>{brg(r.bearing, label.angleFormat)}{label.angleFormat !== "quadrant" && <span className="src">{quadrant(r.bearing, 1)}</span>}</td></tr>
              <tr><th scope="row">ΔE, ΔN</th><td>{signed(r.dE)}, {signed(r.dN)} m</td></tr>
              {red ? (
                <>
                  <tr><th scope="row">Ellipsoidal distance</th><td>{len(red.ellipsoidal, label.distUnits)}</td></tr>
                  <tr><th scope="row">Geodetic azimuth</th><td>{dms(red.az, 2)}<span className="src">Reverse (from {b!.name}): {dms(red.backAz, 2)}</span></td></tr>
                  <tr>
                    <th scope="row">Ground distance</th>
                    <td>{red.ground ? len(red.ground.distance, label.distUnits) : <span className="missing">{noGround}</span>}{red.ground && <span className="src">Horizontal, at the mean height {red.ground.hMean.toFixed(2)} m (h)</span>}</td>
                  </tr>
                  <tr><th scope="row">Convergence at {a!.name}</th><td>{red.gamma1 < 0 ? "−" : "+"}{dms(Math.abs(red.gamma1), 2)}</td></tr>
                  <tr><th scope="row">Line scale factor</th><td>{factor(red.scale.k)}</td></tr>
                  <tr><th scope="row">Elevation factor</th><td>{red.ground ? factor(red.ground.ef) : "—"}</td></tr>
                  <tr><th scope="row">Combined factor</th><td>{red.ground ? factor(red.ground.csf) : "—"}<span className="src">grid = ground × combined factor</span></td></tr>
                </>
              ) : (
                <tr>
                  <td colSpan={2} className="note">
                    {label.projection === "local" ? "A local grid has no tie to the ellipsoid: grid values only." : "Set the projection in the label for ellipsoidal and ground values."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {red && crs && (
            <>
              <h3>How it was worked out</h3>
              <ReductionSteps red={red} crs={crs} unit={label.distUnits} ends={[a!, b!]} noGround={noGround} />
            </>
          )}
        </>
      )}
    </section>
  );
}
