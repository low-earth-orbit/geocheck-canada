"use client";

// The map in map mode: MapLibre for the base map, terra-draw for pins, lines and shapes.
// It owns nothing: features live in MapMode's state, and this component keeps terra-draw's
// store in step with them and reports clicks, new features and edits back.
import "maplibre-gl/dist/maplibre-gl.css";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MLMap } from "maplibre-gl";
import { useEffect, useRef } from "react";
import { feature, mesh } from "topojson-client";
import type { Topology } from "topojson-specification";
import {
  TerraDraw, TerraDrawLineStringMode, TerraDrawPointMode, TerraDrawPolygonMode, TerraDrawSelectMode,
  type GeoJSONStoreFeatures,
} from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import type { Kind, LonLat, MapFeature, View } from "@/lib/mapmode/features";
import { flatOutlines } from "@/lib/mapdata/outlines";

maplibregl.setWorkerUrl(`/vendor/maplibre-gl-worker.js?v=${maplibregl.getVersion()}`);

export type Basemap = "cbmt" | "osm" | "outline";
export type Tool = "pick" | "pin" | "line" | "shape" | "edit";

export type MapCanvasProps = {
  basemap: Basemap;
  tool: Tool;
  features: MapFeature[];
  selectedId: string | null;
  picked: LonLat | null;
  myLocation: { lonLat: LonLat; accuracy: number } | null;
  /** Change `key` to move the map. */
  flyTo: { key: number; center?: LonLat; zoom?: number; bounds?: [LonLat, LonLat] } | null;
  initialView?: View;
  /** Space covered by floating panels, in px, so fitted bounds stay clear of them. */
  inset?: { left?: number; bottom?: number };
  onPick: (lonLat: LonLat) => void;
  onCreate: (id: string, kind: Kind, coords: LonLat[]) => void;
  onEdit: (id: string, coords: LonLat[]) => void;
  onSelect: (id: string | null) => void;
  /** A feature removed on the map (Delete key in Edit). */
  onRemove: (id: string) => void;
  /** Press and hold (touch) or right-click (mouse) with the Pick tool. */
  onLongPress: (lonLat: LonLat) => void;
  /** The user started moving the map by hand (ends "follow my location"). */
  onUserMove: () => void;
  onView: (v: View) => void;
};

const NRCAN = "https://maps-cartes.services.geo.ca/server2_serveur2/rest/services/BaseMaps";
const NRCAN_ATTR = '© Natural Resources Canada, <a href="https://open.canada.ca/en/open-government-licence-canada">OGL-Canada</a>';
const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const CANADA: [LonLat, LonLat] = [[-141, 41.6], [-52.5, 83.2]];
const EMPTY = { type: "FeatureCollection" as const, features: [] };
const RED = "#c1121f", BLUE = "#0b4f8a", WHITE = "#ffffff", AMBER = "#9a5b00";

const MODE: Record<Kind, string> = { pin: "point", line: "linestring", shape: "polygon" };
const KIND: Record<string, Kind> = { point: "pin", linestring: "line", polygon: "shape" };

/** terra-draw geometry for a feature: shapes close their ring. */
// terra-draw refuses coordinates finer than 9 decimals (0.1 mm); converted and imported points often are.
const r9 = ([lon, lat]: LonLat): LonLat => [Math.round(lon * 1e9) / 1e9, Math.round(lat * 1e9) / 1e9];

function toStore(f: MapFeature): GeoJSONStoreFeatures {
  const cs = f.coords.map(r9);
  const geometry =
    f.kind === "pin" ? { type: "Point" as const, coordinates: cs[0] }
    : f.kind === "line" ? { type: "LineString" as const, coordinates: cs }
    : { type: "Polygon" as const, coordinates: [[...cs, cs[0]]] };
  return { id: f.id, type: "Feature", geometry, properties: { mode: MODE[f.kind] } } as GeoJSONStoreFeatures;
}

/** Our coordinates from terra-draw's geometry. */
function fromStore(g: GeoJSONStoreFeatures["geometry"]): LonLat[] {
  if (g.type === "Point") return [g.coordinates as LonLat];
  if (g.type === "LineString") return g.coordinates as LonLat[];
  const ring = (g.coordinates as LonLat[][])[0];
  return ring.slice(0, -1);
}

const MAX_LABELS = 300;
const centre = (cs: LonLat[]): LonLat => [cs.reduce((s, c) => s + c[0], 0) / cs.length, cs.reduce((s, c) => s + c[1], 0) / cs.length];

let idCounter = 0;
const newId = () => `f${Date.now().toString(36)}${(idCounter++).toString(36)}`;

