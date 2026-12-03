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
// 1.5 m north of the NATRF2022 point, which holds NAD83(CSRS) and the whole ITRF trail from 1997 to 2035.
const EP = { cx: 210, cy: 170, s: 90, e0: -1.5, e1: 1, n0: -0.5, n1: 1.5 };

export function epoch(y: number) {
  const { cx, cy, s } = EP, v = [-0.019, 0.006];
  const P = (e: number, n: number): Pt => [cx + e * s, cy - n * s];
  const box = { x0: cx + EP.e0 * s, x1: cx + EP.e1 * s, y0: cy - EP.n1 * s, y1: cy - EP.n0 * s };
  const vlines: { x: number; w: number }[] = [];
  for (let e = EP.e0; e <= EP.e1 + 0.01; e += 0.5) vlines.push({ x: cx + e * s, w: e === 0 ? 1 : 0.5 });
  const hlines: { y: number; w: number }[] = [];
  for (let n = EP.n0; n <= EP.n1 + 0.01; n += 0.5) hlines.push({ y: cy - n * s, w: n === 0 ? 1 : 0.5 });
  const trail: Pt[] = [];
  for (let t = 1997; t <= y; t++) trail.push(P(v[0] * (t - 2020), v[1] * (t - 2020)));
  return {
    cx, cy, box, metre: s, vlines, hlines, trail,
    itrf: P(v[0] * (y - 2020), v[1] * (y - 2020)),
    nad83: P(-0.9, 1.1),
    epoch: y + ".0",
    itrfMinusNatrf: fx(Math.hypot(v[0], v[1]) * Math.abs(y - 2020) * 100, 0) + " cm",
  };
}

// Made-up terrain and geoid profiles, for illustration only.
const Ng = (t: number) => -24 + 5 * Math.sin(t * 7);
const Hg = (t: number) => -18 + 120 * (1 - Math.exp(-t * 3.2)) + 9 * Math.sin(t * 18);

export function height(pos: number) {
  const t = pos / 100, X = (u: number) => 20 + 320 * u, Y = (h: number) => 190 - 1.8 * h;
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
