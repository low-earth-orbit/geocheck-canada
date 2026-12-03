"use client";

// The map in map mode: MapLibre for the base map, terra-draw for pins, lines and shapes.
// It owns nothing: features live in MapMode's state, and this component keeps terra-draw's
// store in step with them and reports clicks, new features and edits back.
import "maplibre-gl/dist/maplibre-gl.css";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MLMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { feature, mesh } from "topojson-client";
import type { Topology } from "topojson-specification";
import {
  TerraDraw, TerraDrawLineStringMode, TerraDrawModeUndoRedo, TerraDrawPointMode, TerraDrawPolygonMode,
  type GeoJSONStoreFeatures,
} from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import type { Kind, LonLat, MapFeature, View } from "@/lib/mapmode/features";
import { flatOutlines } from "@/lib/mapdata/outlines";
import { revealWhenDrawn } from "@/lib/mapdata/reveal";
import { foldCreditWhenNarrow } from "@/lib/mapdata/credit";
import { CANADA_VIEW } from "@/lib/mapdata/canada";
import { useShortcuts } from "@/components/Shortcuts";

maplibregl.setWorkerUrl(`/vendor/maplibre-gl-worker.js?v=${maplibregl.getVersion()}`);

export type Basemap = "cbmt" | "osm" | "outline";
export type Tool = "select" | "pin" | "line" | "shape";

/** What the owner can ask the map to do. */
export type MapCommands = {
  /** While a line or area is being drawn: take back its last corner. False when there was nothing to take back. */
  undoCorner: () => boolean;
};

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
  /** Space covered by floating panels (the phone's top card and sheet), in px, so fitted bounds stay clear of them. */
  inset?: { left?: number; bottom?: number; top?: number };
  onPick: (lonLat: LonLat) => void;
  onCreate: (id: string, kind: Kind, coords: LonLat[]) => void;
  onEdit: (id: string, coords: LonLat[]) => void;
  onSelect: (id: string | null) => void;
  /** Press and hold on a touch screen with the Select tool: drop a pin there. */
  onLongPress: (lonLat: LonLat) => void;
  /**
   * Right-click with the Select tool: where on screen, where on the map, and what is under the pointer if anything.
   * `corner` is the index of the line's or area's corner there; `edge` the index of the corner an added one would follow.
   */
  onMenu?: (at: { x: number; y: number; lonLat: LonLat; featureId?: string; corner?: number; edge?: number }) => void;
  /** The user started moving the map by hand (ends "follow my location"). */
  onUserMove: () => void;
  onView: (v: View) => void;
  /** Filled in by the map with the things it can be asked to do. */
  commands?: { current: MapCommands | null };
};

const NRCAN = "https://maps-cartes.services.geo.ca/server2_serveur2/rest/services/BaseMaps";
const NRCAN_ATTR = '© Natural Resources Canada, <a href="https://open.canada.ca/en/open-government-licence-canada">OGL-Canada</a>';
const OSM_ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const EMPTY = { type: "FeatureCollection" as const, features: [] };
const RED = "#c1121f", BLUE = "#0b4f8a", WHITE = "#ffffff", AMBER = "#9a5b00";

