// Synthetic sample files for the demo and the tests. The points are made up:
// small traverses near Fredericton, Halifax, Edmonton, Quebec City and Moncton.
// Public monument data was not usable (Nova Scotia's download needs a login,
// Alberta's site was down), so nothing here is a real survey. Each sample shows
// one kind of problem, and `expect` lists the rules it should trigger.
import { forward, getCrs } from "@/lib/geo/crs";

export type Sample = { id: string; title: string; filename: string; text: string; expect: string[] };

/** Samples that should pass every check; the rest each show a problem. */
export const CLEAN = new Set(["complete", "ab-10tm", "nb-epsg"]);

const BASE: { id: string; lat: number; lon: number; h: number; code: string }[] = Array.from({ length: 12 }, (_, i) => ({
  id: String(101 + i),
  lat: 45.9581 + i * 0.00041 + Math.sin(i) * 0.00012,
  lon: -66.6512 + i * 0.00063 - Math.cos(i * 1.3) * 0.0001,
  h: 18.4 + i * 1.7 + Math.sin(i * 2) * 0.6,
  code: ["IP", "IP", "CP", "BLDG", "BLDG", "FH", "CP", "IP", "TREE", "TREE", "MH", "CP"][i],
}));

/** The Fredericton traverse moved to another site. */
const near = (lon0: number, lat0: number) =>
  BASE.map((p) => ({ ...p, lon: p.lon - BASE[0].lon + lon0, lat: p.lat - BASE[0].lat + lat0 }));

/** Rows of id, northing, easting, height, code in a projection. */
const nezd = (crsId: string, pts: typeof BASE, sep = ",", dp = 3) => {
  const crs = getCrs(crsId)!;
  return pts.map((p) => {
    const [e, n] = forward(crs, p.lon, p.lat);
    return [p.id, n.toFixed(dp), e.toFixed(dp), p.h.toFixed(dp), p.code].join(sep);
  });
};

/** Degrees, minutes and seconds with a hemisphere letter. */
const dms = (v: number, pos: string, neg: string) => {
  const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), sec = (a - d - m / 60) * 3600;
  return `${d}°${String(m).padStart(2, "0")}'${sec.toFixed(4).padStart(7, "0")}"${v < 0 ? neg : pos}`;
};

const z19 = getCrs("utm19n")!;
const en = BASE.map((p) => forward(z19, p.lon, p.lat));
const f3 = (v: number) => v.toFixed(3);
const f8 = (v: number) => v.toFixed(8);

const pnezd = BASE.map((p, i) => [p.id, f3(en[i][1]), f3(en[i][0]), f3(p.h), p.code].join(",")).join("\n");
const penzd = BASE.map((p, i) => [p.id, f3(en[i][0]), f3(en[i][1]), f3(p.h), p.code].join(",")).join("\n");

