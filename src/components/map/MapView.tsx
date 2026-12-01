"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MLMap, MapLayerMouseEvent } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { feature, mesh } from "topojson-client";
import type { Topology } from "topojson-specification";
import type { Finding, Point } from "@/lib/checker/types";
import { boundsOf, fixCollections, pointsCollection, spanOf, widen, type PointProps } from "@/lib/mapdata/geojson";
import { flatOutlines } from "@/lib/mapdata/outlines";

export type MapViewProps = {
  points: Point[];
  findings: Finding[];
  /** Rows to zoom to, for example the rows of a finding the user clicked. */
  focusRows?: number[] | null;
  /** Show OpenStreetMap tiles under the points. Off by default: tiles are the only outside requests. */
  tiles?: boolean;
  /** Text shown in a point's popup: original values and anything else useful. */
  describe: (row: number) => string[];
};

// Bundlers rename MapLibre's worker file, so point MapLibre at the copy in public/vendor.
maplibregl.setWorkerUrl(`/vendor/maplibre-gl-worker.js?v=${maplibregl.getVersion()}`);

const CANADA: [[number, number], [number, number]] = [[-141, 41.6], [-52.5, 83.2]];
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

function palette() {
  return {
    bg: cssColor("--panel"), land: cssColor("--land"), rule: cssColor("--rule"), mute: cssColor("--mute"),
    ink: cssColor("--ink"), red: cssColor("--red"), amber: cssColor("--amber"), blue: cssColor("--blue"), page: cssColor("--bg"),
  };
}

function applyPalette(map: MLMap) {
  const p = palette();
  map.setPaintProperty("background", "background-color", p.bg);
  map.setPaintProperty("land", "fill-color", p.land);
  map.setPaintProperty("borders", "line-color", p.rule);
  map.setPaintProperty("fix-lines", "line-color", p.mute);
  map.setPaintProperty("ghosts", "circle-stroke-color", p.blue);
  map.setPaintProperty("ghosts", "circle-color", p.page);
  map.setPaintProperty("points", "circle-stroke-color", p.page);
  map.setPaintProperty("points", "circle-color", [
    "match", ["get", "severity"], "error", p.red, "warning", p.amber, "info", p.mute, p.blue,
  ]);
}

const OSM = {
  type: "raster" as const,
  tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
  tileSize: 256,
  maxzoom: 19,
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
};

export default function MapView({ points, findings, focusRows, tiles = false, describe }: MapViewProps) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const ready = useRef<Promise<void> | null>(null);
  const [wide, setWide] = useState(false);
  const [small, setSmall] = useState(false);
  const describeRef = useRef(describe);
  describeRef.current = describe;

  // Create the map once.
  useEffect(() => {
    if (!box.current) return;
    const map = new maplibregl.Map({
      container: box.current,
      style: { version: 8, sources: {}, layers: [{ id: "background", type: "background", paint: {} }] },
      bounds: CANADA,
      fitBoundsOptions: { padding: 20 },
      attributionControl: false,
      renderWorldCopies: false,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: "Outlines: Natural Earth" }));

    ready.current = new Promise<void>((resolve) => {
      map.on("load", async () => {
        map.addSource("countries", { type: "geojson", data: EMPTY });
        map.addSource("borders", { type: "geojson", data: EMPTY });
        map.addSource("points", { type: "geojson", data: EMPTY });
        map.addSource("ghosts", { type: "geojson", data: EMPTY });
        map.addSource("fix-lines", { type: "geojson", data: EMPTY });
        map.addLayer({ id: "land", type: "fill", source: "countries", paint: {} });
        map.addLayer({ id: "borders", type: "line", source: "borders", paint: { "line-width": 0.6 } });
        map.addLayer({ id: "fix-lines", type: "line", source: "fix-lines", paint: { "line-width": 1.2, "line-dasharray": [2, 2] } });
        map.addLayer({ id: "ghosts", type: "circle", source: "ghosts", paint: { "circle-radius": 5, "circle-stroke-width": 2 } });
        map.addLayer({ id: "points", type: "circle", source: "points", paint: { "circle-radius": 5.5, "circle-stroke-width": 1.5 } });
        applyPalette(map);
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
    });
    map.on("mouseenter", "points", () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", "points", () => (map.getCanvas().style.cursor = ""));

    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => ready.current?.then(() => applyPalette(map));
    mq.addEventListener("change", onScheme);
    return () => {
      mq.removeEventListener("change", onScheme);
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
      map.fitBounds(b ? (tight && wide ? widen(b, 6) : b) : CANADA, { padding: 48, maxZoom: 16, duration: 600 });
    });
    return () => {
      cancelled = true;
    };
  }, [points, findings, focusRows, wide]);

  return (
    <div className="mapwrap">
      <div ref={box} className="map" role="region" aria-label="Map of the file's points" />
      {small && (
        <button className="map-ctx" onClick={() => setWide(!wide)}>
          {wide ? "Zoom to points" : "Show surroundings"}
        </button>
      )}
    </div>
  );
}
