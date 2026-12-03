"use client";

import Link from "next/link";
import { dms, seconds } from "@/lib/cogo/angles";
import { family, FAMILY_NAME, type Reduction } from "@/lib/cogo/reduce";
import type { DistUnit } from "@/lib/cogo/units";
import type { Crs } from "@/lib/geo/crs";
import { GEOID_NAME } from "@/lib/geo/geoid";
import { factor, len, m3 } from "./fmt";
import { Alpha, ArcToChordFormula, ElevationFactor, GaussianRadius, HMean, RAlpha, RadiusInAzimuth, SimpsonScale, V } from "./Formulas";

export type EndHeight = { name: string; hTyped?: number; h?: number; N?: number };

type Props = {
  red: Reduction;
  crs: Crs;
  unit: DistUnit;
  ends: [EndHeight, EndHeight];
  /** Why there is no ground distance, when there isn't one. */
  noGround?: string;
};

const signed = (deg: number) => `${deg < 0 ? "−" : "+"}${dms(Math.abs(deg), 2)}`;

/** The textbook chain, one numbered step per reduction, each with a link to the refresher. */
export function ReductionSteps({ red, crs, unit, ends, noGround }: Props) {
  const fam = family(crs)!;
  const g = red.ground;
  const sc = red.scale;
  const geoidUsed = ends.some((e) => e.N !== undefined);
  return (
    <ol className="cogo-steps">
      {geoidUsed && (
        <li>
          <h4>Heights: orthometric to ellipsoidal</h4>
          {ends.map((e) => e.N !== undefined && e.hTyped !== undefined && e.h !== undefined && (
            <p key={e.name} className="calc">{e.name}: h = H + N = {e.hTyped.toFixed(3)} + ({e.N.toFixed(3)}) = {e.h.toFixed(3)} m</p>
          ))}
          <p className="note">N from {GEOID_NAME}, the model that defines CGVD2013. <Link href="/learn/#height">Refresher: heights</Link></p>
        </li>
      )}
      <li>
        <h4>Ground to ellipsoid</h4>
        {g ? (
          <>
            <p className="calc">ground × elevation factor = ellipsoidal: {g.distance.toFixed(4)} × {g.ef.toFixed(9)} = {red.ellipsoidal.toFixed(4)} m</p>
            <p className="calc">elevation factor = <ElevationFactor /> = {g.Ralpha.toFixed(1)} / ({g.Ralpha.toFixed(1)} + {g.hMean.toFixed(3)})</p>
            <p className="calc"><RadiusInAzimuth /> = {g.Ralpha.toFixed(1)} m</p>
            <p className="note">
              <RAlpha /> is the ellipsoid&apos;s radius in the line&apos;s direction, from its radii of curvature along the meridian (<V v="M" />) and across it (<V v="N" />)
              at azimuth <Alpha />. <HMean /> is the mean ellipsoidal height of {ends[0].name} and {ends[1].name}. Point factors elsewhere use the
              Gaussian mean radius <GaussianRadius />. <Link href="/learn/#height">Refresher: heights</Link>
            </p>
          </>
        ) : (
          <p className="note">{noGround ?? "No ground distance: both ends need ellipsoidal heights."}</p>
        )}
      </li>
      <li>
        <h4>Ellipsoid to grid</h4>
        <p className="calc">ellipsoidal × line scale factor = grid: {red.ellipsoidal.toFixed(4)} × {sc.k.toFixed(9)} = {(red.ellipsoidal * sc.k).toFixed(4)} m</p>
        {sc.rule === "simpson" ? (
          <p className="calc">line scale factor = <SimpsonScale /> = ({sc.k1.toFixed(9)} + 4 × {sc.km.toFixed(9)} + {sc.k2.toFixed(9)}) / 6</p>
        ) : (
          <p className="calc">line scale factor = k at the midpoint = {sc.km.toFixed(9)} (lines under 1 km)</p>
        )}
        <p className="note">Point scale factors of {crs.name} ({FAMILY_NAME[fam]}). <Link href="/learn/#recipe">Refresher: the full label</Link></p>
      </li>
      <li>
        <h4>Geodetic azimuth to grid direction</h4>
        <p className="calc">T = azimuth − convergence = {dms(red.az, 2)} − ({signed(red.gamma1)}) = {dms(red.T, 2)}</p>
        <p className="note">
          Convergence γ is positive when grid north is east of true north. Here it is {red.gamma1 >= 0 ? "positive: grid north is east of true north" : "negative: grid north is west of true north"} at {ends[0].name}.{" "}
          <Link href="/learn/#shape">Refresher: the ellipsoid</Link>
        </p>
      </li>
      <li>
        <h4>To the chord (t − T)</h4>
        <p className="calc">t = T + (t − T) = {dms(red.T, 2)} {seconds(red.tT.sec, 3)} = {dms(red.t, 2)}</p>
        <p className="calc"><ArcToChordFormula kind={red.tT.kind} /></p>
        <p className="note">
          The projected geodesic is curved; the chord between the grid coordinates is straight. The formula is for {FAMILY_NAME[fam]}
          {red.tT.kind === "tm"
            ? <>, with <V v="x" /> measured from the central meridian</>
            : red.tT.kind === "sterea"
              ? <>, with <V v="x" /> and <V v="y" /> measured from the origin</>
              : <>: <V v="L" /> is the line&apos;s length and <V v="g" /> how fast ln <V v="k" /> changes across it, at the start and the middle</>}.
          It matters on long lines far from the centre of the projection.
        </p>
      </li>
      <li className={red.check.ok ? "" : "bad-check"}>
        <h4>Cross-check</h4>
        <p>
          {red.check.ok
            ? `The textbook chain and the ellipsoid route agree to ${red.check.mm.toFixed(2)} mm (limit ${red.check.limitMm.toFixed(2)} mm: 0.5 mm + 0.1 ppm); directions differ by ${Math.abs(red.check.sec).toFixed(3)}″.`
            : `The textbook chain and the ellipsoid route differ by ${red.check.mm.toFixed(2)} mm, more than the ${red.check.limitMm.toFixed(2)} mm they should. ${red.check.outside
              ? "The line is outside the projection's usual area, where the textbook arc-to-chord formula (t − T) no longer holds: check the projection and the coordinate units in the label. The results come from the ellipsoid route, which doesn't use that formula."
              : "This is a bug in this page: please report it."}`}
        </p>
        <p className="note">Combined factor (line scale × elevation): {g ? factor(g.csf) : "needs heights"}. Ellipsoidal distance {m3(red.ellipsoidal)}{unit !== "m" ? `, ${len(red.ellipsoidal, unit)}` : ""}.</p>
      </li>
    </ol>
  );
}
