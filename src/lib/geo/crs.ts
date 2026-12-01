// Registry of coordinate reference systems the checker can read.
//
// Projection parameters are copied from the EPSG definitions on epsg.io (fetched
// 2026-12-01; codes listed per entry). Every entry uses the GRS80 ellipsoid and no
// datum shift: the map only needs metre-level placement, and frame differences
// (NAD83 original vs CSRS vs ITRF) are handled as labels, not maths.
import proj4 from "proj4";

export type Crs = {
  id: string;
  name: string;
  group: "Geographic" | "UTM" | "MTM" | "Provincial";
  kind: "geographic" | "projected";
  proj?: string;
  /** EPSG codes with these projection parameters: NAD83 (original) and NAD83(CSRS). */
  epsg?: { nad83?: number; csrs?: number };
  /** Rough area of use in degrees: [west, south, east, north]. */
  area: [number, number, number, number];
};

const GRS80 = "+ellps=GRS80 +units=m +no_defs";
const CAN_LAT: [number, number] = [41.6, 84];

const utm = (zone: number): Crs => {
  const cm = -183 + zone * 6;
  return {
    id: `utm${zone}n`, name: `UTM zone ${zone}N`, group: "UTM", kind: "projected",
    proj: `+proj=utm +zone=${zone} ${GRS80}`,
    area: [cm - 3, CAN_LAT[0], cm + 3, CAN_LAT[1]],
  };
};

// MTM central meridians (EPSG:32181 to 32197). Zone 12 is east of zone 11 in Ontario.
const MTM_CM: Record<number, number> = {
  1: -53, 2: -56, 3: -58.5, 4: -61.5, 5: -64.5, 6: -67.5, 7: -70.5, 8: -73.5, 9: -76.5,
  10: -79.5, 11: -82.5, 12: -81, 13: -84, 14: -87, 15: -90, 16: -93, 17: -96,
};
// Zones 1 and 2 are only 1.5° from their neighbours, so their strips are narrower.
const MTM_HALF: Record<number, number> = { 1: 1.5, 2: 1.5 };

const mtm = (zone: number): Crs => {
  const cm = MTM_CM[zone];
  const half = MTM_HALF[zone] ?? 1.5;
  return {
    id: `mtm${zone}`, name: `MTM zone ${zone}`, group: "MTM", kind: "projected",
    proj: `+proj=tmerc +lat_0=0 +lon_0=${cm} +k=0.9999 +x_0=304800 +y_0=0 ${GRS80}`,
    epsg: { nad83: 32180 + zone, csrs: zone >= 3 && zone <= 10 ? 2942 + zone : undefined },
    area: [cm - half - 0.5, CAN_LAT[0], cm + half + 0.5, 63],
  };
};

export const UTM_ZONES = Array.from({ length: 16 }, (_, i) => i + 7);
export const MTM_ZONES = Array.from({ length: 17 }, (_, i) => i + 1);

export const CRS_LIST: Crs[] = [
  { id: "geographic", name: "Geographic latitude and longitude", group: "Geographic", kind: "geographic", area: [-180, -90, 180, 90] },
  ...UTM_ZONES.map(utm),
  ...MTM_ZONES.map(mtm),
  {
    id: "nb-stereo", name: "New Brunswick Stereographic", group: "Provincial", kind: "projected",
    proj: `+proj=sterea +lat_0=46.5 +lon_0=-66.5 +k=0.999912 +x_0=2500000 +y_0=7500000 ${GRS80}`,
    epsg: { csrs: 2953 }, area: [-69.1, 44.5, -63.7, 48.1],
  },
  {
    id: "pei-stereo", name: "Prince Edward Island Stereographic", group: "Provincial", kind: "projected",
    proj: `+proj=sterea +lat_0=47.25 +lon_0=-63 +k=0.999912 +x_0=400000 +y_0=800000 ${GRS80}`,
    epsg: { csrs: 2954 }, area: [-64.5, 45.9, -61.9, 47.1],
  },
  {
    id: "ab-10tm-forest", name: "Alberta 10-TM (Forest)", group: "Provincial", kind: "projected",
    proj: `+proj=tmerc +lat_0=0 +lon_0=-115 +k=0.9992 +x_0=500000 +y_0=0 ${GRS80}`,
    epsg: { nad83: 3400, csrs: 3402 }, area: [-120.1, 48.9, -109.9, 60.1],
  },
  {
    id: "ab-10tm-resource", name: "Alberta 10-TM (Resource)", group: "Provincial", kind: "projected",
    proj: `+proj=tmerc +lat_0=0 +lon_0=-115 +k=0.9992 +x_0=0 +y_0=0 ${GRS80}`,
    epsg: { nad83: 3401, csrs: 3403 }, area: [-120.1, 48.9, -109.9, 60.1],
  },
  {
    id: "qc-lambert", name: "Quebec Lambert", group: "Provincial", kind: "projected",
    proj: `+proj=lcc +lat_0=44 +lon_0=-68.5 +lat_1=60 +lat_2=46 +x_0=0 +y_0=0 ${GRS80}`,
    epsg: { nad83: 32198, csrs: 6622 }, area: [-79.8, 44.9, -57.1, 62.6],
  },
];

const BY_ID = new Map(CRS_LIST.map((c) => [c.id, c]));

export function getCrs(id: string | undefined): Crs | undefined {
  return id ? BY_ID.get(id) : undefined;
}

/** Look up a CRS and its frame from an EPSG code we have verified. */
export function fromEpsg(code: number): { crs: Crs; frame: "NAD83(CSRS)" | "NAD83 (unspecified)"; version?: string } | undefined {
  for (const crs of CRS_LIST) {
    if (crs.epsg?.csrs === code) return { crs, frame: "NAD83(CSRS)", version: code === 6622 ? "v2" : undefined };
    if (crs.epsg?.nad83 === code) return { crs, frame: "NAD83 (unspecified)" };
  }
  return undefined;
}

const GEO = "+proj=longlat +ellps=GRS80 +no_defs";

/** Projected easting/northing in metres to [lon, lat] degrees. */
export function inverse(crs: Crs, easting: number, northing: number): [number, number] {
  if (crs.kind === "geographic" || !crs.proj) throw new Error("inverse() needs a projected CRS");
  const [lon, lat] = proj4(crs.proj, GEO, [easting, northing]);
  return [lon, lat];
}

/** [lon, lat] degrees to projected [easting, northing] in metres. */
export function forward(crs: Crs, lon: number, lat: number): [number, number] {
  if (crs.kind === "geographic" || !crs.proj) throw new Error("forward() needs a projected CRS");
  const [e, n] = proj4(GEO, crs.proj, [lon, lat]);
  return [e, n];
}

/** True when a position is inside the CRS's rough area of use. */
export function inArea(crs: Crs, [lon, lat]: [number, number]): boolean {
  const [w, s, e, n] = crs.area;
  return Number.isFinite(lon) && Number.isFinite(lat) && lon >= w && lon <= e && lat >= s && lat <= n;
}

/** UTM zone whose central meridian is nearest the longitude. */
export function utmZoneFor(lon: number): number {
  return Math.floor((lon + 180) / 6) + 1;
}

/** Rough bounding box of Canada, generous at the edges. */
export const CANADA = { west: -141.1, east: -52.5, south: 41.6, north: 83.2 };

export function inCanadaBox(lon: number, lat: number): boolean {
  return lon >= CANADA.west && lon <= CANADA.east && lat >= CANADA.south && lat <= CANADA.north;
}
