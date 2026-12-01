import proj4 from "proj4";
import { describe, expect, it } from "vitest";
import { getCrs } from "./crs";
import { elevationFactor, gridGround, pointFactors } from "./scale";

describe("scale factor and convergence", () => {
  // Snyder, Map Projections: A Working Manual (USGS PP 1395, 1987), p. 269: transverse Mercator
  // on the Clarke 1866 ellipsoid, central meridian 75°W, k0 0.9996, at 40°30'N 73°30'W.
  // Published: x = 127,106.5 m, y = 4,484,124.4 m, k = 0.9997989.
  const clarke = { a: 6378206.4, rf: 294.9786982 };
  const snyder = "+proj=tmerc +lat_0=0 +lon_0=-75 +k=0.9996 +x_0=0 +y_0=0 +a=6378206.4 +rf=294.9786982 +no_defs";

  it("matches Snyder's worked example", () => {
    const [x, y] = proj4(`+proj=longlat +a=6378206.4 +rf=294.9786982 +no_defs`, snyder, [-73.5, 40.5]);
    expect(x).toBeCloseTo(127106.5, 0);
    expect(y).toBeCloseTo(4484124.4, 0);
    expect(pointFactors(snyder, -73.5, 40.5, clarke).k).toBeCloseTo(0.9997989, 6);
  });

  it("gives k0 and zero convergence on the central meridian", () => {
    const utm = pointFactors(getCrs("utm19n")!.proj!, -69, 46);
    expect(utm.k).toBeCloseTo(0.9996, 7);
    expect(utm.convergence).toBeCloseTo(0, 6);
    expect(pointFactors(getCrs("mtm7")!.proj!, -70.5, 46).k).toBeCloseTo(0.9999, 7);
    expect(pointFactors(getCrs("nb-stereo")!.proj!, -66.5, 46.5).k).toBeCloseTo(0.999912, 7);
  });

  it("has convergence close to Δλ·sin φ, positive east of the central meridian", () => {
    const c = pointFactors(getCrs("utm19n")!.proj!, -67, 46).convergence;
    expect(c).toBeCloseTo(2 * Math.sin((46 * Math.PI) / 180), 2);
    expect(pointFactors(getCrs("utm19n")!.proj!, -71, 46).convergence).toBeLessThan(0);
  });

  it("elevation factor: about 15.7 ppm smaller per 100 m of height", () => {
    expect((1 - elevationFactor(46, 100)) * 1e6).toBeCloseTo(15.7, 1);
  });

  it("combines scale and elevation factors", () => {
    const g = gridGround(getCrs("utm19n")!, -66.65, 45.96, 30)!;
    expect(g.combined).toBeCloseTo(g.k * g.elevation!, 12);
    expect(gridGround(getCrs("geographic")!, 0, 0)).toBeUndefined();
  });
});
