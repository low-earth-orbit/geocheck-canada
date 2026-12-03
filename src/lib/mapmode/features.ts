// Pins, lines and shapes drawn on the map, and the ways they leave the page: a link, local
// storage, and CSV (the checker's format), GeoJSON and KML files.
import { analyze, check } from "@/lib/checker/check";
import { csvCell, toCsv } from "@/lib/checker/export";
import { setField } from "@/lib/checker/label";
import { forward, type Crs } from "@/lib/geo/crs";
import type { DemKind } from "@/lib/geo/dem";
import { ellipsoidalArea, gridArea, segments } from "@/lib/geo/measure";

export const MAX_HEIGHT_VERTICES = 200;

export type Kind = "pin" | "line" | "shape";
export type LonLat = [number, number];

export type MapFeature = {
  id: string;
  kind: Kind;
  name: string;
  code: string;
  /** Pin: one position. Line: its vertices. Shape: its ring, without the closing point. */
  coords: LonLat[];
  /** A height the user typed for a pin, which replaces the terrain model. */
  typed?: { H?: number; h?: number };
  /** For a pin placed at the device's position: the horizontal accuracy it reported, in metres. */
  accuracy?: number;
};

const PREFIX: Record<Kind, string> = { pin: "P", line: "L", shape: "A" };