/** How close (px) the pointer must be to a pin or corner to grab it, and to a line or outline to count as on it. */
const REACH = 12, EDGE_REACH = 8;
/** With Shift held, how close (px) another pin or corner must be for a dragged or drawn point to land exactly on it. */
const SNAP_REACH = 18;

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
  /** The corner of the selected line or area last clicked or dragged: the one the arrow keys nudge. */
  const [corner, setCornerState] = useState<{ id: string; index: number; of: number } | null>(null);
  const cornerRef = useRef(corner);
  const setCorner = (c: { id: string; index: number } | null) => {
    const next = c && { ...c, of: cb.current.features.find((f) => f.id === c.id)?.coords.length ?? 0 };
    cornerRef.current = next;
    setCornerState(next);
  };
  /** A pin or corner being dragged: which one, where the press began, and where it is now. */
  const dragRef = useRef<{ id: string; index: number; from: { x: number; y: number }; at: { x: number; y: number }; free: LonLat; lonLat: LonLat; moved: boolean; snapped: boolean } | null>(null);

  // Create the map and the drawing layer once.
  useEffect(() => {
    if (!box.current) return;
    const v = cb.current.initialView;
    // With no stored view the map opens on Canada, centred in the part the floating panels leave free.
    const { clientWidth: w0, clientHeight: h0 } = box.current;
    const freeLeft = Math.min(cb.current.inset?.left ?? 0, w0 * 0.4), freeBottom = Math.min(cb.current.inset?.bottom ?? 0, h0 * 0.4);
    const freeTop = Math.min(cb.current.inset?.top ?? 0, h0 * 0.2);
    const map = new maplibregl.Map({
      container: box.current,
      style: { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": "#eef0f3" } }] },
      ...(v ? { center: [v.lon, v.lat] as LonLat, zoom: v.zoom } : { bounds: CANADA_VIEW, fitBoundsOptions: { padding: { top: 12 + freeTop, right: 12, bottom: 12 + freeBottom, left: 12 + freeLeft } } }),
      attributionControl: false,
      renderWorldCopies: false,
      doubleClickZoom: false,
      boxZoom: false, // Shift is for snapping here, not for drawing a zoom box
      trackResize: false, // done below, without MapLibre's 50 ms delay
    });
    // Resize and repaint in the same frame as the layout change. Left to itself MapLibre waits 50 ms, so while a
    // window is dragged wider (or a side panel opens) the map trails behind its box and flickers.
    // On a narrow map the credit line folds into its (i) button, so it does not run under the floating tools.
    const credit = foldCreditWhenNarrow(map);
    const resized = new ResizeObserver(() => { map.resize(); map.redraw(); credit.check(); });
    resized.observe(box.current);
    mapRef.current = map;
    // Snapping: with Shift held, a point being dragged or drawn lands exactly on the nearest other pin or corner.
    let shift = false;
    const onShift = (e: KeyboardEvent) => {
      if (e.key !== "Shift" || shift === (e.type === "keydown")) return;
      shift = e.type === "keydown";
      settle();
    };
    const offShift = () => { shift = false; };
    window.addEventListener("keydown", onShift);
    window.addEventListener("keyup", onShift);
    window.addEventListener("blur", offShift);
    // `moving` is the corner being dragged: it cannot land on itself or on the corner next to it (a segment of no
    // length), but it can land on its line's other corners, which is how a line is closed. `extra` adds the corners
    // of a line still being drawn.
    const snapAt = (p: { x: number; y: number }, moving?: { id: string; index: number }, extra: LonLat[] = []): LonLat | undefined => {
      let best: { c: LonLat; d: number } | undefined;
      const tryAt = (c: LonLat) => {
        const q = map.project(c), d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d <= SNAP_REACH && (!best || d < best.d)) best = { c, d };
      };
      for (const f of cb.current.features) {
        const n = f.coords.length;
        f.coords.forEach((c, i) => {
          if (moving?.id === f.id) {
            const gap = Math.abs(i - moving.index);
            if (gap <= 1 || (f.kind === "shape" && gap === n - 1)) return;
          }
          tryAt(c);
        });
      }
      extra.forEach(tryAt);
      return best?.c;
    };
    // Zoom to everything drawn (or to Canada when nothing is), stacked above the zoom buttons.
    const fitBox = document.createElement("div");
    fitBox.className = "maplibregl-ctrl maplibregl-ctrl-group";
    const fitBtn = document.createElement("button");
    fitBtn.type = "button";
    fitBtn.className = "map-fit";
    fitBtn.title = "Zoom to pins, lines and areas";
    fitBtn.setAttribute("aria-label", fitBtn.title);
    fitBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/></svg>';
    fitBtn.addEventListener("click", () => {
      const cs = cb.current.features.flatMap((f) => f.coords);
      const { clientWidth: w, clientHeight: h } = map.getCanvas();
      const left = Math.min(cb.current.inset?.left ?? 0, w * 0.4), bottom = Math.min(cb.current.inset?.bottom ?? 0, h * 0.4);
      const top = Math.min(cb.current.inset?.top ?? 0, h * 0.2);
      const pad = (edge: number) => ({ top: 12 + top + edge, right: 12 + edge, bottom: 12 + edge + bottom, left: 12 + edge + left });
      if (!cs.length) { map.fitBounds(CANADA_VIEW, { padding: pad(0), duration: 600 }); return; }
      const xs = cs.map((c) => c[0]), ys = cs.map((c) => c[1]);
      map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: pad(Math.min(48, h * 0.1)), maxZoom: 16, duration: 600 });
    });
    fitBox.appendChild(fitBtn);
    // Bottom corners stack upwards: the credit line sits on the edge, with the buttons above it.
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
    map.addControl({ onAdd: () => fitBox, onRemove: () => fitBox.remove() }, "bottom-right");
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");

    map.on("load", async () => {
      credit.check();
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

      // While drawing with Shift held, a corner lands on the nearest pin or corner already on the map.
      const snapping = {
        toCustom: (e: { containerX: number; containerY: number }, ctx: { getCurrentGeometrySnapshot: () => { type: string; coordinates: unknown } | null }) => {
          if (!shift) return undefined;
          // A line may come back to its own earlier corners (to close it). Its last two coordinates are the corner
          // just placed and the one under the pointer; an area closes on its first corner by itself.
          const g = ctx.getCurrentGeometrySnapshot();
          const own = g?.type === "LineString" ? (g.coordinates as LonLat[]).slice(0, -2) : [];
          const c = snapAt({ x: e.containerX, y: e.containerY }, undefined, own);
          return c && r9(c);
        },
      };
      const pointStyle = { pointColor: RED as `#${string}`, pointWidth: 6, pointOutlineColor: WHITE as `#${string}`, pointOutlineWidth: 2 };
      const draw = new TerraDraw({
        adapter: new TerraDrawMapLibreGLAdapter({ map }),
        idStrategy: { isValidId: (id) => typeof id === "string" && id.length > 0, getId: newId },
        modes: [
          new TerraDrawPointMode({ styles: pointStyle }),
          new TerraDrawLineStringMode({ snapping, styles: { lineStringColor: BLUE, lineStringWidth: 3, closingPointColor: BLUE, closingPointOutlineColor: WHITE, closingPointWidth: 5, closingPointOutlineWidth: 2, snappingPointColor: WHITE, snappingPointWidth: 6, snappingPointOutlineColor: BLUE, snappingPointOutlineWidth: 3 } }),
          new TerraDrawPolygonMode({ snapping, styles: { fillColor: AMBER, fillOpacity: 0.18, outlineColor: AMBER, outlineWidth: 2.5, closingPointColor: AMBER, closingPointOutlineColor: WHITE, closingPointWidth: 5, closingPointOutlineWidth: 2, snappingPointColor: WHITE, snappingPointWidth: 6, snappingPointOutlineColor: AMBER, snappingPointOutlineWidth: 3 } }),
        ],
        // Keeps each corner of a line or area in progress, so the last one can be taken back (see `commands`).
        undoRedo: { modeLevel: new TerraDrawModeUndoRedo() },
      });
      draw.start();
      drawRef.current = draw;
      // terra-draw only draws new pins, lines and areas. Moving them is done here (see "Dragging" below), which
      // keeps the Select tool to one simple rule: press a pin or a corner and drag it.
      draw.on("finish", (id) => {
        const f = draw.getSnapshotFeature(id);
        if (!f || cb.current.features.some((x) => x.id === id)) return;
        cb.current.onCreate(String(id), KIND[String(f.properties.mode)] ?? "pin", fromStore(f.geometry));
      });
      // Corner handles, the mark on whatever is selected, and the preview while dragging.
      map.addSource("edit", { type: "geojson", data: EMPTY });
      const SEL: maplibregl.ExpressionSpecification = ["==", ["get", "sel"], "y"];
      // The selected line or area: a soft band along it (and a deeper fill for an area), with its corners filled in.
      map.addLayer({ id: "edit-sel-fill", type: "fill", source: "edit", filter: ["==", ["get", "t"], "selfill"], paint: { "fill-color": ["get", "color"], "fill-opacity": 0.16 } });
      map.addLayer({ id: "edit-sel", type: "line", source: "edit", filter: ["==", ["get", "t"], "sel"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "color"], "line-width": 11, "line-opacity": 0.35 } });
      map.addLayer({ id: "edit-line", type: "line", source: "edit", filter: ["==", ["get", "t"], "line"], paint: { "line-color": RED, "line-width": 2, "line-dasharray": [2, 1.5] } });
      map.addLayer({ id: "edit-ring", type: "circle", source: "edit", filter: ["==", ["get", "t"], "ring"], paint: { "circle-radius": 11, "circle-opacity": 0, "circle-stroke-color": "#000000", "circle-stroke-width": 2 } });
      map.addLayer({ id: "edit-corner", type: "circle", source: "edit", filter: ["==", ["get", "t"], "corner"], paint: { "circle-radius": ["case", SEL, 6, 5], "circle-color": ["case", SEL, ["get", "color"], WHITE], "circle-stroke-color": ["case", SEL, WHITE, ["get", "color"]], "circle-stroke-width": 2 } });
      map.addLayer({ id: "edit-drag", type: "circle", source: "edit", filter: ["==", ["get", "t"], "drag"], paint: { "circle-radius": 7, "circle-color": RED, "circle-stroke-color": WHITE, "circle-stroke-width": 2 } });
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
    type Px = { x: number; y: number };
    const toSegment = (p: Px, a: Px, b: Px) => {
      const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
      const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
      return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    };
    /** The pin or corner under the pointer. Pins first: a pin on a line is the thing people mean. */
    const grabAt = (p: Px): { id: string; index: number; pin: boolean } | undefined => {
      let best: { id: string; index: number; pin: boolean; d: number } | undefined;
      for (const pins of [true, false]) {
        for (const f of cb.current.features) {
          if ((f.kind === "pin") !== pins) continue;
          f.coords.forEach((c, index) => {
            const q = map.project(c), d = Math.hypot(q.x - p.x, q.y - p.y);
            if (d <= REACH && (!best || d < best.d)) best = { id: f.id, index, pin: pins, d };
          });
        }
        if (best) return best;
      }
      return undefined;
    };
    /** The line or outline under the pointer, and the corner a new one there would come after. */
    const edgeAt = (p: Px): { id: string; after: number } | undefined => {
      for (const f of cb.current.features) {
        if (f.kind === "pin") continue;
        const ps = f.coords.map((c) => map.project(c));
        const path = f.kind === "shape" ? [...ps, ps[0]] : ps;
        const i = path.findIndex((b, k) => k > 0 && toSegment(p, path[k - 1], b) <= EDGE_REACH);
        if (i > 0) return { id: f.id, after: i - 1 };
      }
      return undefined;
    };

    // Dragging: press a pin or a corner and move it. The map stays still meanwhile; letting go keeps the new place.
    let suppressClick = false;
    const startDrag = (p: Px): boolean => {
      suppressClick = false;
      const g = cb.current.tool === "select" ? grabAt(p) : undefined;
      if (!g) return false;
      const c = cb.current.features.find((f) => f.id === g.id)!.coords[g.index];
      dragRef.current = { id: g.id, index: g.index, from: p, at: p, free: c, lonLat: c, moved: false, snapped: false };
      map.getCanvas().style.cursor = "grabbing";
      return true;
    };
    const moveDrag = (p: Px, ll: maplibregl.LngLat) => {
      const d = dragRef.current;
      if (!d) return;
      if (!d.moved && Math.hypot(p.x - d.from.x, p.y - d.from.y) < 4) return; // a click, not a drag
      suppressClick = true; // consume the click for this press, even if the pointer returns to its starting point
      d.moved = true;
      d.at = p;
      d.free = [ll.lng, ll.lat];
      settle();
    };
    /** Where the dragged point is now: under the pointer, or with Shift on the nearest pin or corner of something else. */
    function settle() {
      const d = dragRef.current;
      if (!d?.moved) return;
      const snap = shift ? snapAt(d.at, d) : undefined;
      d.lonLat = snap ?? d.free;
      d.snapped = !!snap;
      drawEdit();
    }
    const endDrag = () => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;
      map.getCanvas().style.cursor = "";
      if (d.moved) {
        const f = cb.current.features.find((x) => x.id === d.id);
        if (f) {
          cb.current.onEdit(d.id, f.coords.map((c, i) => (i === d.index ? d.lonLat : c)));
          // What was just moved stays in hand, so the arrow keys can finish the job.
          setCorner(f.kind === "pin" ? null : { id: d.id, index: d.index });
          cb.current.onSelect(d.id);
        }
      }
      drawEdit();
    };
    const cancelDrag = () => {
      if (!dragRef.current) return;
      dragRef.current = null;
      suppressClick = true;
      map.getCanvas().style.cursor = "";
      drawEdit();
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !dragRef.current) return;
      e.preventDefault(); // the document shortcut would also clear the selection
      cancelDrag();
    };
    window.addEventListener("keydown", onEscape, true);
    map.on("mousedown", (e) => {
      if (e.originalEvent.button === 0 && startDrag(e.point)) e.preventDefault(); // keeps the map from panning
    });
    map.on("mousemove", (e) => {
      shift = e.originalEvent.shiftKey; // the key may have gone down while another window had the keyboard
      if (dragRef.current) moveDrag(e.point, e.lngLat);
      else if (cb.current.tool === "select") map.getCanvas().style.cursor = grabAt(e.point) ? "move" : "";
    });
    // The button may be let go outside the map.
    window.addEventListener("mouseup", endDrag);
    window.addEventListener("blur", cancelDrag);

    map.on("click", (e) => {
      if (cb.current.tool !== "select" || Date.now() - held < 1000 || suppressClick) return;
      // A click on a pin, a corner, or the line or outline of a line or area selects that feature (no marker is left behind).
      // Anywhere else the click reads the point there.
      const g = grabAt(e.point);
      const hit = g ?? edgeAt(e.point);
      setCorner(g && !g.pin ? { id: g.id, index: g.index } : null);
      if (hit) cb.current.onSelect(hit.id);
      else cb.current.onPick([e.lngLat.lng, e.lngLat.lat]);
    });
    // Keyboard: the arrow keys pan (MapLibre), and Enter reads the point under the centre cross.
    map.getCanvas().addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || cb.current.tool !== "select") return;
      const c = map.getCenter();
      cb.current.onPick([c.lng, c.lat]);
    });
    map.on("dragstart", (e) => { if ((e as { originalEvent?: Event }).originalEvent) cb.current.onUserMove(); });

    // Press and hold on a touch screen drops a pin. Android also sends contextmenu for a long press, so the two
    // are de-duplicated, and the click the browser sends when the finger lifts is ignored.
    let hold: ReturnType<typeof setTimeout> | undefined;
    let start: Px | null = null;
    const longPress = (ll: maplibregl.LngLat) => {
      if (cb.current.tool !== "select" || Date.now() - held < 800) return;
      held = Date.now();
      cb.current.onLongPress([ll.lng, ll.lat]);
    };
    let touched = 0;
    map.on("touchstart", (e) => {
      touched = Date.now();
      clearTimeout(hold);
      if (e.points.length !== 1) { cancelDrag(); return; }
      if (startDrag(e.point)) { e.preventDefault(); return; } // on a pin or corner: a drag, not a long press
      start = { x: e.point.x, y: e.point.y };
      const ll = e.lngLat;
      hold = setTimeout(() => longPress(ll), 550);
    });
    map.on("touchmove", (e) => {
      if (dragRef.current) { moveDrag(e.point, e.lngLat); return; }
      if (start && Math.hypot(e.point.x - start.x, e.point.y - start.y) > 10) clearTimeout(hold);
    });
    map.on("touchend", () => { clearTimeout(hold); endDrag(); });
    map.on("touchcancel", () => { clearTimeout(hold); cancelDrag(); });
    map.on("contextmenu", (e) => {
      if (cb.current.tool !== "select") return;
      e.preventDefault();
      // A finger's long press keeps its direct meaning (drop a pin); a mouse's right-click opens the menu.
      if (Date.now() - touched < 1500 || !cb.current.onMenu) { longPress(e.lngLat); return; }
      const { clientX: x, clientY: y } = e.originalEvent;
      const g = grabAt(e.point);
      const edge = g ? undefined : edgeAt(e.point);
      cb.current.onMenu({
        x, y, lonLat: [e.lngLat.lng, e.lngLat.lat],
        featureId: g?.id ?? edge?.id, corner: g && !g.pin ? g.index : undefined, edge: edge?.after,
      });
    });
    const report = () => {
      const c = map.getCenter();
      cb.current.onView({ lon: c.lng, lat: c.lat, zoom: map.getZoom() });
    };
    map.on("moveend", report);
    map.once("load", report);
    const stopReveal = revealWhenDrawn(map, box.current);
    return () => {
      stopReveal();
      credit.stop();
      resized.disconnect();
      window.removeEventListener("mouseup", endDrag);
      window.removeEventListener("blur", cancelDrag);
      window.removeEventListener("keydown", onEscape, true);
      clearTimeout(hold);
      dragRef.current = null;
      window.removeEventListener("keydown", onShift);
      window.removeEventListener("keyup", onShift);
      window.removeEventListener("blur", offShift);
      ready.current = false;
      try { drawRef.current?.stop(); } catch { /* map already gone */ }
      drawRef.current = null;
      map.remove();
      mapRef.current = null;
      labels.current.clear(); // their map is gone; a new map makes new ones

    };
  }, []);

  /** Make terra-draw's store match the features prop: add new ones, drop removed ones, redraw moved ones. */
  function sync() {
    const draw = drawRef.current;
    if (!draw || !ready.current) return;
    const want = new Map(cb.current.features.map((f) => [f.id, f]));
    const have = new Map(draw.getSnapshot().map((f) => [String(f.id), f]));
    const moved = (f: MapFeature) => JSON.stringify(fromStore(have.get(f.id)!.geometry)) !== JSON.stringify(f.coords.map(r9));
    const gone = [...have.keys()].filter((id) => !want.has(id) || moved(want.get(id)!));
    if (gone.length) draw.removeFeatures(gone);
    const add = [...want.values()].filter((f) => !have.has(f.id) || gone.includes(f.id)).map(toStore);
    if (add.length) {
      const bad = draw.addFeatures(add).filter((r) => !r.valid);
      if (bad.length) console.warn("Map: features not drawn", JSON.stringify(bad));
    }
    drawEdit();
  }

  /** Corner handles for lines and areas, the mark on the selected pin, line or area, and the preview of a drag in progress. */
  function drawEdit() {
    const map = mapRef.current;
    const src = map?.getSource("edit") as GeoJSONSource | undefined;
    if (!map || !src) return;
    const out: GeoJSON.Feature[] = [];
    const point = (c: LonLat, properties: Record<string, string>): GeoJSON.Feature => ({ type: "Feature", properties, geometry: { type: "Point", coordinates: c } });
    const d = dragRef.current?.moved ? dragRef.current : null;
    if (cb.current.tool === "select") {
      for (const f of cb.current.features) {
        const cs = d?.id === f.id ? f.coords.map((c, i) => (i === d.index ? d.lonLat : c)) : f.coords;
        if (f.kind === "pin") {
          if (f.id === cb.current.selectedId && d?.id !== f.id) out.push(point(cs[0], { t: "ring" }));
          continue;
        }
        const color = f.kind === "shape" ? AMBER : BLUE, sel = f.id === cb.current.selectedId;
        const path = f.kind === "shape" ? [...cs, cs[0]] : cs;
        if (sel && f.kind === "shape" && cs.length > 2) out.push({ type: "Feature", properties: { t: "selfill", color }, geometry: { type: "Polygon", coordinates: [path] } });
        if (sel) out.push({ type: "Feature", properties: { t: "sel", color }, geometry: { type: "LineString", coordinates: path } });
        if (d?.id === f.id) out.push({ type: "Feature", properties: { t: "line" }, geometry: { type: "LineString", coordinates: path } });
        for (const c of cs) out.push(point(c, { t: "corner", color, sel: sel ? "y" : "" }));
      }
      const k = cornerRef.current;
      const kf = k && k.id === cb.current.selectedId && !d ? cb.current.features.find((f) => f.id === k.id) : undefined;
      if (kf && k && kf.coords.length === k.of) out.push(point(kf.coords[k.index], { t: "ring" })); // the corner the arrow keys move
      if (d) out.push(point(d.lonLat, { t: "drag" }));
      if (d?.snapped) out.push(point(d.lonLat, { t: "ring" })); // it has landed on another point
    }
    src.setData({ type: "FeatureCollection", features: out });
    // terra-draw adds its layers as it goes; the handles belong on top of them.
    for (const id of ["edit-sel-fill", "edit-sel", "edit-line", "edit-ring", "edit-corner", "edit-drag"]) map.moveLayer(id);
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
    draw.setMode({ select: "static", pin: "point", line: "linestring", shape: "polygon" }[cb.current.tool]);
    drawEdit();
  }

  useEffect(sync, [props.features]);

  // The arrow keys nudge what is in hand: the selected pin, or the corner last clicked or dragged on the selected
  // line or area. One step is one pixel on screen, ten with Shift. Meanwhile the map leaves the arrows alone.
  const sel = props.tool === "select" ? props.features.find((f) => f.id === props.selectedId) : undefined;
  const inHand = !sel ? null : sel.kind === "pin" ? { id: sel.id, index: 0 }
    : corner && corner.id === sel.id && corner.of === sel.coords.length ? corner : null;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (inHand) map.keyboard.disable(); else map.keyboard.enable();
    drawEdit();
  }, [inHand?.id, inHand?.index]);
  const nudge = (dx: number, dy: number) => (e: { shiftKey?: boolean }) => {
    const map = mapRef.current, f = inHand && props.features.find((x) => x.id === inHand.id);
    if (!map || !inHand || !f) return;
    const step = e.shiftKey ? 10 : 1, p = map.project(f.coords[inHand.index]);
    const to = map.unproject([p.x + dx * step, p.y + dy * step]);
    props.onEdit(f.id, f.coords.map((c, i) => (i === inHand.index ? [to.lng, to.lat] : c)));
  };
  const arrow = (keys: string, dx: number, dy: number) => ({ keys, label: "Nudge", group: "Map", when: !!inHand, onMap: true, list: false, run: nudge(dx, dy) });

  useShortcuts([
    { keys: "+", label: "Zoom in", group: "Map", run: () => mapRef.current?.zoomIn() },
    { keys: "-", label: "Zoom out", group: "Map", run: () => mapRef.current?.zoomOut() },
    arrow("ArrowLeft", -1, 0), arrow("ArrowRight", 1, 0), arrow("ArrowUp", 0, -1), arrow("ArrowDown", 0, 1),
    { keys: "Arrows", label: "Nudge the selected pin, or the corner last clicked; hold Shift for bigger steps", group: "Map" },
    { keys: "Arrows", label: "Move the map, when it has the focus and nothing is selected", group: "Map" },
    { keys: "Enter", label: "Read the point at the centre, when the map has the focus", group: "Map" },
  ]);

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

  // The mark follows the selection, on the map and on its name.
  useEffect(() => {
    drawEdit();
    for (const [id, m] of labels.current) m.getElement().classList.toggle("map-label-sel", id === props.selectedId);
  }, [props.selectedId, props.features]);

  // The owner asks for these by name (a key press arrives there, not here).
  useEffect(() => {
    const c = props.commands;
    if (!c) return;
    c.current = {
      undoCorner: () => {
        const draw = drawRef.current;
        return !!draw && ready.current && draw.canUndo() && draw.undo();
      },
    };
    return () => { c.current = null; };
  }, [props.commands]);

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
