"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { epoch, frame, height, MAX_EXAGGERATION, shape, type Origin } from "@/lib/refresher/figures";
import { EpochFigure, FrameFigure, HeightFigure, ShapeFigure } from "./Figures";
import { examples, parts } from "@/lib/refresher/labels";
import { useShortcuts } from "./Shortcuts";
import { useSlidingTabs } from "./SlidingTabs";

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

/** A closed "dig deeper" note, so the main flow of a step stays short. */
function Why({ q, children }: { q: string; children: ReactNode }) {
  return (
    <details className="why">
      <summary>{q}</summary>
      {children}
    </details>
  );
}

export function Refresher() {
  const [cur, setCur] = useState(0);
  const stepsRef = useSlidingTabs<HTMLElement>("[aria-current=step]", cur);
  const [flat, setFlat] = useState(MAX_EXAGGERATION);
  const [origin, setOrigin] = useState<Origin>("com");
  const [off, setOff] = useState(70);
  const [yr, setYr] = useState(2026);
  const [pos, setPos] = useState(40);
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
            A five-step refresher: the shape, the frame, the epoch, the height
            and the full label. Move the controls and watch what changes and
            what stays put.
          </p>
          <nav aria-label="Steps" className="steps" ref={stepsRef}>
            {titles.map((t, i) => (
              <button
                key={t}
                onClick={() => goTo(i)}
                aria-current={i === cur ? "step" : "false"}
              >
                {t}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main className="band learn">
        {cur === 0 && (
          <section className="step" id="s-shape">
            <div className="fig">
              <ShapeFigure g={s1} />
            </div>
            <div>
              <h2>1. The ellipsoid is just the shape</h2>
              <p>
                The real Earth is lumpy, far too irregular to compute on. It
                bulges at the equator, so we model it as a smooth, flattened
                sphere: an ellipsoid. The real flattening is tiny, about 1 part
                in 298, so the drawing exaggerates it.
              </p>
              <label htmlFor="flat">Flattening (exaggerated)</label>
              <input
                id="flat"
                type="range"
                min={0}
                max={MAX_EXAGGERATION}
                value={flat}
                onChange={(e) => setFlat(+e.target.value)}
              />
              <div className="read">
                <span>Shown</span>
                <b>{s1.shown}</b>
                <span>Equator radius, a</span>
                <b>6,378.137 km</b>
                <span>Pole radius, b</span>
                <b>6,356.752 km</b>
                <span>Difference</span>
                <b>21.4 km</b>
              </div>
              <p>
                GRS80 (used by NAD83 and NATRF2022) and WGS84 differ by about
                0.1 mm at the poles. Treat them as the same shape.{" "}
                <strong>Changing frames never changes the shape.</strong>
              </p>
              <Why q="Why not just use a sphere?">
                <p>
                  The poles are 21 km closer to the centre than the equator. On
                  a sphere, latitudes would come out wrong by up to about 20 km
                  on the ground. The ellipsoid follows the real level surface
                  to within about 100 m everywhere, and those leftover bumps
                  are dealt with separately for heights (step 4).
                </p>
              </Why>
              <Why q="Isn't NAD83 an ellipsoid?">
                <p>
                  No, and this trips up a lot of people. NAD83 is a{" "}
                  <em>frame</em> (step 2) that uses the GRS80 ellipsoid.
                  "WGS84" is confusing because it names both an ellipsoid and a
                  frame. The ellipsoid answers "what shape?"; the frame answers
                  "where exactly is it?"
                </p>
              </Why>
              <Why q="So what is the Earth's real shape?">
                <p>Surveyors deal with three surfaces:</p>
                <ul>
                  <li>
                    <strong>The ground</strong>: the physical surface you stand
                    on. Too irregular for formulas.
                  </li>
                  <li>
                    <strong>The geoid</strong>: the shape gravity gives the
                    Earth, the level surface still water would settle on. It
                    is lumpy because mass is spread unevenly (mountains, dense
                    rock deep down), and it rises and falls about ±100 m
                    against the ellipsoid worldwide. Heights use it; see step
                    4.
                  </li>
                  <li>
                    <strong>The ellipsoid</strong>: a sphere squashed at the
                    poles. GRS80's equatorial radius is 6,378,137 m; its polar
                    radius is 21 km shorter. Simple enough that positions and
                    distances on it can be computed precisely. A model, not the
                    real shape.
                  </li>
                </ul>
              </Why>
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
                The ellipsoid is only a shape. A reference frame says exactly
                where it sits: where its centre is and which way it points.
                Monuments and GNSS stations with known coordinates make it real
                on the ground. Think of the red dashed ellipse as a grid
                template laid over the Earth. In this step the monument
                (triangle) stays still and only the frame moves.
              </p>
              <div className="seg" role="group" aria-label="Frame origin">
                <button
                  aria-pressed={origin === "com"}
                  onClick={() => setOrigin("com")}
                >
                  Centre of mass
                </button>
                <button
                  aria-pressed={origin === "nad"}
                  onClick={() => setOrigin("nad")}
                >
                  NAD83 origin
                </button>
              </div>
              <label htmlFor="off">Size of NAD83 offset (exaggerated)</label>
              <input
                id="off"
                type="range"
                min={20}
                max={100}
                value={off}
                onPointerDown={() => setOrigin("nad")}
                onChange={(e) => {
                  setOrigin("nad");
                  setOff(+e.target.value);
                }}
              />
              <div className="read">
                <span>Angle from origin</span>
                <b>{s2.angle}</b>
                <span>Change</span>
                <b>{s2.change}</b>
              </div>
              <p>
                <strong>Geocentric</strong> means centred on the Earth's centre
                of mass, not spherical. ITRF, WGS84 and NATRF2022 are
                geocentric. NAD83 was set up in the 1980s and its centre is
                about 2 m off. Same shape, pinned in a different spot, so every
                coordinate reads differently. In Canada, that's the 1 to 2 m
                jump to NATRF2022.
              </p>
              <Why q="If the monument didn't move, how can its coordinates change?">
                <p>
                  Coordinates aren't stamped on the monument. They are
                  measurements from the frame's centre and axes. Measure a desk
                  from the left wall, then from the right wall: the desk hasn't
                  moved, but the numbers have. Changing frames means changing
                  the wall you measure from.
                </p>
              </Why>
              <Why q="So which coordinates are the right ones?">
                <p>
                  Both, each in its own frame. The mistake is mixing them: put
                  a NAD83 point among ITRF points and it lands 1 to 2 m from
                  where it belongs. That's why the frame's name has to travel
                  with every coordinate.
                </p>
              </Why>
              <Why q="Is 2 m a lot?">
                <p>
                  For a phone map, no. For a property corner, a pipe or a
                  building line, yes: survey work usually needs centimetres.
                </p>
              </Why>
              <Why q="What is ITRF?">
                <p>
                  The International Terrestrial Reference Frame: the world's
                  master frame, which every other frame is tied to. A
                  scientific service (the IERS) computes it from four kinds of
                  measurement made at hundreds of stations around the world:
                </p>
                <ul>
                  <li>radio telescopes timing distant quasars (VLBI)</li>
                  <li>lasers bounced off satellites (SLR)</li>
                  <li>GNSS</li>
                  <li>the French DORIS satellite beacons</li>
                </ul>
                <p>
                  Satellites orbit the centre of mass, so it sets the origin.
                  The frame is recomputed every few years with more data, which
                  is why there are versions: ITRF2008, ITRF2014, ITRF2020.
                  ITRF belongs to no plate, so in ITRF every plate is moving.
                </p>
              </Why>
              <Why q="How does ITRF relate to the pole and the stars?">
                <p>
                  <strong>The pole.</strong> ITRF's north axis points to a
                  fixed reference pole close to where the spin axis was in the
                  early 1900s. The real spin axis wanders against the crust: it
                  circles within roughly 10 m about every 14 months and slowly
                  drifts. That wobble is called polar motion. ITRF stays fixed
                  to the ground and measures the wobble instead of following
                  it.
                </p>
                <p>
                  <strong>The stars.</strong> There is also a celestial frame,
                  the ICRF, defined by the directions to distant quasars. It
                  doesn't spin. ITRF turns with the Earth inside it. Earth
                  orientation parameters connect the two: polar motion, the
                  exact spin angle (days aren't all equally long), and the slow
                  swing of the axis in space (precession and nutation). Radio
                  telescopes see quasars from stations on the ground, so they
                  tie the two frames together.
                </p>
                <p>
                  <strong>Why it matters to you.</strong> Satellite orbits are
                  computed in space, then turned into ground coordinates with
                  those parameters. That's why GNSS results come out in ITRF
                  (or WGS84, which is aligned to it). You never handle any of
                  this yourself; it's the foundation underneath.
                </p>
              </Why>
              <Why q="Why replace NAD83 with NATRF2022?">
                <ul>
                  <li>
                    <strong>GNSS works from the centre of mass.</strong>{" "}
                    Satellites orbit the Earth's centre of mass, so GNSS
                    positions come out in ITRF or WGS84. Every NAD83 user needs
                    a transformation, and when someone skips it the result is
                    off by 1 to 2 m.
                  </li>
                  <li>
                    <strong>NAD83 is built on 1980s data.</strong> It has been
                    patched through many versions (CSRS v2 to v8), and the US
                    and Canadian versions disagree by centimetres.
                  </li>
                  <li>
                    <strong>NATRF2022 fixes both.</strong> It is geocentric,
                    matches ITRF2020 to the millimetre at epoch 2020.0, is
                    shared with the US, and is designed around epochs from the
                    start.
                  </li>
                </ul>
              </Why>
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
              <p>
                The plot shows one monument's coordinates in three frames,
                measured from its NATRF2022 value at 2020.0. Drag the year.
                The ITRF2020 and NATRF2022 trails start at 2020.0, where the
                two frames coincide; the NAD83(CSRS) trail starts at 2010.0,
                the reference epoch most provinces publish at.
              </p>
              <label htmlFor="yr">Year</label>
              <input
                id="yr"
                type="range"
                min={1997}
                max={2035}
                value={yr}
                onChange={(e) => setYr(+e.target.value)}
              />
              <div className="read">
                <span>Epoch</span>
                <b>{s3.epoch}</b>
                <span className="r">ITRF2020 − NATRF2022</span>
                <b>{s3.itrfMinusNatrf}</b>
                <span>NAD83(CSRS) − NATRF2022</span>
                <b>about 1.4 m, nearly fixed</b>
                <span>NATRF2022 change since 2020.0</span>
                <b>{s3.natrfDrift}</b>
              </div>
              <p>
                <strong>Global frames</strong> (ITRF, WGS84) stay put while
                North America slides about 2 cm a year, so the monument's
                coordinates keep drifting. <strong>Plate-fixed frames</strong>{" "}
                (NAD83(CSRS), NATRF2022) move with the plate, so its coordinates
                barely change. It's like a seat on a train: measured from the
                station you're moving fast, but measured from the train car
                you're still in seat 12B.
              </p>
              <p>
                NATRF2022 combines both: it matches ITRF2020 at epoch 2020.0 and
                then moves with the plate. The ground still shifts a little
                (around Hudson Bay it rises up to about 1 cm a year as it
                rebounds from the ice sheets), so even plate-fixed coordinates
                still creep, just much less: a few mm a year here against
                about 2 cm in ITRF. So coordinates carry an{" "}
                <strong>epoch</strong> like 2010.0, and a velocity grid moves
                them between epochs.
              </p>
              <Why q="Why do coordinates barely change in a plate-fixed frame?">
                <p>
                  Coordinates are measured from the frame. A plate-fixed frame
                  rides along with the plate, so the frame and the monument
                  move together and the gap between them stays the same.
                </p>
                <p>
                  Back to the train: ITRF measures from the station (the Earth
                  as a whole), so your position keeps changing. NAD83(CSRS) and
                  NATRF2022 measure from the train car (the North American
                  plate), so you stay in seat 12B. It's "barely" and not
                  "never" because the car isn't perfectly stiff: parts of the
                  plate rise, sink or squeeze by a few mm a year (see below).
                </p>
              </Why>
              <Why q="What does an epoch mean?">
                <p>
                  The date a coordinate is true for, like the "as of" date on a
                  bank balance. 2010.0 means the very start of 2010. A
                  coordinate with no epoch is like a balance with no date: you
                  can't tell how old it is.
                </p>
              </Why>
              <Why q="Do I need to care about the epoch?">
                <p>
                  In a plate-fixed frame, mostly for precise work or old data: a
                  few mm a year adds up to a few cm over decades. In ITRF, or
                  with a GNSS service that gives ITRF results, always: 2 cm a
                  year is 20 cm in ten years.
                </p>
              </Why>
              <Why q="Why pin a frame to the plate at all?">
                <p>
                  So coordinates stay put for decades, and a missing or wrong
                  epoch costs millimetres, not decimetres. In ITRF every Canadian
                  monument moves about 2 cm a year: 20 cm in ten years. That
                  would break property boundaries, GIS layers and stakeout.
                  NATRF2022 keeps the idea for the same reason, but does it
                  more cleanly: ITRF2020 at 2020.0 plus one plate rotation, so
                  going to or from ITRF is an exact formula.
                </p>
              </Why>
              <Why q="Does the whole plate move the same way?">
                <p>
                  No. A plate turns around a pole (North America's is near
                  Ecuador), so speed and direction depend on where you are.
                  Against ITRF, Fredericton moves about 1.7 cm a year toward
                  the west-northwest and Vancouver about 2.1 cm a year toward
                  the southwest. On the rigid part of the plate, distances
                  between points still don't change.
                </p>
                <p>
                  And the plate isn't fully rigid: the land around Hudson Bay is
                  rising while a band along the Great Lakes sinks slightly,
                  Vancouver Island is squeezed northeast a few mm a year by
                  the Cascadia subduction zone, and deltas and permafrost
                  settle. A plate-fixed frame removes only the rigid turning.
                  The velocity grid handles the rest.
                </p>
              </Why>
              <Why q="Do NAD83(CSRS) coordinates change?">
                <p>
                  Yes, slowly: the monument's coordinate today drifts a few mm
                  a year, as the plot shows. The published value stays put
                  because it is stated at a fixed reference epoch (2010.0 in
                  most provinces; older values used 1997.0 or 2002.0). The
                  velocity grid brings it forward to today's date.
                </p>
                <p>
                  Published values did change by centimetres between
                  versions (v2 to v8). That was better measurement, not the
                  ground moving. The original 1986 NAD83 was never updated, so
                  its errors and ground motion built up as distortion.
                </p>
              </Why>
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
                The ellipsoid is smooth, but sea level isn't. The{" "}
                <span className="r">geoid</span> is the level surface of
                gravity, close to where the sea would sit if only gravity acted
                on it. It continues under the land, and orthometric heights (H)
                are measured up from it. The ellipsoidal height h is measured
                from the smooth ellipsoid. Move the point along the ground.
              </p>
              <label htmlFor="pos">Position along the profile</label>
              <input
                id="pos"
                type="range"
                min={10}
                max={96}
                value={pos}
                onChange={(e) => setPos(+e.target.value)}
              />
              <div className="read">
                <span>h, ellipsoidal height (GNSS)</span>
                <b>{s4.h}</b>
                <span className="r">N, geoid height</span>
                <b>{s4.N}</b>
                <span className="b">H, orthometric height = h − N</span>
                <b>{s4.H}</b>
              </div>
              <p>
                In most of Canada the geoid sits below the ellipsoid (N is
                about −45 m at Hudson Bay, −34 m at Ottawa, −19 m at
                Vancouver), so H ends up bigger than h. In a few places it sits
                above (about +7 m at Whitehorse, +10 m at St. John's, +19 m at
                Alert), so N is positive and H is smaller than h. The profile
                crosses from one to the other. Canada's height datum is
                CGVD2013, which is geoid-based. Values in the drawing are made
                up, and the vertical scale is exaggerated.
              </p>
              <Why q="Why is my GNSS height tens of metres off the map height?">
                <p>
                  Nothing is wrong. GNSS gives h, measured from the ellipsoid.
                  Maps, benchmarks and plans give H, measured from the geoid. In
                  much of Canada the geoid lies tens of metres below the
                  ellipsoid, so h comes out tens of metres smaller than H. Where
                  N is positive, as in St. John's, it's the other way round.
                  Either way, convert with H = h − N.
                </p>
              </Why>
              <Why q="Which height should I use?">
                <p>
                  H for anything to do with water or level: drainage, flood
                  lines, floor and road elevations, benchmarks. h is the raw
                  GNSS number; convert it before it goes on a plan.
                </p>
              </Why>
              <Why q="Why does water care about H and not h?">
                <p>
                  Water flows downhill along gravity, and the geoid is a level
                  surface of gravity. The geoid tilts against the ellipsoid, so
                  water can run from a lower h to a higher h. It always runs
                  toward a lower H (apart from tiny corrections).
                </p>
              </Why>
              <Why q="How does land, far from the sea, have a sea level?">
                <p>
                  Picture narrow canals cut from the ocean under the continent.
                  The water in them would settle on the geoid, so "height above
                  sea level" in Winnipeg means height above that imagined water
                  surface. Today it isn't carried in from the coast by levelling.
                  It comes from a gravity-based geoid model (CGG2013a):
                  H = h − N.
                </p>
              </Why>
              <Why q="Is sea level the same everywhere?">
                <p>
                  No. Currents, water temperature, salinity and wind pile water
                  up unevenly, so mean sea level departs from the geoid by up to
                  1 to 2 m, and the Atlantic and Pacific don't sit at quite the
                  same level.
                </p>
                <p>
                  <strong>CGVD28</strong>, the old datum, was tied to mean sea
                  level at a few tide gauges and carried inland by levelling,
                  so those differences and levelling errors built up into
                  decimetres of distortion across the country.{" "}
                  <strong>CGVD2013</strong> drops tide gauges. It is one level
                  surface of gravity (W₀ = 62,636,856.0 m²/s²), chosen to match
                  average North American coastal sea level, so it is the same
                  everywhere by definition.
                </p>
              </Why>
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
                <thead>
                  <tr>
                    <th>Part</th>
                    <th>In this label</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {ex.r.map((r, i) => (
                    <tr key={i}>
                      <td data-l="Part">{parts[i]}</td>
                      <td data-l="In label">{r[0]}</td>
                      <td data-l="Status" className={r[1]}>
                        {r[2]}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h2>5. A full coordinate needs five parts</h2>
              <p>
                Frame, version, epoch, map projection, and a height reference.
                Old files often record only some of them. Pick a label to see
                what's missing.
              </p>
              <div className="seg" role="group" aria-label="Example labels">
                {examples.map((e, i) => (
                  <button
                    key={e.n}
                    aria-pressed={i === pick}
                    onClick={() => setPick(i)}
                  >
                    {e.n}
                  </button>
                ))}
              </div>
              <div className="read" style={{ display: "block" }}>
                <b>What it means</b>
                <p style={{ margin: "6px 0 0" }}>{ex.v}</p>
              </div>
              <p className="note">
                A map projection (UTM, MTM, New Brunswick Stereographic) turns
                latitude and longitude into flat x/y. Change the frame and the
                x/y change too.
              </p>
              <Why q="Why can't software just guess the missing parts?">
                <p>
                  Every guess can be wrong by a lot. Original NAD83 and
                  NAD83(CSRS) can differ by decimetres. A missing epoch hides
                  years of drift. A missing height reference could mean "from
                  the geoid" or "from the ellipsoid", which are tens of metres
                  apart. A guess is fine as a start, but a person has to
                  confirm it.
                </p>
              </Why>
              <Why q="What is a version, like v8?">
                <p>
                  Each time NRCan recomputes NAD83(CSRS) with more and better
                  data, it numbers the result. Neighbouring versions differ by
                  up to a few centimetres, so precise work needs the number.
                </p>
              </Why>
              <p className="note">
                Next: check the five parts in a real file with the{" "}
                <Link href="/">coordinate file checker</Link>, or read any
                point in Canada with all five on the{" "}
                <Link href="/map/">map</Link>. To see what the label does to a
                distance and a bearing, run a traverse in{" "}
                <Link href="/cogo/">COGO</Link>.
              </p>
              <Pager back go={step} />
            </div>
          </section>
        )}
        <p className="learn-sources note">
          Drawings explain ideas. Offsets are exaggerated, directions are
          illustrative, and heights are made up. Real numbers:{" "}
          <a href="https://natural-resources.canada.ca/science-data/science-research/geomatics/geodetic-reference-systems/canadian-spatial-reference-system-csrs-modernization">
            NRCan, CSRS modernization
          </a>{" "}
          and the{" "}
          <a href="https://webapp.csrs-scrs.nrcan-rncan.gc.ca/geod/tools-outils/trx.php?locale=en">
            NRCan TRX tool
          </a>
          .
        </p>
      </main>
    </>
  );
}
