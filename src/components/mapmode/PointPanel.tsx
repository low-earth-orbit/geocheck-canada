"use client";

import type { Crs } from "@/lib/geo/crs";
import { GEOID_NAME } from "@/lib/geo/geoid";
import { DEM_NAME } from "@/lib/geo/dem";
import { dms, pointInfo, type Heights } from "@/lib/mapmode/point";
import type { GeoidGrid } from "@/lib/geo/geoid";
import type { LonLat } from "@/lib/mapmode/features";

const sp = (v: number, dp: number) => v.toFixed(dp).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const signed = (v: number, dp: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(dp)}`;
const ppm = (f: number) => signed((f - 1) * 1e6, 1);

export type HeightView = Heights & { loading?: boolean; failed?: boolean; paused?: boolean };

type Props = {
  title: string;
  lonLat: LonLat;
  crs: Crs;
  geoid?: GeoidGrid;
  heights: HeightView;
  epoch: number;
  /** Pins can take a typed height; the transient picked point can't. */
  typed?: { H?: number; h?: number };
  onTyped?: (t: { H?: number; h?: number }) => void;
  onPin?: () => void;
  demKind: "dtm" | "dsm";
  /** The point is the device's position, with this reported accuracy (m). */
  deviceAccuracy?: number;
};

function copy(text: string) {
  void navigator.clipboard?.writeText(text).catch(() => undefined);
}

export function PointPanel({ title, lonLat, crs, geoid, heights, epoch, typed, onTyped, onPin, demKind, deviceAccuracy }: Props) {
  const [lon, lat] = lonLat;
  const p = pointInfo(lon, lat, crs, geoid, heights.h, epoch);
  const projected = crs.kind === "projected";
  const en = p.easting !== undefined ? `${p.easting.toFixed(1)} ${p.northing!.toFixed(1)}` : "";
  const source =
    heights.source === "typed-H" ? "typed by you"
    : heights.source === "typed-h" ? "from the h you typed"
    : `${demKind === "dsm" ? "surface model (tops of trees and buildings)" : "terrain model"}, ${DEM_NAME}`;

  return (
    <section className="mm-point" aria-label="Point">
      <h2>{title}</h2>
      <div className="mm-sec">
        {deviceAccuracy !== undefined && (
          <p className="note">From this device&apos;s location, about ±{Math.round(deviceAccuracy)} m as the device reports it.</p>
        )}
        <table className="mm-kv">
          <tbody>
            {projected && (
              <>
                <tr><th scope="row">Easting</th><td><b>{sp(p.easting!, 1)} m</b></td></tr>
                <tr><th scope="row">Northing</th><td><b>{sp(p.northing!, 1)} m</b></td></tr>
                <tr><th scope="row">System</th><td>{crs.name}, NAD83(CSRS)</td></tr>
              </>
            )}
            <tr><th scope="row">Latitude</th><td><b>{dms(lat, "N", "S")}</b> <small className="mm-dec">({lat.toFixed(6)})</small></td></tr>
            <tr><th scope="row">Longitude</th><td><b>{dms(lon, "E", "W")}</b> <small className="mm-dec">({lon.toFixed(6)})</small></td></tr>
          </tbody>
        </table>
        <p className="mm-actions">
          {onPin && <button className="primary" onClick={onPin}>Pin this point</button>}
          {projected && <button onClick={() => copy(en)}>Copy E N</button>}
          <button onClick={() => copy(`${lat.toFixed(6)}, ${lon.toFixed(6)}`)}>Copy latitude, longitude</button>
        </p>
        {!p.inZone && projected && (
          <p className="note warn">This point is outside {crs.name}&apos;s usual area. The numbers are valid, but distortion grows quickly away from the zone.</p>
        )}
      </div>

      <h3>Heights</h3>
      <div className="mm-sec">
        <table className="mm-h">
          <tbody>
            <tr>
              <th scope="row">H</th>
              <td>{heights.H !== undefined ? `${heights.H.toFixed(1)} m` : heights.loading ? "loading…" : "—"}</td>
              <td>Orthometric, CGVD2013{heights.H !== undefined || heights.loading ? `; ${source}` : heights.paused ? "; terrain lookups are off in Outlines only" : heights.failed ? "; the terrain model couldn't be read here" : ""}</td>
            </tr>
            <tr>
              <th scope="row">N</th>
              <td>{p.N !== undefined ? `${signed(p.N, 2)} m`.replace(/^\+/, "") : geoid ? "outside the grid" : "loading…"}</td>
              <td>Geoid height, {GEOID_NAME}</td>
            </tr>
            <tr>
              <th scope="row">h</th>
              <td>{heights.h !== undefined ? `${signed(heights.h, 1)} m`.replace(/^\+/, "") : "—"}</td>
              <td>Ellipsoidal, NAD83(CSRS); h = H + N</td>
            </tr>
          </tbody>
        </table>
        {onTyped ? (
          <fieldset className="mm-typed">
            <legend>Known height</legend>
            <div className="pair">
              <div>
                <label htmlFor="mm-typed-H">Known H (m)</label>
                <input id="mm-typed-H" type="number" step="0.001" value={typed?.H ?? ""} onChange={(e) => onTyped(e.target.value === "" ? {} : { H: Number(e.target.value) })} />
              </div>
              <div>
                <label htmlFor="mm-typed-h">or known h (m)</label>
                <input id="mm-typed-h" type="number" step="0.001" value={typed?.h ?? ""} onChange={(e) => onTyped(e.target.value === "" ? {} : { h: Number(e.target.value) })} />
              </div>
            </div>
            <p className="note">A height from a benchmark or GNSS replaces the terrain model.</p>
          </fieldset>
        ) : (
          <p className="note">Pin the point to enter a known height from a benchmark or GNSS.</p>
        )}
      </div>

      {p.factors && (
        <>
          <h3>Grid and ground</h3>
          <div className="mm-sec">
            <table className="mm-kv">
              <tbody>
                <tr><th scope="row">Scale factor</th><td><b>{p.factors.k.toFixed(6)}</b> <small>{ppm(p.factors.k)} ppm</small></td></tr>
                <tr><th scope="row">Convergence</th><td><b>{signed(p.factors.convergence, 4)}°</b> <small>grid north {p.factors.convergence >= 0 ? "east" : "west"} of true north</small></td></tr>
                {/* Kept while the height loads, so the rows below don't jump when it arrives. */}
                <tr>
                  <th scope="row">Elevation factor</th>
                  <td>{p.factors.elevation !== undefined ? <><b>{p.factors.elevation.toFixed(6)}</b> <small>{ppm(p.factors.elevation)} ppm</small></> : <small>{heights.loading ? "loading…" : "needs a height"}</small>}</td>
                </tr>
                <tr><th scope="row">Combined</th><td><b>{p.factors.combined.toFixed(6)}</b> <small>grid = ground × {p.factors.combined.toFixed(6)}{p.factors.elevation === undefined ? " (no height yet)" : ""}</small></td></tr>
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="mm-sec">
        <p className="mm-accuracy">
          {deviceAccuracy !== undefined ? "A phone or browser position, not survey accuracy." : "Picked on a web map: good to about 5 to 10 m, not survey accuracy."} The point is read as NAD83(CSRS); in ITRF2020
          (≈ WGS84, what GPS apps show) the same spot is {p.frame.horizontal.toFixed(1)} m away at epoch {epoch.toFixed(1)}, smaller than the
          map&apos;s own error. For survey work use NRCan&apos;s TRX and GPS-H.
        </p>
      </div>
    </section>
  );
}
