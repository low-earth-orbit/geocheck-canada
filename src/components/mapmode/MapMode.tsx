"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { CRS_LIST, type Crs } from "@/lib/geo/crs";
import { demAt, openDem, type DemKind } from "@/lib/geo/dem";
import { geoidAt, loadGeoid, type GeoidGrid } from "@/lib/geo/geoid";
import { downloadText } from "@/lib/download";
import { COGO_IMPORT_KEY, importFromLonLat } from "@/lib/cogo/output";
import { limiter } from "@/lib/limit";
import {
  decodeHash, encodeHash, exportPoints, IMPORT_KEY, MAX_LINK_PINS, nextName, parseStored, pointsToCsv, STORAGE_KEY, toGeoJson, toKml,
  type ImportedPoints, type Kind, type LonLat, type MapFeature, type View,
} from "@/lib/mapmode/features";
import { completeHeights, currentEpoch, resolveProjection, type ProjectionChoice } from "@/lib/mapmode/point";
import type { Basemap, MapCanvasProps, Tool } from "./MapCanvas";
import { PointPanel, type HeightView } from "./PointPanel";
import { FeatureList } from "./FeatureList";
import { FindBox } from "./FindBox";

const MapCanvas = dynamic<MapCanvasProps>(() => import("./MapCanvas"), {
  ssr: false,
  loading: () => <div className="map mm-map map-loading">Loading map…</div>,
});

const TOOLS: { id: Tool; text: string; hint: string; touch?: string }[] = [
  { id: "pick", text: "Pick", hint: "Click the map to read a point. Right-click drops a pin. With the keyboard: focus the map, move it with the arrow keys, and press Enter to read the centre.", touch: "Tap the map to read a point. Press and hold to drop a pin." },
  { id: "pin", text: "Pin", hint: "Click to drop a pin.", touch: "Tap to drop a pin." },
  { id: "line", text: "Line", hint: "Click to add vertices; click the last vertex again (or press Enter) to finish. Esc cancels." },
  { id: "shape", text: "Shape", hint: "Click to add corners; click the first corner (or press Enter) to close. Esc cancels." },
  { id: "edit", text: "Edit", hint: "Click a pin, line or shape to select it, then drag it or its corners. Click a midpoint to add a corner, right-click a corner to remove it, and press Delete to remove the item." },
];
const GROUPS = ["UTM", "MTM", "Provincial", "Geographic"] as const;
const BASEMAPS: { id: Basemap; text: string }[] = [
  { id: "cbmt", text: "Canada Base Map (NRCan)" },
  { id: "osm", text: "OpenStreetMap" },
  { id: "outline", text: "Outlines only (no requests)" },
];
const DEMS: { id: DemKind; text: string }[] = [
  { id: "dtm", text: "Bare earth (DTM)" },
  { id: "dsm", text: "Surface: trees, buildings (DSM)" },
];

const ICON: Record<Tool, ReactNode> = {
  pick: <><circle cx="8" cy="8" r="4.5" /><path d="M8 1v3M8 12v3M1 8h3M12 8h3" /></>,
  pin: <><path d="M8 15s5-5 5-8.5a5 5 0 0 0-10 0C3 10 8 15 8 15z" /><circle cx="8" cy="6.5" r="1.6" /></>,
  line: <path d="M1.5 13l4.5-6 3.5 3.5L14.5 3" />,
  shape: <path d="M8 1.5l6 4.5-2.3 7.5H4.3L2 6z" />,
  edit: <path d="M11 2l3 3-8.5 8.5H2.5v-3z" />,
};
const ToolIcon = ({ id }: { id: Tool }) => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">{ICON[id]}</svg>
);

