"use client";

import { dms, seconds } from "@/lib/cogo/angles";
import { DIR_KINDS, DIST_KINDS, type Job } from "@/lib/cogo/job";
import type { OutPoint } from "@/lib/cogo/output";
import { inverseLine } from "@/lib/cogo/reduce";
import type { TraverseResult } from "@/lib/cogo/traverse";
import { showLength, TO_M, UNIT_TEXT } from "@/lib/cogo/units";
import type { Crs } from "@/lib/geo/crs";
import { heightText } from "./CogoLabelForm";
import type { NamedPoint } from "./InverseTab";
import { signed } from "./fmt";
import { ElevationFactor } from "./Formulas";

type Props = { job: Job; crs?: Crs; points: OutPoint[]; result: TraverseResult; named: NamedPoint[] };

/** What Print report prints: the label, the points, the traverse and the inverse, on paper. Hidden on screen. */
export function CogoReport({ job, crs, points, result: r, named }: Props) {
  const L = job.label;
  const k = TO_M[L.coordUnits];
  const a = named.find((p) => p.name === job.inverse.from), b = named.find((p) => p.name === job.inverse.to);
  const inv = a && b && a !== b ? inverseLine(crs, { en: a.en, h: a.h }, { en: b.en, h: b.h }) : undefined;
  const t = job.traverse;
  const lin = (l: NonNullable<TraverseResult["linear"]>) =>
    l.length < 0.0005
      ? `under 1 mm: closes, over a ${l.perimeterKind} perimeter of ${l.perimeter.toFixed(3)} m`
      : `${l.length.toFixed(3)} m (ΔE ${signed(l.dE)}, ΔN ${signed(l.dN)}); 1 : ${Math.round(l.ratio).toLocaleString("en-CA")} over a ${l.perimeterKind} perimeter of ${l.perimeter.toFixed(3)} m`;

  return (
    <article className="cogo-report print-only">
      <h1>COGO check computation</h1>
      <p suppressHydrationWarning><strong>Check computation, not a survey record.</strong> Printed {new Date().toLocaleDateString("en-CA")} from geo.leohong.dev/cogo.</p>

      <h2>Label</h2>
      <table className="kv">
        <tbody>
          <tr><th scope="row">Projection</th><td>{crs ? crs.name : L.projection === "local" ? "Local grid (no tie to the ellipsoid)" : "Not given"}</td></tr>
          <tr><th scope="row">Frame</th><td>{L.frame || "Not given"}{L.epoch && `, epoch ${L.epoch}`}</td></tr>
          <tr><th scope="row">Coordinates</th><td>{UNIT_TEXT[L.coordUnits]}</td></tr>
          <tr><th scope="row">Distances</th><td>{DIST_KINDS.find((d) => d.id === L.distKind)?.text}, {UNIT_TEXT[L.distUnits]}</td></tr>
          <tr><th scope="row">Directions</th><td>{DIR_KINDS.find((d) => d.id === L.dirKind)?.text}</td></tr>
          <tr><th scope="row">Heights</th><td>{heightText(L.heights)}</td></tr>
        </tbody>
      </table>

      {points.length > 0 && (
        <>
          <h2>Points</h2>
          <table>
            <thead><tr><th>Point</th><th>Easting</th><th>Northing</th><th>Height</th><th>Code</th><th>Source</th></tr></thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.name}>
                  <td>{p.name}</td>
                  <td>{(p.en[0] / k).toFixed(3)}</td>
                  <td>{(p.en[1] / k).toFixed(3)}</td>
                  <td>{p.hTyped === undefined ? "" : (p.hTyped / k).toFixed(3)}</td>
                  <td>{p.code}</td>
                  <td>{p.computed ? `computed${r.adjusted ? ", adjusted" : ""}` : "known"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {r.legs.length > 0 && (
        <>
          <h2>Traverse ({t.kind}) from {t.start}{t.kind === "link" && t.end ? ` to ${t.end}` : ""}</h2>
          <table>
            <thead><tr><th>Leg</th><th>Observed</th><th>Distance</th><th>Grid distance</th><th>Combined factor</th><th>t − T</th></tr></thead>
            <tbody>
              {r.legs.map((l) => (
                <tr key={l.id}>
                  <td>{l.from} → {l.to}{l.curve ? " (curve chord)" : ""}</td>
                  <td>{l.angle !== undefined ? `${dms(Math.abs(l.angle), 1)}${l.dirKind === "deflection" ? (l.angle < 0 ? " L" : " R") : ""}` : `${dms(l.direction.value, 1)} ${l.direction.kind === "grid" ? "grid" : "az."}`}</td>
                  <td>{showLength(l.distance, L.distUnits)} {l.distKind}</td>
                  <td>{(l.red ? l.red.grid : Math.hypot(l.end[0] - l.start[0], l.end[1] - l.start[1])).toFixed(4)}</td>
                  <td>{l.red?.ground ? l.red.ground.csf.toFixed(8) : "—"}</td>
                  <td>{l.red ? seconds(l.red.tT.sec, 2) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="kv">
            <tbody>
              {r.rawAngular && <tr><th scope="row">Angular misclosure</th><td>{seconds(r.rawAngular.misclosureSec, 2)} over {r.rawAngular.count} angles{Number.isFinite(r.rawAngular.toleranceSec) ? `; allowed ±${r.rawAngular.toleranceSec.toFixed(1)}″` : ""}</td></tr>}
              {r.rawLinear && <tr><th scope="row">Linear misclosure</th><td>{lin(r.rawLinear)}</td></tr>}
              {r.adjusted && r.linear && r.rawAngular && <tr><th scope="row">After balancing angles</th><td>{lin(r.linear)}</td></tr>}
              {r.adjusted && <tr><th scope="row">Adjustment</th><td>{r.rawAngular ? `Angles balanced (${seconds(r.angular?.correctionSec ?? 0, 2)} each), then the ` : "The "}compass rule on the grid.</td></tr>}
              {r.area && <tr><th scope="row">Area</th><td>{r.area.grid.toFixed(2)} m² grid{r.area.ground !== undefined ? `, ${r.area.ground.toFixed(2)} m² ground` : ""}{r.area.fromAdjusted ? "" : " (unadjusted)"}</td></tr>}
            </tbody>
          </table>
        </>
      )}

      {inv && (
        <>
          <h2>Inverse {a!.name} → {b!.name}</h2>
          <table className="kv">
            <tbody>
              <tr><th scope="row">Grid</th><td>{inv.grid.toFixed(3)} m at {dms(inv.bearing, 1)}</td></tr>
              {inv.red && <tr><th scope="row">Ellipsoid</th><td>{inv.red.ellipsoidal.toFixed(3)} m at azimuth {dms(inv.red.az, 1)}</td></tr>}
              {inv.red?.ground && <tr><th scope="row">Ground</th><td>{inv.red.ground.distance.toFixed(3)} m; combined factor {inv.red.ground.csf.toFixed(8)}</td></tr>}
            </tbody>
          </table>
        </>
      )}
      <p className="note">Reductions: ground × elevation factor <ElevationFactor /> = ellipsoidal; × line scale factor = grid. Computed with PROJ-equivalent projections (proj4) and GeographicLib, cross-checked against the textbook chain.</p>
    </article>
  );
}
