"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { epoch, frame, height, shape, type Origin } from "@/lib/refresher/figures";
import { EpochFigure, FrameFigure, HeightFigure, ShapeFigure } from "./Figures";
import { examples, parts } from "@/lib/refresher/labels";
import { useShortcuts } from "./Shortcuts";

const ids = ["shape", "frame", "epoch", "height", "recipe"] as const;
const titles = ["1 Shape", "2 Frame", "3 Epoch", "4 Height", "5 Full label"];
const clamp = (i: number) => Math.max(0, Math.min(4, i));
const fromHash = () => clamp(ids.indexOf(location.hash.slice(1) as (typeof ids)[number]));

function Pager({ back, next, go }: { back?: boolean; next?: string; go: (d: number) => void }) {
  return (
    <div className="pager">
      {back ? <button onClick={() => go(-1)}>Back</button> : <span />}
      {next ? <button onClick={() => go(1)}>{next}</button> : <button onClick={() => go(-4)}>Start over</button>}
    </div>
  );
}

export function Refresher() {
  const [cur, setCur] = useState(0);
  const [flat, setFlat] = useState(60);
  const [origin, setOrigin] = useState<Origin>("com");
  const [off, setOff] = useState(70);
  const [yr, setYr] = useState(2026);
  const [pos, setPos] = useState(62);
  const [pick, setPick] = useState(1);

  useEffect(() => {
    const sync = () => setCur(fromHash());
    sync();
    addEventListener("hashchange", sync);
    return () => removeEventListener("hashchange", sync);
  }, []);

  const goTo = useCallback((i: number) => {
    const h = "#" + ids[clamp(i)];
    if (location.hash === h) setCur(clamp(i));
    else location.hash = h;
  }, []);
  const step = (d: number) => {
    goTo(cur + d);
    document.querySelector('nav[aria-label="Steps"]')?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  useShortcuts([
    { keys: "ArrowRight", label: "Next step", group: "Learn", when: cur < 4, run: () => step(1) },
    { keys: "ArrowLeft", label: "Previous step", group: "Learn", when: cur > 0, run: () => step(-1) },
  ]);

  const s1 = shape(flat);
  const s2 = frame(origin, off);
  const s3 = epoch(yr);
  const s4 = height(pos);
  const ex = examples[pick];

  return (
    <>
      <header className="pagehead">
        <div className="band">
          <h1>Why one point can have three sets of coordinates</h1>
          <p className="lede">
            A five-step refresher: the shape, the frame, the epoch, the height and the full label. Move the controls and
            watch what changes and what stays put.
          </p>
          <nav aria-label="Steps" className="steps">
            {titles.map((t, i) => (
              <button key={t} onClick={() => goTo(i)} aria-current={i === cur ? "step" : "false"}>
                {t}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main className="band">
        {cur === 0 && (
        <section className="step" id="s-shape">
          <div className="fig">
            <ShapeFigure g={s1} />
          </div>
          <div>
            <h2>1. The ellipsoid is just the shape</h2>
            <p>
              The Earth bulges at the equator, so we model it as a flattened sphere: an ellipsoid. The real flattening is
              tiny, about 1 part in 298, so the drawing exaggerates it.
            </p>
            <label htmlFor="flat">Flattening (exaggerated)</label>
            <input id="flat" type="range" min={0} max={100} value={flat} onChange={(e) => setFlat(+e.target.value)} />
            <div className="read">
              <span>Shown</span><b>{s1.shown}</b>
              <span>Equator radius, a</span><b>6,378.137 km</b>
              <span>Pole radius, b</span><b>6,356.752 km</b>
              <span>Difference</span><b>21.4 km</b>
            </div>
            <p>
              GRS80 (used by NAD83 and NATRF2022) and WGS84 differ by about 0.1 mm at the poles. Treat them as the same
              shape. <strong>Changing frames never changes the shape.</strong>
            </p>
            <Pager next="Next: the frame" go={step} />
          </div>
        </section>
        )}

        {cur === 1 && (
        <section className="step" id="s-frame">
          <div className="fig">
            <FrameFigure g={s2} />
          </div>
          <div>
            <h2>2. The frame is where you pin the shape</h2>
            <p>
              A reference frame fixes the ellipsoid's centre and axes, made real by monuments and GNSS stations. Think of
              the red dashed ellipse as a grid template laid over the Earth. The monument (triangle) never moves.
            </p>
            <div className="seg" role="group" aria-label="Frame origin">
              <button aria-pressed={origin === "com"} onClick={() => setOrigin("com")}>Centre of mass</button>
              <button aria-pressed={origin === "nad"} onClick={() => setOrigin("nad")}>NAD83 origin</button>
            </div>
            <label htmlFor="off">Size of NAD83 offset (exaggerated)</label>
            <input id="off" type="range" min={20} max={100} value={off} disabled={origin !== "nad"} onChange={(e) => setOff(+e.target.value)} />
            <div className="read">
              <span>Angle from origin</span><b>{s2.angle}</b>
              <span>Change</span><b>{s2.change}</b>
            </div>
            <p>
              <strong>Geocentric</strong> means centred on the Earth's centre of mass, not spherical. ITRF, WGS84 and
              NATRF2022 are geocentric. NAD83 was set up in the 1980s and its centre is about 2 m off. Same shape, pinned in
              a different spot, so every coordinate reads differently. In Canada, that's the 1 to 2 m jump to NATRF2022.
            </p>
            <Pager back next="Next: the epoch" go={step} />
          </div>
        </section>
        )}

        {cur === 2 && (
        <section className="step" id="s-epoch">
          <div className="fig">
            <EpochFigure g={s3} year={yr} />
          </div>
          <div>
            <h2>3. Plates move, so coordinates have a date</h2>
            <p>The plot shows one monument's coordinates in three frames, measured from its NATRF2022 value. Drag the year.</p>
            <label htmlFor="yr">Year</label>
            <input id="yr" type="range" min={1997} max={2035} value={yr} onChange={(e) => setYr(+e.target.value)} />
            <div className="read">
              <span>Epoch</span><b>{s3.epoch}</b>
              <span className="r">ITRF2020 − NATRF2022</span><b>{s3.itrfMinusNatrf}</b>
              <span>NAD83(CSRS) − NATRF2022</span><b>about 1.4 m, fixed</b>
            </div>
            <p>
              <strong>Global frames</strong> (ITRF, WGS84) stay put while North America slides about 2 cm a year, so the
              monument's coordinates keep drifting. <strong>Plate-fixed frames</strong> (NAD83(CSRS), NATRF2022) move with
              the plate, so its coordinates barely change.
            </p>
            <p>
              NATRF2022 combines both: it matches ITRF2020 at epoch 2020.0 and then moves with the plate. The ground still
              shifts a few mm a year (Canada is still rising after the ice sheets melted), so coordinates carry an{" "}
              <strong>epoch</strong> like 2010.0, and a velocity grid moves them between epochs.
            </p>
            <Pager back next="Next: heights" go={step} />
          </div>
        </section>
        )}

        {cur === 3 && (
        <section className="step" id="s-height">
          <div className="fig">
            <HeightFigure g={s4} />
          </div>
          <div>
            <h2>4. GNSS gives h, maps want H</h2>
            <p>
              The ellipsoid is smooth, but sea level isn't. The <span className="r">geoid</span> is the lumpy surface sea
              level would follow, and orthometric heights (H) are measured up from it. The ellipsoidal height h is measured from the smooth ellipsoid. Move the point along the ground.
            </p>
            <label htmlFor="pos">Position along the profile</label>
            <input id="pos" type="range" min={10} max={96} value={pos} onChange={(e) => setPos(+e.target.value)} />
            <div className="read">
              <span>h, from ellipsoid (GNSS)</span><b>{s4.h}</b>
              <span className="r">N, geoid height</span><b>{s4.N}</b>
              <span className="b">H, orthometric height = h − N</span><b>{s4.H}</b>
            </div>
            <p>
              In much of Canada the geoid sits below the ellipsoid, so N is negative and H ends up bigger than h. Canada's
              height datum is CGVD2013, which is geoid-based. Values here are made up for the drawing, and the vertical
              scale is exaggerated.
            </p>
            <Pager back next="Next: the full label" go={step} />
          </div>
        </section>
        )}

        {cur === 4 && (
        <section className="step" id="s-recipe">
          <div className="plate">
            <span className="note">The label on the file</span>
            <span className="key">{ex.k}</span>
            <table className="stack">
              <thead><tr><th>Part</th><th>In this label</th><th>Status</th></tr></thead>
              <tbody>
                {ex.r.map((r, i) => (
                  <tr key={i}>
                    <td data-l="Part">{parts[i]}</td>
                    <td data-l="In label">{r[0]}</td>
                    <td data-l="Status" className={r[1]}>{r[2]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <h2>5. A full coordinate needs five parts</h2>
            <p>
              Frame, version, epoch, map projection, and a height reference. Old files often record only some of them. Pick
              a label to see what's missing.
            </p>
            <div className="seg" role="group" aria-label="Example labels">
              {examples.map((e, i) => (
                <button key={e.n} aria-pressed={i === pick} onClick={() => setPick(i)}>{e.n}</button>
              ))}
            </div>
            <div className="read" style={{ display: "block" }}>
              <b>What it means</b>
              <p style={{ margin: "6px 0 0" }}>{ex.v}</p>
            </div>
            <p className="note">
              A map projection (UTM, MTM, New Brunswick Stereographic) turns latitude and longitude into flat x/y. Change
              the frame and the x/y change too.
            </p>
            <p className="note">
              Next: check the five parts in a real file with the <Link href="/check/">coordinate file checker</Link>, or
              read any point in Canada with all five on the <Link href="/map/">map</Link>. To see what the label does to a
              distance and a bearing, run a traverse in <Link href="/cogo/">COGO</Link>.
            </p>
            <Pager back go={step} />
          </div>
        </section>
        )}
      </main>
      <footer className="band">
        Drawings explain ideas. Offsets are exaggerated, directions are illustrative, and heights are made up. Real
        numbers:{" "}
        <a href="https://natural-resources.canada.ca/science-data/science-research/geomatics/geodetic-reference-systems/canadian-spatial-reference-system-csrs-modernization">
          NRCan, CSRS modernization
        </a>{" "}
        and the{" "}
        <a href="https://webapp.csrs-scrs.nrcan-rncan.gc.ca/geod/tools-outils/trx.php?locale=en">NRCan TRX tool</a>.
      </footer>
    </>
  );
}
