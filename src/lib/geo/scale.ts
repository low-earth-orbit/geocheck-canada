// Point scale factor, grid convergence and elevation factor for a projection,
// computed numerically from the projection itself so every CRS in the registry is covered.
import proj4 from "proj4";
import type { Crs } from "./crs";

export type Ellipsoid = { a: number; rf: number };
export const GRS80: Ellipsoid = { a: 6378137, rf: 298.257222101 };

const RAD = Math.PI / 180;

/** Meridian (M) and prime vertical (N) radii of curvature at a latitude. */
export function radii(lat: number, { a, rf }: Ellipsoid = GRS80) {
  const f = 1 / rf, e2 = f * (2 - f);
  const w = 1 - e2 * Math.sin(lat * RAD) ** 2;
  return { M: (a * (1 - e2)) / w ** 1.5, N: a / Math.sqrt(w) };
}

export type Factors = {
  /** Point scale factor: grid distance / ellipsoid distance. */
  k: number;
  /** Grid convergence in degrees: positive when grid north is east of true north. */
  convergence: number;
};

/** Scale factor and convergence of a proj4 projection at a position (degrees). */
export function pointFactors(proj: string, lon: number, lat: number, ell: Ellipsoid = GRS80): Factors {
  const geo = `+proj=longlat +a=${ell.a} +rf=${ell.rf} +no_defs`;
  const d = 1e-5; // degrees, about 1 m
  const [e1, n1] = proj4(geo, proj, [lon, lat - d]);
  const [e2, n2] = proj4(geo, proj, [lon, lat + d]);
  const dE = e2 - e1, dN = n2 - n1;
  const { M } = radii(lat, ell);
  return { k: Math.hypot(dE, dN) / (M * 2 * d * RAD), convergence: -Math.atan2(dE, dN) / RAD };
}

/** Elevation (height) factor R / (R + h), with R the Gaussian mean radius. */
export function elevationFactor(lat: number, h: number, ell: Ellipsoid = GRS80) {
  const { M, N } = radii(lat, ell);
  const R = Math.sqrt(M * N);
  return R / (R + h);
}

export type GridGround = Factors & { elevation?: number; combined: number; lon: number; lat: number; h?: number };

/** Grid-to-ground factors for a registry CRS at a position, with an optional height in metres. */
export function gridGround(crs: Crs, lon: number, lat: number, h?: number): GridGround | undefined {
  if (crs.kind !== "projected" || !crs.proj) return undefined;
  const f = pointFactors(crs.proj, lon, lat);
  const elevation = h === undefined ? undefined : elevationFactor(lat, h);
  return { ...f, elevation, combined: f.k * (elevation ?? 1), lon, lat, h };
}
