// Approximate offset between ITRF2020 and NAD83(CSRS) at a point, for illustration.
//
// Parameters: EPSG:10415 "ITRF2020 to NAD83(CSRS)v8 (1)", time-dependent position vector
// transformation (EPSG method 1053), reference epoch 2010.0, read from epsg.io on 2026-12-01.
// WGS84 is treated as ITRF2020 here, which is only good to a few centimetres.
import { GRS80 } from "./scale";

const MAS = Math.PI / 180 / 3600 / 1000; // milliarcseconds to radians

export const ITRF2020_TO_CSRS = {
  epoch: 2010,
  t: [1.0039, -1.90961, -0.54117], // m
  r: [-26.78138, 0.42027, -10.93206], // mas
  s: -0.05109, // ppb
  dt: [0.00079, -0.0007, -0.00124], // m/yr
  dr: [-0.06667, 0.75744, 0.05133], // mas/yr
  ds: -0.07201, // ppb/yr
};

type V3 = [number, number, number];
const RAD = Math.PI / 180;
const e2 = (() => { const f = 1 / GRS80.rf; return f * (2 - f); })();

export function toEcef(lon: number, lat: number, h: number): V3 {
  const sl = Math.sin(lat * RAD), cl = Math.cos(lat * RAD);
  const N = GRS80.a / Math.sqrt(1 - e2 * sl * sl);
  return [(N + h) * cl * Math.cos(lon * RAD), (N + h) * cl * Math.sin(lon * RAD), (N * (1 - e2) + h) * sl];
}

export function fromEcef([x, y, z]: V3): V3 {
  const lon = Math.atan2(y, x), p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - e2)), h = 0;
  for (let i = 0; i < 6; i++) {
    const N = GRS80.a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
    h = p / Math.cos(lat) - N;
    lat = Math.atan2(z, p * (1 - (e2 * N) / (N + h)));
  }
  return [lon / RAD, lat / RAD, h];
}

/** ITRF2020 to NAD83(CSRS) at an epoch (decimal year), position vector convention. */
export function itrfToCsrs(x: V3, epoch: number): V3 {
  const P = ITRF2020_TO_CSRS, dy = epoch - P.epoch;
  const [tx, ty, tz] = P.t.map((v, i) => v + P.dt[i] * dy);
  const [rx, ry, rz] = P.r.map((v, i) => (v + P.dr[i] * dy) * MAS);
  const s = (P.s + P.ds * dy) * 1e-9;
  const [X, Y, Z] = x;
  return [
    tx + (1 + s) * (X - rz * Y + ry * Z),
    ty + (1 + s) * (rz * X + Y - rx * Z),
    tz + (1 + s) * (-ry * X + rx * Y + Z),
  ];
}

/** NAD83(CSRS) to ITRF2020, by iterating the forward transformation (converges to well under 1 mm). */
export function csrsToItrf(x: V3, epoch: number): V3 {
  let g: V3 = [...x];
  for (let i = 0; i < 3; i++) {
    const f = itrfToCsrs(g, epoch);
    g = [g[0] + x[0] - f[0], g[1] + x[1] - f[1], g[2] + x[2] - f[2]];
  }
  return g;
}

/** Where a NAD83(CSRS) point sits in ITRF2020 at an epoch, as east/north/up metres from its CSRS position. */
export function itrfOffset(lon: number, lat: number, h: number, epoch: number) {
  const a = toEcef(lon, lat, h);
  const b = csrsToItrf(a, epoch);
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const sl = Math.sin(lat * RAD), cl = Math.cos(lat * RAD), so = Math.sin(lon * RAD), co = Math.cos(lon * RAD);
  const east = -so * d[0] + co * d[1];
  const north = -sl * co * d[0] - sl * so * d[1] + cl * d[2];
  const up = cl * co * d[0] + cl * so * d[1] + sl * d[2];
  return { east, north, up, horizontal: Math.hypot(east, north) };
}