// Terrain reads go to NRCan's bucket: a few at a time, so a thousand imported points don't arrive at once.
const demLimit = limiter(4);
/** A media query as state; false while pre-rendering, so the first render matches the static HTML. */
function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (on) => {
      const m = typeof matchMedia === "function" ? matchMedia(query) : null;
      m?.addEventListener("change", on);
      return () => m?.removeEventListener("change", on);
    },
    () => typeof matchMedia === "function" && matchMedia(query).matches,
    () => false,
  );
}

const VIEW_KEY = "geo.map.view.v1";
const PANEL_KEY = "geo.map.panel.v1";
const SHEET_KEY = "geo.map.sheet.v1";
/** The phone sheet snaps to three heights; the peek is a fixed height, the others fractions of the map. */
type Snap = "peek" | "half" | "full";
const SNAPS: Snap[] = ["peek", "half", "full"];
const PEEK_PX = 150;
const sheetPx = (s: Snap, full: number) => (s === "peek" ? PEEK_PX : s === "half" ? Math.round(full * 0.46) : full);
const sheetCss = (s: Snap) => (s === "peek" ? `${PEEK_PX}px` : s === "half" ? "46%" : "100%");
// Storage can be blocked; layout choices are conveniences, so failures are ignored.
const keep = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* not remembered */ } },
};
function parseView(text: string | null): View | undefined {
  try {
    const v = JSON.parse(text ?? "null") as View | null;
    return v && [v.lon, v.lat, v.zoom].every(Number.isFinite) && Math.abs(v.lat) <= 90 ? v : undefined;
  } catch {
    return undefined;
  }
}

const key6 = (kind: DemKind, [lon, lat]: LonLat) => `${kind}:${lon.toFixed(6)},${lat.toFixed(6)}`;
const centroid = (cs: LonLat[]): LonLat => [cs.reduce((s, c) => s + c[0], 0) / cs.length, cs.reduce((s, c) => s + c[1], 0) / cs.length];
const today = () => new Date().toISOString().slice(0, 10);

