"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MLMap, MapLayerMouseEvent } from "maplibre-gl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { feature, mesh } from "topojson-client";
import type { Topology } from "topojson-specification";
import type { Finding, Point } from "@/lib/checker/types";
import { boundsOf, fixCollections, pointsCollection, spanOf, widen, type PointProps } from "@/lib/mapdata/geojson";
import { flatOutlines } from "@/lib/mapdata/outlines";
import { revealWhenDrawn } from "@/lib/mapdata/reveal";
import { foldCreditWhenNarrow } from "@/lib/mapdata/credit";
import { CANADA_VIEW } from "@/lib/mapdata/canada";
import { useShortcuts } from "@/components/Shortcuts";
import { THEME_EVENT } from "@/components/ThemeButton";

export type MapViewProps = {
  points: Point[];
  findings: Finding[];
  /** Rows to zoom to, for example the rows of a finding the user clicked. */
  focusRows?: number[] | null;
  /** Rows to ring on the map without moving it, such as the row picked in the points table. */
  highlight?: number[] | null;
  /** Show OpenStreetMap tiles under the points. Tiles are the only outside requests the checker makes. */
  tiles?: boolean;
  onTiles?: (on: boolean) => void;
  /** Text shown in a point's popup: original values and anything else useful. */
  describe: (row: number) => string[];
  /** Called with a point's row when the user clicks it on the map. */
  onPick?: (row: number) => void;
  /** Extra chips shown at the top left of the map. */
  chips?: ReactNode;
  /** A row to bring into view without changing the zoom, such as the next point stepped to with the keyboard. */
  reveal?: number | null;
  /** Change it to fit the points (or the focus) again, after the user has wandered off. */
  fitKey?: number;
  /** The "Zoom to points" button was pressed: the owner clears any focus and bumps `fitKey`. */
  onFit?: () => void;
  /** Right-click, or a long press on Android: where on screen, where on the map, and the point under it if any. */
  onMenu?: (at: { x: number; y: number; lonLat: [number, number]; row?: number }) => void;
};

// Bundlers rename MapLibre's worker file, so point MapLibre at the copy in public/vendor.
maplibregl.setWorkerUrl(`/vendor/maplibre-gl-worker.js?v=${maplibregl.getVersion()}`);

const EMPTY = { type: "FeatureCollection" as const, features: [] };

/** Resolve a CSS custom property (which may use light-dark()) to a concrete colour. */
function cssColor(name: string): string {
  const el = document.createElement("span");
  el.style.color = `var(${name})`;
  el.style.display = "none";
  document.body.appendChild(el);
  const c = getComputedStyle(el).color;
  el.remove();
  return c;
}

// The street map is light in both themes, so over it the points and lines keep the light theme's colours
// (the light values of --mute, --red, --amberDot, --blue, --bg and --ink in globals.css). A point with no findings
// is a deep navy rather than the theme's blue, which is close to the street map's own blue parking and transit icons.
const OVER_TILES = { mute: "#5b6475", red: "#b42318", amber: "#c47f00", blue: "#2b63d9", dot: "#14307a", page: "#ffffff", ink: "#1d2330" };

/** Point IDs appear from this zoom, where a survey's points are far enough apart for their names to fit. */
const LABEL_ZOOM = 15;

function palette(overTiles: boolean) {
  const blue = cssColor("--blue");
  const themed = {
    sea: cssColor("--sea"), land: cssColor("--land"), border: cssColor("--field"), mute: cssColor("--mute"),
    red: cssColor("--red"), amber: cssColor("--amberDot"), blue, dot: blue, page: cssColor("--bg"), ink: cssColor("--ink"),
  };
  return overTiles ? { ...themed, ...OVER_TILES } : themed;
}