export const SAMPLES: Sample[] = [
  {
    id: "export",
    title: "Survey export, label in the file name",
    filename: "job-2041_NAD83_UTM19N.csv",
    text: pnezd,
    expect: ["R07", "R09"],
  },
  {
    id: "penzd",
    title: "Northing and easting swapped",
    filename: "job-2041_NAD83_UTM19N_v2.csv",
    text: penzd,
    expect: ["R02", "R07", "R09"],
  },
  {
    id: "positive-west",
    title: "Longitudes missing the minus sign",
    filename: "gnss-points.csv",
    text: "Point,Lat,Long,Elev,Code\n" + BASE.map((p) => [p.id, f8(p.lat), f8(-p.lon), f3(p.h), p.code].join(",")).join("\n"),
    expect: ["R03", "R06", "R09"],
  },
  {
    id: "latlon-swapped",
    title: "Latitude and longitude columns swapped",
    filename: "gnss-points-2.csv",
    text: "Point,Lat,Lon,Ell Ht\n" + BASE.map((p) => [p.id, f8(p.lon), f8(p.lat), f3(p.h - 21.2)].join(",")).join("\n"),
    expect: ["R02", "R06"],
  },
  {
    id: "complete",
    title: "Fully labelled file",
    filename: "job-2041-final.csv",
    text:
      "# NAD83(CSRS) v8, epoch 2010.0, UTM zone 19N, CGVD2013 heights, units: m\n# Synthetic sample data\n" +
      "Point,Northing,Easting,Orth Ht,Code\n" + pnezd,
    expect: [],
  },
  {
    id: "ns-mtm",
    title: "Nova Scotia MTM, space separated",
    filename: "halifax-lot12_NAD83(CSRS)_MTM5.txt",
    text: nezd("mtm5", near(-63.5752, 44.6488), " ").join("\n"),
    expect: ["R06", "R08", "R09"],
  },
  {
    id: "ab-10tm",
    title: "Alberta 10-TM with a header",
    filename: "edmonton-wellsite.csv",
    text: "# NAD83(CSRS) v7 epoch 2002.0, 10TM Resource, CGVD2013\nPoint,Northing,Easting,Elevation,Desc\n" +
      nezd("ab-10tm-resource", near(-113.4909, 53.5461).map((p) => ({ ...p, h: p.h + 640 }))).join("\n"),
    expect: [],
  },
  {
    id: "qc-dms",
    title: "French headers, degrees-minutes-seconds",
    filename: "releve-quebec.csv",
    text: "# NAD83(SCRS) époque 2010.0\nPoint;Latitude;Longitude;Élévation;Description\n" +
      near(-71.2080, 46.8139).map((p) => [p.id, dms(p.lat, "N", "S"), dms(p.lon, "E", "W"), (p.h + 60).toFixed(3).replace(".", ","), p.code].join(";")).join("\n"),
    expect: ["R06", "R09"],
  },
  {
    id: "nb-epsg",
    title: "New Brunswick Stereographic by EPSG code",
    filename: "moncton-site.csv",
    text: "# EPSG:2953 NAD83(CSRS) v6, epoch 1997.0, CGVD28 heights\nPoint,Northing,Easting,Orth Ht,Code\n" +
      nezd("nb-stereo", near(-64.7782, 46.0878)).join("\n"),
    expect: [],
  },
  {
    id: "wrong-projection",
    title: "Label says MTM, values are UTM",
    filename: "job-2041-mtm.csv",
    text: "# NAD83(CSRS) v6, epoch 1997.0, MTM zone 7, CGVD2013 heights\nPoint,Northing,Easting,Orth Ht,Code\n" + pnezd,
    expect: ["R05"],
  },
  {
    id: "feet",
    title: "Coordinates in feet",
    filename: "job-2041-ft.csv",
    text: "# NAD83(CSRS) v6, epoch 1997.0, UTM zone 19N, CGVD2013 heights\nPoint,Northing,Easting,Orth Ht,Code\n" +
      BASE.map((p, i) => [p.id, (en[i][1] / 0.3048).toFixed(2), (en[i][0] / 0.3048).toFixed(2), (p.h / 0.3048).toFixed(2), p.code].join(",")).join("\n"),
    expect: ["R11"],
  },
  {
    id: "local-grid",
    title: "Assumed local grid",
    filename: "site-plan-traverse.csv",
    text: "Stn,N,E,Desc\n" +
      BASE.map((p, i) => [p.id, f3(5000 + en[i][1] - en[0][1]), f3(1000 + en[i][0] - en[0][0]), p.code].join(",")).join("\n"),
    expect: ["R06", "R12"],
  },
  {
    id: "mixed-precision",
    title: "Some points rounded",
    filename: "job-2041-merged.csv",
    text: "# NAD83(CSRS) v6, epoch 1997.0, UTM zone 19N, CGVD2013 heights\nPoint,Northing,Easting,Orth Ht,Code\n" +
      BASE.map((p, i) => {
        const dp = i === 4 || i === 9 ? 1 : 3;
        return [p.id, en[i][1].toFixed(dp), en[i][0].toFixed(dp), f3(p.h), p.code].join(",");
      }).join("\n"),
    expect: ["R14"],
  },
  {
    id: "gnss-heights",
    title: "Ellipsoidal and orthometric heights that disagree",
    filename: "gnss-heights.csv",
    // H = h - N with N about -21.93 m here (CGG2013a); lines 5 and 10 carry heights 0.45 m off, as if from CGVD28.
    text: "# NAD83(CSRS) v8, epoch 2010.0, CGVD2013\nPoint,Latitude,Longitude,Ell Ht,Orth Ht,Code\n" +
      BASE.map((p, i) => [p.id, f8(p.lat), f8(p.lon), f3(p.h - 21.93), f3(p.h + (i === 2 || i === 7 ? 0.45 : 0)), p.code].join(",")).join("\n"),
    expect: ["R13"],
  },
];