export function MapMode() {
  const [tool, setTool] = useState<Tool>("pick");
  const [basemap, setBasemap] = useState<Basemap>("cbmt");
  const [choice, setChoice] = useState<ProjectionChoice>("auto-utm");
  const [demKind, setDemKind] = useState<DemKind>("dtm");
  const [features, setFeatures] = useState<MapFeature[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [picked, setPicked] = useState<LonLat | null>(null);
  // Everything is exported unless unticked, so stored, linked and imported items are ready to go.
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [view, setView] = useState<View>({ lon: -96, lat: 60, zoom: 3 });
  const [initialView, setInitialView] = useState<View | undefined>();
  const [flyTo, setFlyTo] = useState<MapCanvasProps["flyTo"]>(null);
  const [geoid, setGeoid] = useState<GeoidGrid | undefined>();
  const [dem, setDem] = useState<Record<string, number | null>>({});
  const [demFailed, setDemFailed] = useState(false);
  const [myLocation, setMyLocation] = useState<MapCanvasProps["myLocation"]>(null);
  const [locating, setLocating] = useState("");
  const [pickedAccuracy, setPickedAccuracy] = useState<number | undefined>();
  const [following, setFollowing] = useState(false);
  const watchId = useRef<number | null>(null);
  // Phones and narrow windows get the full-screen map with a bottom sheet.
  const phone = useMedia("(max-width: 720px)");
  const touch = useMedia("(pointer: coarse)");
  const [snap, setSnap] = useState<Snap>("peek");
  const [dragH, setDragH] = useState<number | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; h: number; moved: boolean } | null>(null);
  const wasDrag = useRef(false);
  const hideBtn = useRef<HTMLButtonElement>(null);
  const showBtn = useRef<HTMLButtonElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsBtn = useRef<HTMLButtonElement>(null);
  const settingsBox = useRef<HTMLDivElement>(null);
  const [linkNote, setLinkNote] = useState("");
  const pending = useRef(new Set<string>());
  const flyKey = useRef(0);
  const fly = (f: Omit<NonNullable<MapCanvasProps["flyTo"]>, "key">) => setFlyTo({ ...f, key: ++flyKey.current });
  const epoch = useMemo(() => currentEpoch(), []);

  // Start-up: stored work, then a shared link's pins and view, then points sent from the checker.
  useEffect(() => {
    let list = parseStored(localStorage.getItem(STORAGE_KEY));
    const fromLink = decodeHash(location.hash);
    if (fromLink.projection && (fromLink.projection.startsWith("auto-") || CRS_LIST.some((c) => c.id === fromLink.projection))) setChoice(fromLink.projection);
    const add = (f: Omit<MapFeature, "id" | "name"> & { name?: string }) => {
      if (list.some((x) => x.kind === f.kind && x.coords[0][0] === f.coords[0][0] && x.coords[0][1] === f.coords[0][1] && (!f.name || x.name === f.name))) return;
      list = [...list, { ...f, id: `i${list.length}-${Date.now().toString(36)}`, name: f.name || nextName(list, f.kind) }];
    };
    fromLink.pins.forEach((p) => add({ ...p, name: p.name }));
    // The link's pins are now stored here, so the hash comes off: reloading after deleting one
    // mustn't bring it back. Without a link, the map opens where it was last left.
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
    const lastView = fromLink.view ?? parseView(localStorage.getItem(VIEW_KEY));
    if (lastView) { setInitialView(lastView); setView(lastView); }
    let bounds: [LonLat, LonLat] | undefined;
    try {
      const imp = JSON.parse(sessionStorage.getItem(IMPORT_KEY) ?? "null") as ImportedPoints | null;
      sessionStorage.removeItem(IMPORT_KEY);
      if (imp?.points?.length) {
        imp.points.forEach((p) => add({ kind: "pin", name: p.id, code: p.code ?? "", coords: [p.lonLat] }));
        const xs = imp.points.map((p) => p.lonLat[0]), ys = imp.points.map((p) => p.lonLat[1]);
        bounds = [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]];
      }
    } catch { /* nothing to import */ }
    // Layout choices: the details panel starts hidden on a narrow desktop window; the sheet reopens where it was left.
    const savedPanel = keep.get(PANEL_KEY);
    setPanelOpen(savedPanel === null ? window.innerWidth > 980 : savedPanel === "1");
    const savedSheet = keep.get(SHEET_KEY);
    if (savedSheet === "peek" || savedSheet === "half") setSnap(savedSheet);
    setFeatures(list);
    setLoaded(true);
    if (bounds) setTimeout(() => fly({ bounds }), 300);
    loadGeoid().then(setGeoid).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (loaded) localStorage.setItem(STORAGE_KEY, JSON.stringify(features));
  }, [features, loaded]);
  useEffect(() => {
    if (loaded) localStorage.setItem(VIEW_KEY, JSON.stringify(view));
  }, [view, loaded]);

  // Terrain heights for the picked point and every vertex, read once each.
  const needed = useMemo(() => {
    const out: LonLat[] = picked ? [picked] : [];
    for (const f of features) if (!(f.kind === "pin" && (f.typed?.H !== undefined || f.typed?.h !== undefined))) out.push(...f.coords.slice(0, 200));
    return out;
  }, [picked, features]);
  useEffect(() => {
    for (const c of needed) {
      const k = key6(demKind, c);
      if (k in dem || pending.current.has(k)) continue;
      pending.current.add(k);
      demLimit(() => openDem(demKind).then((r) => demAt(r, c[0], c[1])))
        .then((v) => { setDem((d) => ({ ...d, [k]: v ?? null })); setDemFailed(false); })
        .catch(() => { setDem((d) => ({ ...d, [k]: null })); setDemFailed(true); })
        .finally(() => pending.current.delete(k));
    }
  }, [needed, demKind, dem]);

  const heightsAt = useCallback(
    (c: LonLat, typed?: { H?: number; h?: number }): HeightView => {
      const N = geoid ? geoidAt(geoid, c[0], c[1]) : undefined;
      if (typed?.H !== undefined) return { N, ...completeHeights(N, { H: typed.H }), source: "typed-H" };
      if (typed?.h !== undefined) return { N, ...completeHeights(N, { h: typed.h }), source: "typed-h" };
      const k = key6(demKind, c);
      const H = dem[k];
      if (H === undefined) return { N, loading: true };
      if (H === null) return { N, failed: true };
      return { N, ...completeHeights(N, { H }), source: demKind === "dsm" ? "surface" : "terrain" };
    },
    [geoid, dem, demKind],
  );
  const heightOf = useCallback((f: MapFeature, i: number) => {
    const v = heightsAt(f.coords[i], f.kind === "pin" ? f.typed : undefined);
    return { H: v.H, h: v.h };
  }, [heightsAt]);

  const selected = features.find((f) => f.id === selectedId);
  const focus: LonLat | null = selected?.kind === "pin" ? selected.coords[0] : picked;
  const crsAt = (c: LonLat): Crs => resolveProjection(choice, c[0], c[1]);
  const listCrs = crsAt(focus ?? (features.length ? centroid(features.flatMap((f) => f.coords)) : [view.lon, view.lat]));

  const onCreate = (id: string, kind: Kind, coords: LonLat[]) => {
    setFeatures((fs) => [...fs, { id, kind, name: nextName(fs, kind), code: "", coords }]);
    if (kind === "pin") setSelectedId(id);
  };
  const onEdit = (id: string, coords: LonLat[]) => setFeatures((fs) => fs.map((f) => (f.id === id ? { ...f, coords } : f)));
  const patch = (id: string, p: Partial<MapFeature>) => setFeatures((fs) => fs.map((f) => (f.id === id ? { ...f, ...p } : f)));
  const remove = (id: string) => {
    setFeatures((fs) => fs.filter((f) => f.id !== id));
    if (selectedId === id) setSelectedId(null);
  };
  const pick = (c: LonLat | null, accuracy?: number) => {
    setPicked(c);
    setPickedAccuracy(accuracy);
    setSelectedId(null);
  };
  const addPin = (at: LonLat, accuracy?: number) => {
    const id = `p${Date.now().toString(36)}`;
    setFeatures((fs) => [...fs, { id, kind: "pin", name: nextName(fs, "pin"), code: "", coords: [at], ...(accuracy !== undefined ? { accuracy } : {}) }]);
    setSelectedId(id);
    setPicked(null);
    setPickedAccuracy(undefined);
  };
  const pinPicked = () => { if (picked) addPin(picked, pickedAccuracy); };

  // The device's position: once, or followed until the map is moved by hand or Follow is turned off.
  const located = (p: GeolocationPosition, zoom?: number) => {
    const lonLat: LonLat = [p.coords.longitude, p.coords.latitude];
    setMyLocation({ lonLat, accuracy: p.coords.accuracy });
    setLocating(`About ±${Math.round(p.coords.accuracy)} m, as the device reports it.`);
    pick(lonLat, p.coords.accuracy);
    fly({ center: lonLat, zoom });
  };
  const locateError = (e: GeolocationPositionError) => {
    setLocating(e.code === 1 ? "Location permission was refused." : "The location isn't available right now.");
    stopFollowing();
  };
  const myPosition = () => {
    if (!navigator.geolocation) { setLocating("This browser can't report a location."); return; }
    setLocating("Asking the browser…");
    navigator.geolocation.getCurrentPosition((p) => located(p, 16), locateError, { enableHighAccuracy: true, timeout: 15000 });
  };
  const stopFollowing = () => {
    if (watchId.current !== null) navigator.geolocation?.clearWatch(watchId.current);
    watchId.current = null;
    setFollowing(false);
  };
  const toggleFollow = () => {
    if (following) { stopFollowing(); setLocating(""); return; }
    if (!navigator.geolocation) { setLocating("This browser can't report a location."); return; }
    setLocating("Asking the browser…");
    setFollowing(true);
    let first = true;
    watchId.current = navigator.geolocation.watchPosition(
      (p) => { located(p, first ? 17 : undefined); first = false; },
      locateError,
      { enableHighAccuracy: true, maximumAge: 2000 },
    );
  };
  useEffect(() => () => { if (watchId.current !== null) navigator.geolocation?.clearWatch(watchId.current); }, []);

  // The desktop Settings pop-up closes on Esc or a click elsewhere; Esc puts focus back on its button.
  useEffect(() => {
    if (!settingsOpen || phone) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!settingsBox.current?.contains(t) && !settingsBtn.current?.contains(t)) setSettingsOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [settingsOpen, phone]);
  const closeSettings = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !settingsOpen) return;
    e.preventDefault();
    setSettingsOpen(false);
    settingsBtn.current?.focus();
  };

  const checked = useMemo(() => new Set(features.filter((f) => !unticked.has(f.id)).map((f) => f.id)), [features, unticked]);
  const exported = features.filter((f) => checked.has(f.id));
  const exportCrs = exported.length ? crsAt(centroid(exported.flatMap((f) => f.coords))) : listCrs;
  const download = (fmt: "csv" | "geojson" | "kml") => {
    const name = `map-points-${today()}`;
    if (fmt === "csv") downloadText(`${name}.csv`, pointsToCsv(exportPoints(exported, heightOf), exportCrs, today()), "text/csv");
    if (fmt === "geojson") downloadText(`${name}.geojson`, JSON.stringify(toGeoJson(exported, exportCrs, heightOf), null, 1), "application/geo+json");
    if (fmt === "kml") downloadText(`${name}.kml`, toKml(exported), "application/vnd.google-earth.kml+xml");
  };
  // COGO gets the ticked points as grid coordinates in the export projection, with ellipsoidal heights.
  const openInCogo = () => {
    const pts = exportPoints(exported, heightOf);
    const imp = importFromLonLat("map mode", pts.map((p) => ({ name: p.name, code: p.code, lonLat: p.lonLat, h: p.h })), exportCrs, {
      frame: "NAD83(CSRS)", heights: pts.some((p) => p.h !== undefined) ? "h" : "",
    });
    imp.note = "Positions picked on a web map are good to about 5 to 10 m, and heights from the terrain model to a few metres.";
    sessionStorage.setItem(COGO_IMPORT_KEY, JSON.stringify(imp));
    location.assign("/cogo/");
  };
  const copyLink = () => {
    const pins = features.filter((f) => f.kind === "pin");
    const hash = encodeHash({ view, projection: choice, pins });
    const url = `${location.origin}${location.pathname}${hash}`;
    history.replaceState(null, "", hash || location.pathname);
    void navigator.clipboard?.writeText(url).catch(() => undefined);
    setLinkNote(
      `Link copied${pins.length > MAX_LINK_PINS ? ` with the first ${MAX_LINK_PINS} pins` : pins.length ? ` with ${pins.length} pin${pins.length > 1 ? "s" : ""}` : ""}. Lines and shapes stay in this browser; send them as a file.`,
    );
  };

  const t = TOOLS.find((x) => x.id === tool)!;
  const hint = (phone || touch) && t.touch ? t.touch : t.hint;
  const focusHeights = focus ? heightsAt(focus, selected?.kind === "pin" ? selected.typed : undefined) : null;
  const chooseSnap = (s: Snap) => {
    setSnap(s);
    keep.set(SHEET_KEY, s === "full" ? "half" : s);
  };
  const setPanel = (open: boolean) => {
    setPanelOpen(open);
    keep.set(PANEL_KEY, open ? "1" : "0");
    requestAnimationFrame(() => (open ? hideBtn : showBtn).current?.focus());
  };
  // Drag the handle to any height; on release the sheet snaps to the nearest of peek, half and full. A tap steps through them.
  const grabDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    wasDrag.current = false;
    drag.current = { y: e.clientY, h: sheetPx(snap, viewport.current?.clientHeight ?? 700), moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const dragHeight = (e: ReactPointerEvent<HTMLButtonElement>, d: { y: number; h: number }) =>
    Math.min(viewport.current?.clientHeight ?? 700, Math.max(PEEK_PX, d.h - (e.clientY - d.y)));
  const grabMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || (!d.moved && Math.abs(e.clientY - d.y) < 8)) return;
    d.moved = true;
    setDragH(dragHeight(e, d));
  };
  const grabUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    wasDrag.current = true; // swallows the click that follows this drag; cleared by the click or the next press
    const full = viewport.current?.clientHeight ?? 700, h = dragHeight(e, d);
    setDragH(null);
    chooseSnap(SNAPS.reduce((a, b) => (Math.abs(sheetPx(b, full) - h) < Math.abs(sheetPx(a, full) - h) ? b : a)));
  };
  const grabClick = () => {
    if (wasDrag.current) { wasDrag.current = false; return; }
    chooseSnap(snap === "peek" ? "half" : snap === "half" ? "full" : "peek");
  };
  const goTo = (c: LonLat, bbox?: [number, number, number, number]) => {
    pick(c);
    setTool("pick");
    chooseSnap("peek");
    fly(bbox ? { bounds: [[bbox[0], bbox[1]], [bbox[2], bbox[3]]] } : { center: c });
  };
  const crsSelect = (
    <label className="mm-field">
      Coordinates in
      <select value={choice} onChange={(e) => setChoice(e.target.value)}>
        <option value="auto-utm">UTM, zone under the point</option>
        <option value="auto-mtm">MTM, zone under the point</option>
        {GROUPS.map((g) => (
          <optgroup key={g} label={g}>
            {CRS_LIST.filter((c) => c.group === g).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  );
  const settingsButton = (
    <button ref={settingsBtn} className="mm-settings-btn" aria-expanded={settingsOpen} aria-controls="mm-settings" onClick={() => setSettingsOpen((o) => !o)}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <path d="M2 4h7M12 4h2M2 12h2M7 12h7" /><circle cx="10.5" cy="4" r="1.5" /><circle cx="5.5" cy="12" r="1.5" />
      </svg>
      Settings
    </button>
  );

  const hintEl = <p className="note mm-hint" aria-live="polite">{locating ? `${hint} ${locating}` : hint}</p>;
  const toolButtons = (
    <div className="mm-tools">
      {TOOLS.map((x) => (
        <button key={x.id} aria-pressed={tool === x.id} onClick={() => setTool(x.id)}><ToolIcon id={x.id} />{x.text}</button>
      ))}
    </div>
  );
  const locateTools = (
    <div className="mm-tools mm-locate-tools">
      <button onClick={myPosition}>My location</button>
      <button aria-pressed={following} onClick={toggleFollow} title="Keep the map on the device's position">Follow</button>
    </div>
  );
  const settingsFold = (
    <div className="mm-settings" id="mm-settings" hidden={!settingsOpen}>
      {crsSelect}
      <label className="mm-field">
        Base map
        <select value={basemap} onChange={(e) => setBasemap(e.target.value as Basemap)}>
          {BASEMAPS.map((b) => <option key={b.id} value={b.id}>{b.text}</option>)}
        </select>
      </label>
      <label className="mm-field">
        Heights from
        <select value={demKind} onChange={(e) => setDemKind(e.target.value as DemKind)}>
          {DEMS.map((d) => <option key={d.id} value={d.id}>{d.text}</option>)}
        </select>
      </label>
    </div>
  );
  const privacy = "Map tiles and terrain heights come from NRCan (or OpenStreetMap if you choose it), so those servers see the area you look at. Your pins, lines and shapes stay in this browser.";

  const details = (
    <aside className={`mm-panel mm-float${phone ? " mm-sheet" : ""}`} aria-label="Details">
      {phone ? (
        <button
          className="mm-handle"
          aria-expanded={snap !== "peek"}
          onPointerDown={grabDown}
          onPointerMove={grabMove}
          onPointerUp={grabUp}
          onPointerCancel={() => { drag.current = null; setDragH(null); }}
          onClick={grabClick}
        >
          {snap === "full" ? "Show the map" : "More: pins and export"}
        </button>
      ) : (
        <button ref={hideBtn} className="mm-hide" onClick={() => setPanel(false)}>Hide</button>
      )}
      <div className="mm-panel-scroll">
        {focus && focusHeights ? (
          <PointPanel
            title={selected?.kind === "pin" ? `Pin ${selected.name}` : "Picked point"}
            lonLat={focus}
            crs={crsAt(focus)}
            geoid={geoid}
            heights={focusHeights}
            epoch={epoch}
            demKind={demKind}
            typed={selected?.kind === "pin" ? selected.typed : undefined}
            onTyped={selected?.kind === "pin" ? (t) => patch(selected.id, { typed: t.H === undefined && t.h === undefined ? undefined : t }) : undefined}
            onPin={selected?.kind === "pin" ? undefined : pinPicked}
            deviceAccuracy={selected?.kind === "pin" ? selected.accuracy : pickedAccuracy}
          />
        ) : (
          <section className="mm-point" aria-label="Point">
            <h2>No point yet</h2>
            <div className="mm-sec">
              <p className="note">{phone ? "Tap the map, use My location, or search above the map." : "Click the map with the Pick tool, search above, or select a pin."}</p>
            </div>
          </section>
        )}
        {demFailed && <p className="note warn mm-sec">NRCan&apos;s elevation model didn&apos;t answer, so terrain heights are missing. You can type a known height on a pin.</p>}

        <section className="mm-features" aria-label="Pins, lines and shapes">
          <h2>Pins, lines and shapes</h2>
          <div className="mm-sec">
            <FeatureList
              compact={phone}
              features={features}
              crs={listCrs}
              selectedId={selectedId}
              checked={checked}
              hAt={(f, i) => heightOf(f, i).h}
              onSelect={(id) => { setSelectedId(id); setPicked(null); }}
              onCheck={(id, on) => setUnticked((s) => { const n = new Set(s); if (on) n.delete(id); else n.add(id); return n; })}
              onRename={(id, p) => patch(id, p)}
              onDelete={remove}
              onShow={(f) => (f.kind === "pin" ? fly({ center: f.coords[0] }) : fly({ bounds: [[Math.min(...f.coords.map((c) => c[0])), Math.min(...f.coords.map((c) => c[1]))], [Math.max(...f.coords.map((c) => c[0])), Math.max(...f.coords.map((c) => c[1]))]] }))}
            />
            {features.length > 0 && (
              <p className="note">
                Measured in {listCrs.name}. Ground distances use heights from the {demKind === "dsm" ? "surface" : "terrain"} model (or typed ones).{" "}
                <button className="link" onClick={() => setUnticked(new Set())}>Tick all</button>{" · "}
                <button className="link" onClick={() => setUnticked(new Set(features.map((f) => f.id)))}>Untick all</button>{" · "}
                <button className="link" onClick={() => { if (confirm("Remove every pin, line and shape from this browser?")) { setFeatures([]); setSelectedId(null); } }}>Clear all</button>
              </p>
            )}
          </div>
        </section>

        <section className="mm-export" aria-label="Export">
          <h2>Export</h2>
          <div className="mm-sec">
            <p className="note">
              {exported.length ? `${exported.length} ticked item${exported.length > 1 ? "s" : ""}` : "Tick items in the list to export them"}, in {exportCrs.name}.
              CSV is in the checker&apos;s format, with the label in comment lines; it loads straight into the checker. Positions to 0.1 m, which is
              already finer than a web map.
            </p>
            <p className="mm-actions">
              <button disabled={!exported.length} onClick={() => download("csv")}>CSV</button>
              <button disabled={!exported.length} onClick={() => download("geojson")}>GeoJSON</button>
              <button disabled={!exported.length} onClick={() => download("kml")}>KML</button>
              <button disabled={!exported.length} onClick={openInCogo}>Open in COGO</button>
              <button onClick={copyLink}>Copy link</button>
            </p>
            {linkNote && <p className="note">{linkNote}</p>}
          </div>
        </section>

        {phone && <p className="note mm-sec">{privacy}</p>}
      </div>
    </aside>
  );

  const sheetHeight = dragH !== null ? `${dragH}px` : sheetCss(snap);
  return (
    <main className={`mapmode${phone ? " mm-phone" : ""}`} data-snap={phone ? snap : undefined}>
      <h1 className="sr-only">Map</h1>
      <div className="mm-viewport" ref={viewport} data-drag={dragH !== null ? "" : undefined} style={{ "--sheet-h": sheetHeight } as CSSProperties}>
        {phone ? (
          <>
            <div className="mm-bar mm-float" role="toolbar" aria-label="Map tools" onKeyDown={closeSettings}>
              <FindBox center={[view.lon, view.lat]} onGo={goTo} />
              {settingsButton}
              {toolButtons}
              {hintEl}
              {settingsFold}
            </div>
            <div className="mm-rstack">{locateTools}</div>
            {details}
          </>
        ) : (
          <>
            <div className="mm-bar mm-float" role="toolbar" aria-label="Map tools" onKeyDown={closeSettings}>
              {toolButtons}
              {locateTools}
              <div className="mm-right">
                {crsSelect}
                {settingsButton}
                <div className="mm-pop" id="mm-settings" role="group" aria-label="Map settings" ref={settingsBox} hidden={!settingsOpen}>
                  <fieldset>
                    <legend>Base map</legend>
                    {BASEMAPS.map((b) => (
                      <label key={b.id} className="choice"><input type="radio" name="mm-basemap" checked={basemap === b.id} onChange={() => setBasemap(b.id)} />{b.text}</label>
                    ))}
                  </fieldset>
                  <fieldset>
                    <legend>Heights from</legend>
                    {DEMS.map((d) => (
                      <label key={d.id} className="choice"><input type="radio" name="mm-dem" checked={demKind === d.id} onChange={() => setDemKind(d.id)} />{d.text}</label>
                    ))}
                  </fieldset>
                  <p className="note">{privacy}</p>
                  <p className="note">Esc or Settings closes this.</p>
                </div>
              </div>
            </div>
            <div className="mm-side">
              <div className="mm-search mm-float"><FindBox center={[view.lon, view.lat]} onGo={goTo} /></div>
              {!loaded ? null : panelOpen ? details : <button ref={showBtn} className="mm-show mm-float" onClick={() => setPanel(true)}>Show details</button>}
            </div>
          </>
        )}
        {loaded ? <MapCanvas
          basemap={basemap}
          tool={tool}
          features={features}
          selectedId={selectedId}
          picked={focus}
          myLocation={myLocation}
          flyTo={flyTo}
          initialView={initialView}
          inset={phone ? { bottom: PEEK_PX } : { left: panelOpen ? 400 : 0 }}
          onPick={(c) => { pick(c); if (following) stopFollowing(); }}
          onLongPress={(c) => addPin(c)}
          onUserMove={() => { if (following) { stopFollowing(); setLocating("Stopped following: the map was moved."); } }}
          onCreate={onCreate}
          onEdit={onEdit}
          onSelect={(id) => id && setSelectedId(id)}
          onRemove={remove}
          onView={setView}
        /> : <div className="map mm-map map-loading">Loading map…</div>}
      </div>
      {!phone && hintEl}
    </main>
  );
}
