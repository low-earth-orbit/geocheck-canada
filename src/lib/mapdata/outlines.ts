import type { Feature, FeatureCollection, Geometry, Position } from "geojson";

const jumps = (ring: Position[]) => ring.some((p, i) => i > 0 && Math.abs(p[0] - ring[i - 1][0]) > 180);
const unwrap = (ring: Position[]) => (jumps(ring) ? ring.map(([x, y]) => [x < 0 ? x + 360 : x, y]) : ring);

/** Make outlines safe to draw on a flat map:
 *  rings that cross the antimeridian (Russia, Fiji) are unwrapped past 180° instead of
 *  being drawn as a band across the whole map, and Antarctica (a ring around the pole,
 *  irrelevant here) is dropped. */
export function flatOutlines(fc: FeatureCollection): FeatureCollection {
  const features: Feature[] = [];
  for (const f of fc.features) {
    if (String(f.id) === "010" || f.properties?.name === "Antarctica") continue;
    features.push({ ...f, geometry: fixGeometry(f.geometry) });
  }
  return { ...fc, features };
}

function fixGeometry(g: Geometry): Geometry {
  switch (g.type) {
    case "Polygon": return { ...g, coordinates: g.coordinates.map(unwrap) };
    case "MultiPolygon": return { ...g, coordinates: g.coordinates.map((p) => p.map(unwrap)) };
    case "LineString": return { ...g, coordinates: unwrap(g.coordinates) };
    case "MultiLineString": return { ...g, coordinates: g.coordinates.map(unwrap) };
    default: return g;
  }
}
