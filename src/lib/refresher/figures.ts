// Pure geometry for the four refresher figures. Each function takes the control
// values and returns the numbers the figure draws plus the readouts shown beside
// it. No markup here, so it is easy to unit test; see components/Figures.tsx.

const fx = (n: number, d = 1) => n.toFixed(d);

export type Origin = "com" | "nad";
export type Pt = [x: number, y: number];

/** Real flattening of GRS80, 1/298.257. */
export const F = 0.0033528;
/** The most the drawing exaggerates it: at 50× the pole is visibly in, without turning the Earth into a lozenge. */
export const MAX_EXAGGERATION = 50;

/** `times` is how many times the real flattening to draw, 0 (a sphere) to MAX_EXAGGERATION. */
export function shape(times: number) {
  const k = Math.max(0, Math.min(MAX_EXAGGERATION, times)), a = 130, b = a * (1 - F * k);
  return {
    cx: 180, cy: 150, a, b,
    shown: k === 0 ? "a sphere" : `${Math.round(k)}× real flattening`,
  };
}

export function frame(origin: Origin, off: number) {
  const cx = 180, cy = 150, a = 125, b = 108, ph = (48 * Math.PI) / 180;
  const mx = cx + a * Math.cos(ph), my = cy - b * Math.sin(ph);
  const k = origin === "nad" ? off / 100 : 0;
  const tx = cx + 24 * k, ty = cy + 18 * k;
  const lat = [-60, -30, 0, 30, 60].map((d) => {
    const r = (d * Math.PI) / 180;
    return { y: ty - b * Math.sin(r), w: a * Math.cos(r) };
  });
  const ang = (Math.atan2(ty - my, mx - tx) * 180) / Math.PI;
  const base = (Math.atan2(cy - my, mx - cx) * 180) / Math.PI;
  return {
    cx, cy, a, b, mx, my, tx, ty, lat,
    showOrigin: k > 0,
    angle: fx(ang) + "°",
    change: k > 0 ? fx(ang - base) + "° (exaggerated)" : "none",
  };
}

// Epoch plot: 90 px to the metre, north up. The grid spans 1.5 m west to 1 m east and 0.5 m south to
// 1.5 m north of the monument's NATRF2022 value at 2020.0, which holds NAD83(CSRS) and the ITRF point and its trail for any year from 1997 to 2035.
const EP = { cx: 210, cy: 170, s: 90, e0: -1.5, e1: 1, n0: -0.5, n1: 1.5 };
/** NAD83(CSRS)'s trail starts at 2010.0, the reference epoch most provinces publish at. */
const NAD83_EPOCH = 2010;

export function epoch(y: number) {
  const { cx, cy, s } = EP, dt = y - 2020;
  // v: the plate's rigid turning against ITRF. r: motion within the plate (rebound, strain) that a
  // plate-fixed frame keeps, about 3 mm/yr south-southeast, as south of Hudson Bay. Metres a year, east and north.
  const v = [-0.019, 0.006], r = [0.001, -0.003];
  const P = (e: number, n: number): Pt => [cx + e * s, cy - n * s];
  const box = { x0: cx + EP.e0 * s, x1: cx + EP.e1 * s, y0: cy - EP.n1 * s, y1: cy - EP.n0 * s };
  const vlines: { x: number; w: number }[] = [];
  for (let e = EP.e0; e <= EP.e1 + 0.01; e += 0.5) vlines.push({ x: cx + e * s, w: e === 0 ? 1 : 0.5 });
  const hlines: { y: number; w: number }[] = [];
  for (let n = EP.n0; n <= EP.n1 + 0.01; n += 0.5) hlines.push({ y: cy - n * s, w: n === 0 ? 1 : 0.5 });
  const trail: Pt[] = [], plateTrail: Pt[] = [], nad83Trail: Pt[] = [];
  // Each trail runs from its anchor epoch to the chosen year, in either direction: 2020.0 for ITRF2020 and
  // NATRF2022, where the two coincide, and 2010.0 for NAD83(CSRS), its reference epoch in most provinces.
  const span = (from: number) => {
    const ts: number[] = [];
    for (let t = Math.min(y, from); t <= Math.max(y, from); t++) ts.push(t - 2020);
    return ts;
  };
  for (const t of span(2020)) {
    trail.push(P((v[0] + r[0]) * t, (v[1] + r[1]) * t));
    plateTrail.push(P(r[0] * t, r[1] * t));
  }
  for (const t of span(NAD83_EPOCH)) nad83Trail.push(P(-0.9 + r[0] * t, 1.1 + r[1] * t));
  return {
    cx, cy, box, metre: s, vlines, hlines, trail, plateTrail, nad83Trail,
    natrf: P(r[0] * dt, r[1] * dt),
    itrf: P((v[0] + r[0]) * dt, (v[1] + r[1]) * dt),
    nad83: P(-0.9 + r[0] * dt, 1.1 + r[1] * dt),
    /** Where NAD83(CSRS) sits at its 2010.0 anchor. Its label stays here so it doesn't slide around. */
    nad83Ref: P(-0.9 + r[0] * (NAD83_EPOCH - 2020), 1.1 + r[1] * (NAD83_EPOCH - 2020)),
    epoch: y + ".0",
    itrfMinusNatrf: fx(Math.hypot(v[0], v[1]) * Math.abs(dt) * 100, 0) + " cm",
    natrfDrift: fx(Math.hypot(r[0], r[1]) * Math.abs(dt) * 100) + " cm",
  };
}

// Made-up terrain and geoid profiles, for illustration only. The geoid starts below the ellipsoid, as in most of
// Canada, and crosses above it toward the right, as at Whitehorse or St. John's, so the slider shows both signs of N.
const Ng = (t: number) => -24 + 46 * t * t + 3 * Math.sin(t * 9);
const Hg = (t: number) => -18 + 110 * (1 - Math.exp(-t * 3.2)) + 9 * Math.sin(t * 18);

export function height(pos: number) {
  const t = pos / 100, X = (u: number) => 20 + 320 * u, Y = (h: number) => 190 - 1.45 * h;
  const terrain: Pt[] = [], geoid: Pt[] = [], sea: Pt[] = [];
  for (let i = 0; i <= 80; i++) {
    const u = i / 80;
    terrain.push([X(u), Y(Hg(u) + Ng(u))]);
    geoid.push([X(u), Y(Ng(u))]);
    if (u <= 0.12) sea.push([X(u), Y(Ng(u))]);
  }
  const N = Ng(t), H = Hg(t), h = H + N;
  return {
    terrain, geoid, sea, seaEndX: X(0.12),
    px: X(t), y0: Y(0), yN: Y(N), yh: Y(h), yN0: Y(Ng(0)),
    hValue: h, NValue: N, HValue: H,
    h: fx(h) + " m", N: fx(N) + " m", H: fx(H) + " m",
  };
}