export default function MapCanvas(props: MapCanvasProps) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const drawRef = useRef<TerraDraw | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const ready = useRef(false);
  const labels = useRef(new Map<string, maplibregl.Marker>());
  const cb = useRef(props);
  cb.current = props;

  // Create the map and the drawing layer once.
  useEffect(() => {
    if (!box.current) return;
    const v = cb.current.initialView;
    const map = new maplibregl.Map({
      container: box.current,
      style: { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#eef0f3" } }] },
      ...(v ? { center: [v.lon, v.lat] as LonLat, zoom: v.zoom } : { bounds: CANADA, fitBoundsOptions: { padding: 20 } }),
      attributionControl: false,
      renderWorldCopies: false,
      doubleClickZoom: false,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");
    map.addControl(new maplibregl.AttributionControl({ compact: true }));

    map.on("load", async () => {
      map.addSource("cbmt", { type: "raster", tiles: [`${NRCAN}/CBMT_CBCT_GEOM_3857/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 15, attribution: NRCAN_ATTR });
      map.addSource("cbmt-txt", { type: "raster", tiles: [`${NRCAN}/CBMT_TXT_3857/MapServer/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 15 });
      map.addSource("osm", { type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 19, attribution: OSM_ATTR });
      map.addSource("countries", { type: "geojson", data: EMPTY, attribution: "Outlines: Natural Earth" });
      map.addSource("borders", { type: "geojson", data: EMPTY });
      map.addSource("me", { type: "geojson", data: EMPTY });
      map.addLayer({ id: "land", type: "fill", source: "countries", paint: { "fill-color": "#dcd6c8" } });
      map.addLayer({ id: "borders", type: "line", source: "borders", paint: { "line-color": "#a7a294", "line-width": 0.6 } });
      map.addLayer({ id: "cbmt", type: "raster", source: "cbmt", layout: { visibility: "none" } });
      map.addLayer({ id: "cbmt-txt", type: "raster", source: "cbmt-txt", layout: { visibility: "none" } });
      map.addLayer({ id: "osm", type: "raster", source: "osm", layout: { visibility: "none" } });
      map.addLayer({ id: "me-ring", type: "fill", source: "me", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": BLUE, "fill-opacity": 0.12 } });
      map.addLayer({ id: "me-dot", type: "circle", source: "me", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-radius": 6, "circle-color": BLUE, "circle-stroke-color": WHITE, "circle-stroke-width": 2 } });

      const pointStyle = { pointColor: RED as `#${string}`, pointWidth: 6, pointOutlineColor: WHITE as `#${string}`, pointOutlineWidth: 2 };
      const draw = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({ map }),
        idStrategy: { isValidId: (id) => typeof id === "string" && id.length > 0, getId: newId },
        modes: [
          new TerraDrawPointMode({ styles: pointStyle }),
          new TerraDrawLineStringMode({ styles: { lineStringColor: BLUE, lineStringWidth: 3, closingPointColor: BLUE, closingPointOutlineColor: WHITE, closingPointWidth: 5, closingPointOutlineWidth: 2 } }),
          new TerraDrawPolygonMode({ styles: { fillColor: AMBER, fillOpacity: 0.18, outlineColor: AMBER, outlineWidth: 2.5, closingPointColor: AMBER, closingPointOutlineColor: WHITE, closingPointWidth: 5, closingPointOutlineWidth: 2 } }),
          new TerraDrawSelectMode({
            flags: {
              point: { feature: { draggable: true } },
              linestring: { feature: { draggable: true, coordinates: { midpoints: true, draggable: true, deletable: true } } },
              polygon: { feature: { draggable: true, coordinates: { midpoints: true, draggable: true, deletable: true } } },
            },
            styles: { selectedPointColor: RED, selectedPointWidth: 8, selectedPointOutlineColor: "#000000", selectedPointOutlineWidth: 2, selectedLineStringColor: RED, selectedPolygonOutlineColor: RED, selectedPolygonColor: RED, selectionPointColor: RED, selectionPointOutlineColor: WHITE, midPointColor: WHITE, midPointOutlineColor: RED },
          }),
        ],
      });
      draw.start();
      drawRef.current = draw;
      draw.on("finish", (id) => {
        const f = draw.getSnapshotFeature(id);
        if (!f) return;
        const known = cb.current.features.some((x) => x.id === id);
        const coords = fromStore(f.geometry);
        if (known) cb.current.onEdit(String(id), coords);
        else cb.current.onCreate(String(id), KIND[String(f.properties.mode)] ?? "pin", coords);
      });
      draw.on("select", (id) => cb.current.onSelect(String(id)));
      draw.on("deselect", () => cb.current.onSelect(null));
      // Edits that don't end in "finish" (removing a vertex, the Delete key) arrive as changes.
      // Settle them after a pause so a drag doesn't update state on every mouse move.
      let settle: ReturnType<typeof setTimeout> | undefined;
      const touched = new Set<string>();
      const counts = new Map<string, number>();
      draw.on("change", (ids, type) => {
        const known = new Set(cb.current.features.map((f) => f.id));
        if (type === "delete") {
          for (const id of ids.map(String)) if (known.has(id) && !draw.hasFeature(id)) cb.current.onRemove(id);
          return;
        }
        if (type !== "update") return;
        for (const id of ids.map(String)) {
          if (!known.has(id) || !draw.hasFeature(id)) continue;
          touched.add(id);
          // terra-draw keeps stale midpoints after a vertex is removed; selecting again rebuilds them.
          const n = fromStore(draw.getSnapshotFeature(id)!.geometry).length;
          const before = counts.get(id);
          counts.set(id, n);
          if (before !== undefined && n < before && draw.getSnapshotFeature(id)?.properties.selected) {
            setTimeout(() => {
              try { draw.deselectFeature(id); draw.selectFeature(id); } catch { /* gone meanwhile */ }
            }, 0);
          }
        }
        if (!touched.size) return;
        clearTimeout(settle);
        settle = setTimeout(() => {
          for (const id of touched) {
            const f = draw.hasFeature(id) ? draw.getSnapshotFeature(id) : undefined;
            const mine = cb.current.features.find((x) => x.id === id);
            if (!f || !mine) continue;
            const coords = fromStore(f.geometry);
            if (JSON.stringify(coords) !== JSON.stringify(mine.coords)) cb.current.onEdit(id, coords);
          }
          touched.clear();
        }, 400);
      });
      ready.current = true;
      box.current?.setAttribute("data-ready", ""); // for tests: drawing works from here
      sync();
      applyBasemap();
      applyTool();
      applyMe();

      try {
        const topo = (await (await fetch("/data/countries-50m.json")).json()) as Topology;
        const obj = topo.objects.countries;
        const countries = feature(topo, obj) as GeoJSON.FeatureCollection;
        const borders: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: mesh(topo, obj as never, (a, b) => a !== b) }] };
        (map.getSource("countries") as GeoJSONSource).setData(flatOutlines(countries));
        (map.getSource("borders") as GeoJSONSource).setData(flatOutlines(borders));
      } catch {
        // Outlines are context only.
      }
    });

    // Press and hold on a touch screen drops a pin; right-click does the same with a mouse.
    // Android also sends contextmenu for a long press, so the two are de-duplicated, and the
    // click the browser sends when the finger lifts is ignored.
    let held = 0;
    map.on("click", (e) => {
      if (cb.current.tool === "pick" && Date.now() - held > 1000) cb.current.onPick([e.lngLat.lng, e.lngLat.lat]);
    });
    // Keyboard: the arrow keys pan (MapLibre), and Enter reads the point under the centre cross.
    map.getCanvas().addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || cb.current.tool !== "pick") return;
      const c = map.getCenter();
      cb.current.onPick([c.lng, c.lat]);
    });
    map.on("dragstart", (e) => { if ((e as { originalEvent?: Event }).originalEvent) cb.current.onUserMove(); });

    let hold: ReturnType<typeof setTimeout> | undefined;
    let start: { x: number; y: number } | null = null;
    const longPress = (ll: maplibregl.LngLat) => {
      if (cb.current.tool !== "pick" || Date.now() - held < 800) return;
      held = Date.now();
      cb.current.onLongPress([ll.lng, ll.lat]);
    };
    map.on("touchstart", (e) => {
      clearTimeout(hold);
      if (e.points.length !== 1) return;
      start = { x: e.point.x, y: e.point.y };
      const ll = e.lngLat;
      hold = setTimeout(() => longPress(ll), 550);
    });
    map.on("touchmove", (e) => {
      if (start && Math.hypot(e.point.x - start.x, e.point.y - start.y) > 10) clearTimeout(hold);
    });
    map.on("touchend", () => clearTimeout(hold));
    map.on("touchcancel", () => clearTimeout(hold));
    map.on("contextmenu", (e) => {
      if (cb.current.tool !== "pick") return;
      e.preventDefault();
      longPress(e.lngLat);
    });
    const report = () => {
      const c = map.getCenter();
      cb.current.onView({ lon: c.lng, lat: c.lat, zoom: map.getZoom() });
    };
    map.on("moveend", report);
    map.once("load", report);
    return () => {
      ready.current = false;
      try { drawRef.current?.stop(); } catch { /* map already gone */ }
      drawRef.current = null;
      map.remove();
      mapRef.current = null;
      labels.current.clear(); // their map is gone; a new map makes new ones

    };
  }, []);

  /** Make terra-draw's store match the features prop: add new ones, drop removed ones. */
  function sync() {
    const draw = drawRef.current;
    if (!draw || !ready.current) return;
    const want = new Map(cb.current.features.map((f) => [f.id, f]));
    const have = new Set(draw.getSnapshot().map((f) => String(f.id)));
    const gone = [...have].filter((id) => !want.has(id));
    if (gone.length) draw.removeFeatures(gone);
    const add = [...want.values()].filter((f) => !have.has(f.id)).map(toStore);
    if (add.length) {
      const bad = draw.addFeatures(add).filter((r) => !r.valid);
      if (bad.length) console.warn("Map: features not drawn", JSON.stringify(bad));
    }
  }

  function applyBasemap() {
    const map = mapRef.current;
    if (!map || !ready.current) return;
    const b = cb.current.basemap;
    const vis = (id: string, on: boolean) => map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
    vis("cbmt", b === "cbmt");
    vis("cbmt-txt", b === "cbmt");
    vis("osm", b === "osm");
    vis("land", b === "outline");
    vis("borders", b === "outline");
  }

  function applyTool() {
    const draw = drawRef.current;
    if (!draw || !ready.current) return;
    const mode = { pick: "static", pin: "point", line: "linestring", shape: "polygon", edit: "select" }[cb.current.tool];
    // "static" isn't registered by default in every version; fall back to select with nothing selected.
    try { draw.setMode(mode); } catch { draw.setMode("select"); }
  }

  useEffect(sync, [props.features]);

  // Names next to pins, lines and shapes, as plain HTML: map text would need a font server.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const want = props.features.slice(0, MAX_LABELS);
    const keep = new Set(want.map((f) => f.id));
    for (const [id, m] of labels.current) if (!keep.has(id)) { m.remove(); labels.current.delete(id); }
    for (const f of want) {
      const at = f.kind === "shape" ? centre(f.coords) : f.coords[0];
      const text = f.code ? `${f.name} ${f.code}` : f.name;
      let m = labels.current.get(f.id);
      if (!m) {
        const el = document.createElement("div");
        el.className = `map-label map-label-${f.kind}`;
        m = new maplibregl.Marker({ element: el, anchor: f.kind === "shape" ? "center" : "left", offset: f.kind === "shape" ? [0, 0] : [8, 0] }).setLngLat(at).addTo(map);
        labels.current.set(f.id, m);
      } else m.setLngLat(at);
      if (m.getElement().textContent !== text) m.getElement().textContent = text;
    }
  }, [props.features]);
  useEffect(applyBasemap, [props.basemap]);
  useEffect(applyTool, [props.tool]);

  // Selection from the list.
  useEffect(() => {
    const draw = drawRef.current;
    if (!draw || !ready.current) return;
    if (props.selectedId && cb.current.tool === "edit" && draw.hasFeature(props.selectedId)) {
      try { draw.selectFeature(props.selectedId); } catch { /* not selectable in this mode */ }
    }
  }, [props.selectedId]);

  // The picked point.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markerRef.current?.remove();
    markerRef.current = null;
    if (props.picked) {
      const el = document.createElement("div");
      el.className = "pick-marker";
      el.setAttribute("aria-label", "Picked point");
      markerRef.current = new maplibregl.Marker({ element: el }).setLngLat(props.picked).addTo(map);
    }
  }, [props.picked]);

  // Where the browser says the user is, with its accuracy circle.
  function applyMe() {
    const map = mapRef.current;
    const src = map?.getSource("me") as GeoJSONSource | undefined;
    if (!map || !src) return;
    const m = cb.current.myLocation;
    if (!m) { src.setData(EMPTY); return; }
    const [lon, lat] = m.lonLat;
    const ring: LonLat[] = Array.from({ length: 65 }, (_, i) => {
      const a = (i / 64) * 2 * Math.PI;
      return [lon + (m.accuracy * Math.sin(a)) / (111320 * Math.cos((lat * Math.PI) / 180)), lat + (m.accuracy * Math.cos(a)) / 110540];
    });
    src.setData({ type: "FeatureCollection", features: [
      { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } },
      { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [lon, lat] } },
    ] });
  }
  useEffect(applyMe, [props.myLocation]);

  useEffect(() => {
    const map = mapRef.current;
    const f = props.flyTo;
    if (!map || !f) return;
    if (f.bounds) {
      // Never ask for more padding than the canvas can give, or MapLibre refuses to fit.
      const { clientWidth: w, clientHeight: h } = map.getCanvas();
      const left = Math.min(props.inset?.left ?? 0, w * 0.4), bottom = Math.min(props.inset?.bottom ?? 0, h * 0.4);
      map.fitBounds(f.bounds, { padding: { top: 60, right: 60, bottom: 60 + bottom, left: 60 + left }, maxZoom: 16, duration: 600 });
    }
    else if (f.center) map.flyTo({ center: f.center, zoom: f.zoom ?? Math.max(map.getZoom(), 15), duration: 600 });
  }, [props.flyTo?.key]);

  return <div ref={box} className="map mm-map" />;
}