/** Next free name for a kind: P1, P2… for pins, L1… for lines, A1… for shapes. */
export function nextName(features: MapFeature[], kind: Kind): string {
  const used = new Set(features.filter((f) => f.kind === kind).map((f) => f.name));
  for (let i = 1; ; i++) if (!used.has(`${PREFIX[kind]}${i}`)) return `${PREFIX[kind]}${i}`;
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

// ---- Link (URL hash) ------------------------------------------------------------------------

export type View = { lon: number; lat: number; zoom: number };
export type HashState = { view?: View; projection?: string; pins: MapFeature[] };
export const MAX_LINK_PINS = 50;

/** `#v=lon,lat,zoom&p=utm19n&pins=lon,lat,name,code;…` — names and codes URL-encoded. */
export function encodeHash(s: HashState): string {
  const parts: string[] = [];
  if (s.view) parts.push(`v=${round6(s.view.lon)},${round6(s.view.lat)},${Math.round(s.view.zoom * 100) / 100}`);
  if (s.projection) parts.push(`p=${encodeURIComponent(s.projection)}`);
  const pins = s.pins.filter((f) => f.kind === "pin").slice(0, MAX_LINK_PINS);
  if (pins.length) {
    parts.push("pins=" + pins.map((f) => [round6(f.coords[0][0]), round6(f.coords[0][1]), encodeURIComponent(f.name), encodeURIComponent(f.code)].join(",")).join(";"));
  }
  return parts.length ? `#${parts.join("&")}` : "";
}

export function decodeHash(hash: string): HashState {
  const out: HashState = { pins: [] };
  for (const kv of hash.replace(/^#/, "").split("&")) {
    const [k, v = ""] = kv.split("=");
    if (k === "v") {
      const [lon, lat, zoom] = v.split(",").map((part) => part.trim() ? Number(part) : NaN);
      if ([lon, lat, zoom].every(Number.isFinite) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) out.view = { lon, lat, zoom };
    } else if (k === "p" && v) out.projection = safeDecode(v);
    else if (k === "pins") {
      v.split(";").slice(0, MAX_LINK_PINS).forEach((p, i) => {
        const [lon, lat, name = "", code = ""] = p.split(",");
        if (!lon?.trim() || !lat?.trim()) return;
        const c: LonLat = [Number(lon), Number(lat)];
        if (!c.every(Number.isFinite) || Math.abs(c[1]) > 90 || Math.abs(c[0]) > 180) return;
        out.pins.push({ id: `link-${i}`, kind: "pin", name: safeDecode(name) || `P${i + 1}`, code: safeDecode(code), coords: [c] });
      });
    }
  }
  return out;
}

const safeDecode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

// ---- Local storage --------------------------------------------------------------------------

/** Points sent over from the checker ("Open on the map"), read once by map mode. */
export const IMPORT_KEY = "geo.map.import";
export const MAX_IMPORT = 1000;
export type ImportedPoints = { name: string; points: { id: string; code?: string; lonLat: LonLat }[] };

export const STORAGE_KEY = "geo.map.features.v1";

/** Parse stored features, dropping anything malformed. */
export function parseStored(text: string | null): MapFeature[] {
  if (!text) return [];
  try {
    const raw = JSON.parse(text);
    if (!Array.isArray(raw)) return [];
    return raw.filter((f): f is MapFeature =>
      f && typeof f.id === "string" && ["pin", "line", "shape"].includes(f.kind) && typeof f.name === "string" &&
      Array.isArray(f.coords) && f.coords.length > 0 &&
      f.coords.every((c: unknown) => Array.isArray(c) && c.length === 2 && c.every((v) => typeof v === "number" && Number.isFinite(v))),
    ).map((f) => {
      const out: MapFeature = { ...f, code: typeof f.code === "string" ? f.code : "" };
      if (f.kind === "pin" && Number.isFinite(f.typed?.H)) out.typed = { H: f.typed!.H };
      else if (f.kind === "pin" && Number.isFinite(f.typed?.h)) out.typed = { h: f.typed!.h };
      else delete out.typed;
      if (!(typeof f.accuracy === "number" && Number.isFinite(f.accuracy) && f.accuracy >= 0)) delete out.accuracy;
      return out;
    });
  } catch {
    return [];
  }
}

// ---- Export ---------------------------------------------------------------------------------

/** One exported point: a pin, or a vertex of a line or shape. */
export type ExportPoint = { name: string; code: string; lonLat: LonLat; H?: number; h?: number };

/** Pins and vertices as points, named P1, L1.1, L1.2, A1.1… */
export function exportPoints(features: MapFeature[], heightOf: (f: MapFeature, i: number) => { H?: number; h?: number }): ExportPoint[] {
  return features.flatMap((f) =>
    f.coords.map((c, i) => ({
      name: f.kind === "pin" ? f.name : `${f.name}.${i + 1}`,
      code: f.code || (f.kind === "pin" ? "" : `${f.kind} ${f.name}`),
      lonLat: c,
      ...heightOf(f, i),
    })),
  );
}

/**
 * CSV in the checker's format: written through the checker's own exporter, so the label lines
 * are the same and the file loads straight back into the checker.
 */
export function pointsToCsv(points: ExportPoint[], crs: Crs, date?: string, model: DemKind = "dtm"): string {
  const geo = crs.kind === "geographic";
  const hasH = points.some((p) => p.H !== undefined), hasE = points.some((p) => p.h !== undefined);
  const head = ["Point", ...(geo ? ["Latitude", "Longitude"] : ["Northing", "Easting"]), ...(hasH ? ["Orthometric height"] : []), ...(hasE ? ["Ellipsoidal height"] : []), "Code"];
  const f1 = (v: number | undefined) => (v === undefined ? "" : v.toFixed(1));
  const rows = points.map((p) => {
    const xy = geo ? [p.lonLat[1].toFixed(6), p.lonLat[0].toFixed(6)] : (([e, n]) => [n.toFixed(1), e.toFixed(1)])(forward(crs, ...p.lonLat));
    return [p.name, ...xy, ...(hasH ? [f1(p.H)] : []), ...(hasE ? [f1(p.h)] : []), p.code].map(csvCell).join(",");
  });
  const body = [head.join(","), ...rows].join("\n");
  let a = analyze(body);
  for (const [k, v] of [["frame", "NAD83(CSRS)"], ["projection", crs.id], ["units", geo && !hasH && !hasE ? "degrees" : "m"], ["heightRef", hasH ? "CGVD2013" : hasE ? "ellipsoidal" : ""]] as const) {
    a = { ...a, label: setField(a.label, k, v) };
  }
  const notes = ["Note: points picked on a web map; positions are good to about 5 to 10 m, not survey accuracy."];
  if (hasH || hasE) {
    const source = model === "dsm" ? "surface model (trees and buildings included)" : "bare-earth terrain model";
    notes.push(`Note: heights from the NRCan MRDEM 30 m ${source} unless typed. Model heights are good to a few metres. h = H + N with the CGG2013a geoid.`);
  }
  const withHeight = points.filter((p) => p.H !== undefined || p.h !== undefined).length;
  if (withHeight < points.length) notes.push(`Note: heights available for ${withHeight} of ${points.length} points at export.`);
  return toCsv({ ...a, result: check(a) }, { date, notes });
}

/** GeoJSON (RFC 7946: longitude, latitude) with projected values and measurements in properties. */
export function toGeoJson(features: MapFeature[], crs: Crs, heightOf: (f: MapFeature, i: number) => { H?: number; h?: number }) {
  const r = (v: number | undefined, dp: number) => (v === undefined ? undefined : Math.round(v * 10 ** dp) / 10 ** dp);
  return {
    type: "FeatureCollection" as const,
    features: features.map((f) => {
      const base = { name: f.name, code: f.code || undefined, frame: "NAD83(CSRS)", projection: crs.name };
      if (f.kind === "pin") {
        const [e, n] = crs.kind === "projected" ? forward(crs, ...f.coords[0]) : [undefined, undefined];
        const { H, h } = heightOf(f, 0);
        return {
          type: "Feature" as const,
          geometry: { type: "Point" as const, coordinates: f.coords[0].map((v) => round6(v)) },
          properties: { ...base, easting: r(e, 1), northing: r(n, 1), H_cgvd2013: r(H, 1), h_ellipsoidal: r(h, 1), device_accuracy_m: r(f.accuracy, 1) },
        };
      }
      const seg = segments(f.kind === "shape" ? [...f.coords, f.coords[0]] : f.coords, crs);
      const length = { length_ellipsoidal_m: r(seg.reduce((s, x) => s + x.ellipsoidal, 0), 3), length_grid_m: crs.kind === "projected" ? r(seg.reduce((s, x) => s + (x.grid ?? 0), 0), 3) : undefined };
      if (f.kind === "line")
        return { type: "Feature" as const, geometry: { type: "LineString" as const, coordinates: f.coords.map((c) => c.map(round6)) }, properties: { ...base, ...length } };
      const ring = [...f.coords, f.coords[0]].map((c) => c.map(round6));
      return {
        type: "Feature" as const,
        geometry: { type: "Polygon" as const, coordinates: [ccw(ring)] },
        properties: { ...base, perimeter_ellipsoidal_m: length.length_ellipsoidal_m, area_ellipsoidal_m2: r(ellipsoidalArea(f.coords).area, 1), area_grid_m2: crs.kind === "projected" ? r(gridArea(crs, f.coords), 1) : undefined },
      };
    }),
  };
}

/** RFC 7946 wants exterior rings counter-clockwise. */
function ccw(ring: number[][]): number[][] {
  let s = 0;
  for (let i = 0; i + 1 < ring.length; i++) s += (ring[i + 1][0] - ring[i][0]) * (ring[i + 1][1] + ring[i][1]);
  return s > 0 ? [...ring].reverse() : ring;
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** KML for Google Earth: names, codes and positions (heights are left to Google Earth's terrain). */
export function toKml(features: MapFeature[], title = "geo.leohong.dev map"): string {
  const coords = (cs: LonLat[]) => cs.map(([lon, lat]) => `${round6(lon)},${round6(lat)}`).join(" ");
  const marks = features.map((f) => {
    const geom =
      f.kind === "pin" ? `<Point><coordinates>${coords(f.coords)}</coordinates></Point>`
      : f.kind === "line" ? `<LineString><tessellate>1</tessellate><coordinates>${coords(f.coords)}</coordinates></LineString>`
      : `<Polygon><outerBoundaryIs><LinearRing><tessellate>1</tessellate><coordinates>${coords([...f.coords, f.coords[0]])}</coordinates></LinearRing></outerBoundaryIs></Polygon>`;
    return `  <Placemark><name>${xml(f.name)}</name>${f.code ? `<description>${xml(f.code)}</description>` : ""}${geom}</Placemark>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(title)}</name>\n${marks.join("\n")}\n</Document></kml>\n`;
}