function applyPalette(map: MLMap, overTiles: boolean) {
  const p = palette(overTiles);
  map.setPaintProperty("background", "background-color", p.sea);
  map.setPaintProperty("land", "fill-color", p.land);
  map.setPaintProperty("borders", "line-color", p.border);
  map.setPaintProperty("fix-lines", "line-color", p.mute);
  map.setPaintProperty("ghosts", "circle-stroke-color", p.blue);
  map.setPaintProperty("ghosts", "circle-color", p.page);
  map.setPaintProperty("halo", "circle-color", p.blue);
  map.setPaintProperty("halo", "circle-stroke-color", p.blue);
  map.setPaintProperty("points", "circle-stroke-color", p.page);
  map.setPaintProperty("points", "circle-color", [
    "match", ["get", "severity"], "error", p.red, "warning", p.amber, "info", p.mute, p.dot,
  ]);
  map.setPaintProperty("labels", "text-color", p.ink);
  map.setPaintProperty("labels", "text-halo-color", p.page);
}

/** The page's own font, so the map's labels match the panels. MapLibre draws them from it in the browser. */
function pageFonts(): string[] {
  return getComputedStyle(document.body).fontFamily.split(",").map((f) => f.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
}

const OSM = {
  type: "raster" as const,
  tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
  tileSize: 256,
  maxzoom: 19,
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
};

export default function MapView({ points, findings, focusRows, highlight, tiles = false, onTiles, describe, onPick, chips, reveal, fitKey, onFit, onMenu }: MapViewProps) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const ready = useRef<Promise<void> | null>(null);
  const [wide, setWide] = useState(false);
  const [small, setSmall] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const describeRef = useRef(describe);
  describeRef.current = describe;
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const menuRef = useRef(onMenu);
  menuRef.current = onMenu;
  const tilesRef = useRef(tiles);
  tilesRef.current = tiles;

  useShortcuts([
    { keys: "+", label: "Zoom in", group: "Map", run: () => mapRef.current?.zoomIn() },
    { keys: "-", label: "Zoom out", group: "Map", run: () => mapRef.current?.zoomOut() },
    { keys: "Arrows", label: "Move the map, when it has the focus", group: "Map" },
  ]);

  // Create the map once.
  useEffect(() => {
    if (!box.current) return;
    const map = new maplibregl.Map({
      container: box.current,
      style: { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: { "background-color": cssColor("--sea") } }] },
      bounds: CANADA_VIEW,
      fitBoundsOptions: { padding: 12 },
      attributionControl: false,
      renderWorldCopies: false,
      trackResize: false, // done below, without MapLibre's 50 ms delay
    });
    mapRef.current = map;
    // On a narrow map the credit line folds into its (i) button, so it does not run under the floating tools.
    const credit = foldCreditWhenNarrow(map);
    map.addControl(new maplibregl.ScaleControl({ unit: "metric", maxWidth: 110 }), "bottom-left");
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: "Outlines: Natural Earth" }), "bottom-right");

    ready.current = new Promise<void>((resolve) => {
      map.on("load", async () => {
        credit.check();
        map.addSource("countries", { type: "geojson", data: EMPTY });
        map.addSource("borders", { type: "geojson", data: EMPTY });
        map.addSource("points", { type: "geojson", data: EMPTY });
        map.addSource("ghosts", { type: "geojson", data: EMPTY });
        map.addSource("fix-lines", { type: "geojson", data: EMPTY });
        map.addLayer({ id: "land", type: "fill", source: "countries", paint: {} });
        map.addLayer({ id: "borders", type: "line", source: "borders", paint: { "line-width": 0.6 } });
        map.addLayer({ id: "fix-lines", type: "line", source: "fix-lines", paint: { "line-width": 1.2, "line-dasharray": [2, 2] } });
        map.addLayer({ id: "ghosts", type: "circle", source: "ghosts", paint: { "circle-radius": 5, "circle-stroke-width": 2 } });
        map.addLayer({
          id: "halo", type: "circle", source: "points", filter: ["in", ["get", "row"], ["literal", []]],
          paint: { "circle-radius": 14, "circle-opacity": 0.18, "circle-stroke-width": 2 },
        });
        map.addLayer({ id: "points", type: "circle", source: "points", paint: { "circle-radius": 6, "circle-stroke-width": 2 } });
        map.addLayer({
          id: "labels", type: "symbol", source: "points", minzoom: LABEL_ZOOM,
          layout: {
            "text-field": ["get", "id"], "text-font": pageFonts(), "text-size": 12, "text-anchor": "left", "text-offset": [0.85, 0],
            "text-padding": 1,
          },
          paint: { "text-halo-width": 1.6, "text-halo-blur": 0.2 },
        });
        applyPalette(map, tilesRef.current);
        resolve();
        try {
          const topo = (await (await fetch("/data/countries-50m.json")).json()) as Topology;
          const obj = topo.objects.countries;
          const countries = feature(topo, obj) as GeoJSON.FeatureCollection;
          const borders: GeoJSON.FeatureCollection = {
            type: "FeatureCollection",
            features: [{ type: "Feature", properties: {}, geometry: mesh(topo, obj as never, (a, b) => a !== b) }],
          };
          (map.getSource("countries") as GeoJSONSource).setData(flatOutlines(countries));
          (map.getSource("borders") as GeoJSONSource).setData(flatOutlines(borders));
        } catch {
          // Outlines are context only; points still plot without them.
        }
      });
    });

    map.on("click", "points", (e: MapLayerMouseEvent) => {
      const f = e.features?.[0];
      if (!f) return;
      const props = f.properties as unknown as PointProps;
      const div = document.createElement("div");
      div.className = "popup";
      for (const line of describeRef.current(Number(props.row))) {
        const p = document.createElement("div");
        p.textContent = line; // file content: never inserted as HTML
        div.appendChild(p);
      }
      new maplibregl.Popup({ closeButton: true, maxWidth: "280px" })
        .setLngLat((f.geometry as GeoJSON.Point).coordinates as [number, number])
        .setDOMContent(div)
        .addTo(map);
      pickRef.current?.(Number(props.row));
    });
    map.on("contextmenu", (e) => {
      if (!menuRef.current) return;
      e.preventDefault();
      const hit = ready.current && map.getLayer("points")
        ? map.queryRenderedFeatures([[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]], { layers: ["points"] })[0]
        : undefined;
      const { clientX: x, clientY: y } = e.originalEvent;
      menuRef.current({ x, y, lonLat: [e.lngLat.lng, e.lngLat.lat], row: hit ? Number((hit.properties as unknown as PointProps).row) : undefined });
    });
    map.on("mouseenter", "points", () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", "points", () => (map.getCanvas().style.cursor = ""));

    // The panel beside the map can be resized, which MapLibre doesn't notice on its own.
    // Resize and repaint in the same frame as the layout change. Left to itself MapLibre waits 50 ms, so while a
    // window is dragged wider the map trails behind its box and flickers.
    const ro = new ResizeObserver(() => { map.resize(); map.redraw(); credit.check(); });
    ro.observe(box.current);
    const stopReveal = revealWhenDrawn(map, box.current);

    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => ready.current?.then(() => applyPalette(map, tilesRef.current));
    mq.addEventListener("change", onScheme);
    window.addEventListener(THEME_EVENT, onScheme); // the header's light and dark switch
    return () => {
      stopReveal();
      credit.stop();
      ro.disconnect();
      mq.removeEventListener("change", onScheme);
      window.removeEventListener(THEME_EVENT, onScheme);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Street map tiles, only when asked for.
  useEffect(() => {
    ready.current?.then(() => {
      const map = mapRef.current;
      if (!map) return;
      if (tiles && !map.getSource("osm")) {
        map.addSource("osm", OSM);
        map.addLayer({ id: "osm", type: "raster", source: "osm" }, "land");
      }
      if (!tiles && map.getSource("osm")) {
        map.removeLayer("osm");
        map.removeSource("osm");
      }
      map.setLayoutProperty("land", "visibility", tiles ? "none" : "visible");
      map.setLayoutProperty("borders", "visibility", tiles ? "none" : "visible");
      applyPalette(map, tiles);
    });
  }, [tiles]);

  // Update data and zoom whenever the result or focus changes.
  useEffect(() => {
    let cancelled = false;
    ready.current?.then(() => {
      const map = mapRef.current;
      if (!map || cancelled) return;
      const pts = pointsCollection(points, findings);
      const fixes = fixCollections(points, findings);
      (map.getSource("points") as GeoJSONSource).setData(pts);
      (map.getSource("ghosts") as GeoJSONSource).setData(fixes.ghosts);
      (map.getSource("fix-lines") as GeoJSONSource).setData(fixes.lines);

      const focus = focusRows?.length ? new Set(focusRows) : null;
      const pick = <T extends { properties: { row: number } }>(fs: T[]) => (focus ? fs.filter((f) => focus.has(f.properties.row)) : fs);
      const b = boundsOf(
        { ...pts, features: pick(pts.features) },
        { ...fixes.ghosts, features: pick(fixes.ghosts.features) },
      );
      // A tight survey fills the map with blank land (outlines only, no streets), so offer the surroundings.
      const tight = !!b && spanOf(b) < 0.5;
      setSmall(tight);
      if (b) map.fitBounds(tight && wide ? widen(b, 6) : b, { padding: 56, maxZoom: 16, duration: 600 });
      else map.fitBounds(CANADA_VIEW, { padding: 12, duration: 600 });
    });
    return () => {
      cancelled = true;
    };
  }, [points, findings, focusRows, wide, fitKey]);

  // Bring a stepped-to point into view, keeping the zoom.
  useEffect(() => {
    const at = reveal === null || reveal === undefined ? undefined : points[reveal]?.lonLat;
    if (!at) return;
    ready.current?.then(() => {
      const map = mapRef.current;
      if (map && !map.getBounds().contains(at)) map.easeTo({ center: at, duration: 400 });
    });
  }, [reveal, points]);

  // Ring the highlighted rows.
  useEffect(() => {
    ready.current?.then(() => {
      mapRef.current?.setFilter("halo", ["in", ["get", "row"], ["literal", highlight ?? []]]);
    });
  }, [highlight]);

  useEffect(() => {
    if (!layersOpen) return;
    // Captured and marked as handled, so Esc closes only this pop-up and isn't also read as a page shortcut.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setLayersOpen(false);
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [layersOpen]);

  return (
    <>
      <div ref={box} className="map" role="region" aria-label="Map of the file's points" />
      <div className="mapchips">
        {chips}
        {small && !tiles && (
          <button className="map-chip" onClick={() => setWide(!wide)}>
            {wide ? "Zoom to points" : "Show surroundings"}
          </button>
        )}
      </div>
      <div className="mapctl">
        <div className="mapctl-grp">
          <button aria-label="Zoom in" title="Zoom in (+)" onClick={() => mapRef.current?.zoomIn()}>+</button>
          <button aria-label="Zoom out" title="Zoom out (−)" onClick={() => mapRef.current?.zoomOut()}>−</button>
          {onFit && (
            <button aria-label="Zoom to points" title={points.some((p) => p.lonLat) ? "Zoom to points" : "Zoom to Canada"} onClick={onFit}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" />
                <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
              </svg>
            </button>
          )}
        </div>
        <div className="mapctl-layers">
          <div className="mapctl-grp">
            <button aria-label="Map layers" title="Map key and layers" aria-expanded={layersOpen} aria-controls="map-layers" onClick={() => setLayersOpen(!layersOpen)}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
                <path d="m12 3 9 5-9 5-9-5 9-5z" />
                <path d="m3 13 9 5 9-5" />
              </svg>
            </button>
          </div>
          {layersOpen && (
            <div className="map-pop" id="map-layers" role="group" aria-label="Map layers">
              <h2>Map key</h2>
              <p className="map-key">
                <span className="dot ok" /> <span>No findings</span>
                <span className="dot meh" /> <span>Warning</span>
                <span className="dot bad" /> <span>Error</span>
                <span className="dot ghost" /> <span>Likely position or preview</span>
              </p>
              {onTiles && (
                <>
                  <label className="inline">
                    <input type="checkbox" checked={tiles} onChange={(e) => onTiles(e.target.checked)} />
                    <span>Street map background (OpenStreetMap)</span>
                  </label>
                  <p className="note">The tile server sees which area you view, but never your file. Turn it off and the map shows outlines only and makes no requests beyond this site.</p>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
