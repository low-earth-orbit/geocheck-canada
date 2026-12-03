"use client";

import type { CheckResult } from "@/lib/checker/check";
import { findColumn, heightColumn, readCell } from "@/lib/checker/columns";
import { alternatives, unitFactor } from "@/lib/checker/readings";
import type { CheckInput } from "@/lib/checker/types";
import { getCrs } from "@/lib/geo/crs";
import { gridGround } from "@/lib/geo/scale";
import { itrfOffset } from "@/lib/geo/frames";
import { geoidAt, GEOID_NAME } from "@/lib/geo/geoid";
import { useState } from "react";

const ppm = (f: number) => (f - 1) * 1e6;
const signed = (v: number, dp = 1) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(dp)}`;

type Props = {
  input: CheckInput;
  result: CheckResult;
  preview: string | null;
  onPreview: (crsId: string | null) => void;
  onAccept: (crsId: string) => void;
};

export function WhatIf({ input, result, preview, onPreview, onAccept }: Props) {
  const alts = alternatives(input).filter((a) => a.crs.id !== input.label.projection.value);
  const crs = getCrs(input.label.projection.value);
  const plotted = result.points.filter((p) => p.lonLat);
  // Position-based values only make sense where the points really are, so not while the reading is in doubt.
  const doubtful = result.findings.some((f) => ["R01", "R02", "R03", "R04", "R05", "R11", "R12"].includes(f.rule));

  // Grid and ground at the middle of the plotted points.
  let gg = null as ReturnType<typeof gridGround> | null, converted = false;
  if (crs?.kind === "projected" && plotted.length && !doubtful) {
    const lon = plotted.reduce((s, p) => s + p.lonLat![0], 0) / plotted.length;
    const lat = plotted.reduce((s, p) => s + p.lonLat![1], 0) / plotted.length;
    const hc = findColumn(input.columns, "height-ellipsoidal") ?? heightColumn(input.columns);
    const kind = hc === undefined ? undefined : input.columns[hc].kind;
    const ref = input.label.heightRef.value;
    const measuredH = kind === "height-ellipsoidal" || (kind === "height-unknown" && ref === "ellipsoidal");
    const grid = ref === "CGVD2013" && input.label.frame.value === "NAD83(CSRS)" ? input.geoid : undefined;
    const factor = unitFactor(input);
    let total = 0, count = 0;
    for (const p of plotted) {
      const value = readCell(input.columns, hc, input.dataset.rows[p.row]);
      if (value === undefined) continue;
      const N = measuredH ? 0 : grid ? geoidAt(grid, ...p.lonLat!) : undefined;
      if (N === undefined) continue;
      total += value * factor + N;
      count++;
    }
    const h = count ? total / count : undefined;
    converted = count > 0 && !measuredH;
    gg = gridGround(crs, lon, lat, h) ?? null;
  }
  const [year, setYear] = useState(new Date().getFullYear());
  const frame = input.label.frame.value;
  const csrsLike = frame === "NAD83(CSRS)" || frame === "NAD83 (unspecified)";
  const globalLike = frame === "ITRF" || frame === "WGS84";
  let off = null as ReturnType<typeof itrfOffset> | null;
  if ((csrsLike || globalLike) && plotted.length && !doubtful) {
    const lon = plotted.reduce((s, p) => s + p.lonLat![0], 0) / plotted.length;
    const lat = plotted.reduce((s, p) => s + p.lonLat![1], 0) / plotted.length;
    off = itrfOffset(lon, lat, 0, year);
  }
  let geoidN: number | undefined;
  if (input.geoid && plotted.length && !doubtful && input.columns.some((c) => c.kind.startsWith("height"))) {
    const lon = plotted.reduce((s, p) => s + p.lonLat![0], 0) / plotted.length;
    const lat = plotted.reduce((s, p) => s + p.lonLat![1], 0) / plotted.length;
    geoidN = geoidAt(input.geoid, lon, lat);
  }
  if (!alts.length && !gg && !off && geoidN === undefined) return null;

  return (
    <section className="whatif" aria-label="What if">
      <h2>What if</h2>
      {alts.length > 0 && (
        <div className="wi-block">
          <label htmlFor="wi-crs">Read the values in another projection</label>
          <select id="wi-crs" value={preview ?? ""} onChange={(e) => onPreview(e.target.value || null)}>
            <option value="">Choose one to preview on the map</option>
            {alts.map((a) => (
              <option key={a.crs.id} value={a.crs.id}>
                {a.crs.name} ({Math.round(a.share * 100)}% of points inside its area)
              </option>
            ))}
          </select>
          <p className="note">
            Only projections that put most of the points inside their area are listed. The preview shows as hollow points.
            {alts.length > 3 && " Values that fit many zones can't tell you the zone: check the job's records."}
          </p>
          {preview && (
            <p>
              <button onClick={() => onAccept(preview)}>Use {getCrs(preview)!.name}</button>{" "}
              <button className="link" onClick={() => onPreview(null)}>Clear preview</button>
            </p>
          )}
        </div>
      )}
      {gg && (
        <div className="wi-block">
          <h3>Grid and ground</h3>
          <p className="note">At the middle of the points ({gg.lat.toFixed(4)}, {gg.lon.toFixed(4)}) in {crs!.name}:</p>
          <div className="read">
            <span>Scale factor, k</span><b>{gg.k.toFixed(7)} ({signed(ppm(gg.k))} ppm)</b>
            <span>Grid convergence</span><b>{signed(gg.convergence, 3)}°</b>
            {gg.elevation !== undefined && (
              <>
                <span>Elevation factor</span><b>{gg.elevation.toFixed(7)} at {gg.h!.toFixed(0)} m</b>
              </>
            )}
            {gg.elevation !== undefined && <><span>Combined factor</span><b>{gg.combined.toFixed(7)}</b></>}
          </div>
          <p className="note">
            {gg.elevation !== undefined ? <>100 m measured on the ground is {(100 * gg.combined).toFixed(4)} m on the grid
            {Math.abs(ppm(gg.combined)) >= 0.5 ? ` (${(Math.abs(ppm(gg.combined)) / 10).toFixed(1)} mm ${gg.combined > 1 ? "longer" : "shorter"})` : ""}.
            </> : "The ground distance needs an ellipsoidal height or a CGVD2013 height convertible with the geoid."}
            {converted && ` Orthometric heights were turned into ellipsoidal heights with ${GEOID_NAME}.`}
            {" "}Convergence is the angle from true north to grid north, positive when grid north is east of true north.
          </p>
        </div>
      )}
      {geoidN !== undefined && (
        <div className="wi-block">
          <h3>Geoid</h3>
          <p>
            At the middle of the points, {GEOID_NAME} puts the geoid {Math.abs(geoidN).toFixed(2)} m{" "}
            {geoidN < 0 ? "below" : "above"} the ellipsoid (N = {geoidN.toFixed(2)} m), so a CGVD2013 height is H = h − N ={" "}
            h {geoidN < 0 ? "+" : "−"} {Math.abs(geoidN).toFixed(2)} m.
          </p>
          <p className="note">
            The checker&apos;s copy of the grid is resampled to 4′ and good to a few centimetres. Use NRCan&apos;s GPS-H for
            real work. Contains information licensed under the Open Government Licence – Canada.
          </p>
        </div>
      )}
      {off && (
        <div className="wi-block">
          <h3>Frame offset (illustration)</h3>
          <label htmlFor="wi-year">Epoch: {year}</label>
          <input id="wi-year" type="range" min={1997} max={2035} value={year} onChange={(e) => setYear(+e.target.value)} />
          <div className="wi-offset">
            <OffsetArrow east={csrsLike ? off.east : -off.east} north={csrsLike ? off.north : -off.north} />
            <p>
              {csrsLike
                ? `In ITRF2020 (and roughly WGS84) at ${year}, these points would sit about ${off.horizontal.toFixed(2)} m ${compass(off.east, off.north)} of their NAD83(CSRS) position, and ${Math.abs(off.up).toFixed(2)} m ${off.up < 0 ? "lower" : "higher"}.`
                : `In NAD83(CSRS), these points would sit about ${off.horizontal.toFixed(2)} m ${compass(-off.east, -off.north)} of their ${frame} position at ${year}, and ${Math.abs(off.up).toFixed(2)} m ${off.up < 0 ? "higher" : "lower"}.`}
            </p>
          </div>
          <p className="note">
            From the published ITRF2020 to NAD83(CSRS) v8 parameters (EPSG:10415), treating WGS84 as ITRF2020. Good to a few
            centimetres; for real work use NRCan&apos;s TRX tool. {frame === "NAD83 (unspecified)" && "This assumes the NAD83 is NAD83(CSRS)."}
          </p>
        </div>
      )}
    </section>
  );
}

function compass(e: number, n: number) {
  const names = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
  const az = (Math.atan2(e, n) * 180) / Math.PI;
  return names[Math.round(((az + 360) % 360) / 45) % 8];
}

/** A compass card with an arrow scaled so 2 m reaches the edge. */
function OffsetArrow({ east, north }: { east: number; north: number }) {
  const R = 40, k = R / 2, x = 50 + east * k, y = 50 - north * k;
  return (
    <svg viewBox="0 0 100 100" className="wi-arrow" role="img" aria-label={`Arrow: ${Math.hypot(east, north).toFixed(2)} m ${compass(east, north)}`}>
      <circle cx={50} cy={50} r={R} className="wi-ring" />
      <circle cx={50} cy={50} r={R / 2} className="wi-ring" />
      <text x={50} y={8} textAnchor="middle" className="lp-text">N</text>
      <text x={50 + R / 2 + 2} y={48} className="lp-text" style={{ fontSize: 8 }}>1 m</text>
      <line x1={50} y1={50} x2={x} y2={y} className="wi-line" />
      <circle cx={x} cy={y} r={3} className="wi-head" />
    </svg>
  );
}
