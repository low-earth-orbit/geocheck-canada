"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { CRS_LIST, type Crs } from "@/lib/geo/crs";
import { demAt, openDem, type DemKind } from "@/lib/geo/dem";
import { geoidAt, loadGeoid, type GeoidGrid } from "@/lib/geo/geoid";
import { browserStorage as keep, transferPoints } from "@/lib/browser-storage";
import { downloadText } from "@/lib/download";
import { COGO_IMPORT_KEY, serializeCogoImport, importFromLonLat } from "@/lib/cogo/output";
import { limiter } from "@/lib/limit";
import {
  decodeHash, encodeHash, exportPoints, IMPORT_KEY, MAX_HEIGHT_VERTICES, MAX_LINK_PINS, nextName, parseStored, pointsToCsv, STORAGE_KEY, toGeoJson, toKml,
  type ImportedPoints, type Kind, type LonLat, type MapFeature, type View,
} from "@/lib/mapmode/features";
import { completeHeights, currentEpoch, resolveProjection, type ProjectionChoice } from "@/lib/mapmode/point";
import type { Basemap, MapCanvasProps, MapCommands, Tool } from "./MapCanvas";
import { PointPanel, type HeightView } from "./PointPanel";
import { FeatureList } from "./FeatureList";
import { FindBox } from "./FindBox";
import { useShortcuts } from "@/components/Shortcuts";
import { copyText, useContextMenu } from "@/components/ContextMenu";
import { PanelResizer } from "@/components/PanelResizer";

const MapCanvas = dynamic<MapCanvasProps>(() => import("./MapCanvas"), {
  ssr: false,
  loading: () => <div className="map mm-map map-loading">Loading map…</div>,
});

const TOOLS: { id: Tool; text: string; hint: string; touch?: string }[] = [
  {
    id: "select", text: "Select",
    hint: "Click a pin, line or area to select it. Drag a pin or corner to move it. Shift snaps to another point. Esc cancels the drag. Right-click the map to read a point or drop a pin.",
    touch: "Tap a pin, line or area to select it. Drag a pin or a corner to move it. Press and hold to drop a pin.",
  },
  { id: "pin", text: "Point", hint: "Click to drop a pin. Delete removes the last one.", touch: "Tap to drop a pin." },
  {
    id: "line", text: "Line",
    hint: "Click to add corners; click the last one again (or press Enter) to finish. Hold Shift to snap to a pin or corner. Delete removes the last corner. Esc cancels.",
    touch: "Tap to add corners; tap the last one again to finish.",
  },
  {
    id: "shape", text: "Area",
    hint: "Click to add corners; click the first one (or press Enter) to close. Hold Shift to snap to a pin or corner. Delete removes the last corner. Esc cancels.",
    touch: "Tap to add corners; tap the first one to close.",
  },
];
const GROUPS = ["UTM", "MTM", "Provincial", "Geographic"] as const;
const BASEMAPS: { id: Basemap; text: string }[] = [
  { id: "osm", text: "OpenStreetMap" },
  { id: "cbmt", text: "Canada Base Map (NRCan)" },
  { id: "outline", text: "Outlines only (no requests)" },
];
const DEMS: { id: DemKind; text: string }[] = [
  { id: "dtm", text: "Bare earth (DTM)" },
  { id: "dsm", text: "Surface: trees, buildings (DSM)" },
];

const ICON: Record<Tool, ReactNode> = {
  select: <path d="M3 2l9.5 4.2-4 1.4-1.4 4z" />,
  pin: <><path d="M8 15s5-5 5-8.5a5 5 0 0 0-10 0C3 10 8 15 8 15z" /><circle cx="8" cy="6.5" r="1.6" /></>,
  line: <path d="M1.5 13l4.5-6 3.5 3.5L14.5 3" />,
  shape: <path d="M8 1.5l6 4.5-2.3 7.5H4.3L2 6z" />,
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

// v2: the opening view changed (Canada, zoomed in), so views stored from the old, wider default are dropped once.
const BASEMAP_KEY = "geo.map.basemap.v1";
const VIEW_KEY = "geo.map.view.v2";
const PANEL_KEY = "geo.map.panel.v1";
const SHEET_KEY = "geo.map.sheet.v1";
const TIPS_KEY = "geo.map.tips.v1";
/** How many times each tool's tip shows by itself when the tool is picked. After that it waits behind the ? button. */
const TIP_USES = 3;
/** The phone sheet snaps to three heights; the peek is a fixed height, the others fractions of the map. */
type Snap = "peek" | "half" | "full";
const SNAPS: Snap[] = ["peek", "half", "full"];
const PEEK_PX = 150;
const sheetPx = (s: Snap, full: number) => (s === "peek" ? PEEK_PX : s === "half" ? Math.round(full * 0.46) : full);
const sheetCss = (s: Snap) => (s === "peek" ? `${PEEK_PX}px` : s === "half" ? "46%" : "100%");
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
  const [tool, setTool] = useState<Tool>("select");
  const [basemap, setBasemap] = useState<Basemap>("osm");
  const [choice, setChoice] = useState<ProjectionChoice>("auto-utm");
  const [demKind, setDemKind] = useState<DemKind>("dtm");
  const [features, setFeatures] = useState<MapFeature[]>([]);
  const [saveFailed, setSaveFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [picked, setPicked] = useState<LonLat | null>(null);
  // Everything is exported unless unticked, so stored, linked and imported items are ready to go.
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [view, setView] = useState<View>({ lon: -96, lat: 60, zoom: 3 });
  const [initialView, setInitialView] = useState<View | undefined>();
  const viewReported = useRef(false);
  const [flyTo, setFlyTo] = useState<MapCanvasProps["flyTo"]>(null);
  const [geoid, setGeoid] = useState<GeoidGrid | undefined>();
  const [dem, setDem] = useState<Record<string, number | null>>({});
  const [demFailed, setDemFailed] = useState(false);
  const [myLocation, setMyLocation] = useState<MapCanvasProps["myLocation"]>(null);
  const [locating, setLocating] = useState("");
  const [tipOpen, setTipOpen] = useState(false);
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsBtn = useRef<HTMLButtonElement>(null);
  const settingsBox = useRef<HTMLDivElement>(null);
  const [linkNote, setLinkNote] = useState("");
  const pending = useRef(new Set<string>());
  const flyKey = useRef(0);
  const fly = (f: Omit<NonNullable<MapCanvasProps["flyTo"]>, "key">) => setFlyTo({ ...f, key: ++flyKey.current });
  const epoch = useMemo(() => currentEpoch(), []);

  const initialized = useRef(false);
  // Start-up: stored work, then a shared link's pins and view, then points sent from the checker.
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const baseId = keep.get(BASEMAP_KEY);
    const savedBase = BASEMAPS.find((b) => b.id === baseId);
    if (savedBase) setBasemap(savedBase.id);
    let list = parseStored(keep.get(STORAGE_KEY));
    const fromLink = decodeHash(location.hash);
    if (fromLink.projection && (["auto-utm", "auto-mtm"].includes(fromLink.projection) || CRS_LIST.some((c) => c.id === fromLink.projection))) setChoice(fromLink.projection);
    const add = (f: Omit<MapFeature, "id" | "name"> & { name?: string }) => {
      if (list.some((x) => x.kind === f.kind && x.coords[0][0] === f.coords[0][0] && x.coords[0][1] === f.coords[0][1] && (!f.name || x.name === f.name))) return;
      list = [...list, { ...f, id: `i${list.length}-${Date.now().toString(36)}`, name: f.name || nextName(list, f.kind) }];
    };
    fromLink.pins.forEach((p) => add({ ...p, name: p.name }));
    // The link's pins are now stored here, so the hash comes off: reloading after deleting one
    // mustn't bring it back. Without a link, the map opens where it was last left.
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
    const lastView = fromLink.view ?? parseView(keep.get(VIEW_KEY));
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
    if (loaded) setSaveFailed(!keep.set(STORAGE_KEY, JSON.stringify(features)));
  }, [features, loaded]);
  useEffect(() => {
    // Only a view the map has reported is worth keeping; the placeholder above would undo the opening fit on Canada.
    if (loaded && viewReported.current) keep.set(VIEW_KEY, JSON.stringify(view));
  }, [view, loaded]);

  useEffect(() => {
    if (loaded) keep.set(BASEMAP_KEY, basemap);
  }, [loaded, basemap]);
  const terrainEnabled = useRef(false);
  useLayoutEffect(() => {
    terrainEnabled.current = loaded && basemap !== "outline";
    return () => { terrainEnabled.current = false; };
  }, [loaded, basemap]);

  // Terrain heights for the picked point and the first vertices of each feature, read once each.
  const needed = useMemo(() => {
    const out: LonLat[] = picked ? [picked] : [];
    for (const f of features) if (!(f.kind === "pin" && (f.typed?.H !== undefined || f.typed?.h !== undefined))) out.push(...f.coords.slice(0, MAX_HEIGHT_VERTICES));
    return out;
  }, [picked, features]);
  useEffect(() => {
    if (!terrainEnabled.current) return;
    for (const c of needed) {
      const k = key6(demKind, c);
      if (k in dem || pending.current.has(k)) continue;
      pending.current.add(k);
      demLimit(async () => {
        if (!terrainEnabled.current) return;
        const raster = await openDem(demKind);
        if (!terrainEnabled.current) return;
        const v = await demAt(raster, c[0], c[1]);
        setDem((d) => ({ ...d, [k]: v ?? null }));
        setDemFailed(false);
      })
        .catch(() => { setDem((d) => ({ ...d, [k]: null })); setDemFailed(true); })
        .finally(() => pending.current.delete(k));
    }
  }, [needed, demKind, dem, loaded, basemap]);

  const heightsAt = useCallback(
    (c: LonLat, typed?: { H?: number; h?: number }): HeightView => {
      const N = geoid ? geoidAt(geoid, c[0], c[1]) : undefined;
      if (typed?.H !== undefined) return { N, ...completeHeights(N, { H: typed.H }), source: "typed-H" };
      if (typed?.h !== undefined) return { N, ...completeHeights(N, { h: typed.h }), source: "typed-h" };
      const k = key6(demKind, c);
      const H = dem[k];
      if (H === undefined) return basemap === "outline" ? { N, paused: true } : { N, loading: true };
      if (H === null) return { N, failed: true };
      return { N, ...completeHeights(N, { H }), source: demKind === "dsm" ? "surface" : "terrain" };
    },
    [geoid, dem, demKind, basemap],
  );
  const heightOf = useCallback((f: MapFeature, i: number) => {
    const v = heightsAt(f.coords[i], f.kind === "pin" ? f.typed : undefined);
    return { H: v.H, h: v.h };
  }, [heightsAt]);

  const selected = features.find((f) => f.id === selectedId);
  const focus: LonLat | null = selected?.kind === "pin" ? selected.coords[0] : picked;
  const crsAt = (c: LonLat): Crs => resolveProjection(choice, c[0], c[1]);
  const listCrs = crsAt(focus ?? (features.length ? centroid(features.flatMap((f) => f.coords)) : [view.lon, view.lat]));

  const mapCommands = useRef<MapCommands | null>(null);
  // Pins dropped since the Point tool was chosen, newest last: Delete takes them back one at a time.
  const dropped = useRef<string[]>([]);
  useEffect(() => { dropped.current = []; }, [tool]);
  // Each tool's tip shows by itself for its first few uses, and goes once the tool has been used.
  useEffect(() => {
    let seen: Record<string, number> = {};
    try { seen = JSON.parse(keep.get(TIPS_KEY) ?? "{}") ?? {}; } catch { /* a damaged entry counts as none */ }
    const uses = seen[tool] ?? 0;
    setTipOpen(uses < TIP_USES);
    if (uses < TIP_USES) keep.set(TIPS_KEY, JSON.stringify({ ...seen, [tool]: uses + 1 }));
  }, [tool]);
  const onCreate = (id: string, kind: Kind, coords: LonLat[]) => {
    setTipOpen(false);
    setFeatures((fs) => [...fs, { id, kind, name: nextName(fs, kind), code: "", coords }]);
    if (kind === "pin") { setSelectedId(id); dropped.current.push(id); }
  };
  // The last few states of the list, so a drag or a delete by mistake can be taken back with Ctrl or ⌘ + Z.
  const past = useRef<MapFeature[][]>([]);
  const change = (next: MapFeature[], said?: string) => {
    past.current = [...past.current.slice(-29), features];
    setFeatures(next);
    if (said) ctx.say(`${said} Undo with ${/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+"}Z.`);
  };
  const undo = () => {
    const before = past.current.pop();
    if (!before) return;
    setFeatures(before);
    if (selectedId && !before.some((f) => f.id === selectedId)) setSelectedId(null);
    ctx.say("Undone.");
  };
  const word = (f: MapFeature) => (f.kind === "shape" ? "area" : f.kind);
  const onEdit = (id: string, coords: LonLat[]) => {
    const f = features.find((x) => x.id === id);
    if (f) change(features.map((x) => (x.id === id ? { ...x, coords } : x)), `Moved ${f.kind === "pin" ? "pin" : `a corner of ${word(f)}`} ${f.name}.`);
  };
  const patch = (id: string, p: Partial<MapFeature>) => setFeatures((fs) => fs.map((f) => (f.id === id ? { ...f, ...p } : f)));
  const remove = (id: string) => {
    const f = features.find((x) => x.id === id);
    if (!f) return;
    change(features.filter((x) => x.id !== id), `Deleted ${word(f)} ${f.name}.`);
    if (selectedId === id) setSelectedId(null);
    dropped.current = dropped.current.filter((x) => x !== id);
  };
  /** A line or area being drawn loses its last corner. False when nothing is being drawn. */
  const undoCorner = () => {
    if (!mapCommands.current?.undoCorner()) return false;
    ctx.say("Removed the last corner.");
    return true;
  };
  /** Delete means "take back the last thing" while drawing, and "delete what is selected" otherwise. */
  const del = () => {
    if (tool === "line" || tool === "shape") { undoCorner(); return; }
    if (tool === "pin") {
      for (let id = dropped.current.pop(); id; id = dropped.current.pop()) {
        if (features.some((f) => f.id === id)) { remove(id); return; }
      }
      return;
    }
    if (selectedId) remove(selectedId);
  };
  const pick = (c: LonLat | null, accuracy?: number) => {
    if (c) setTipOpen(false);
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

  // Right-click on the map with the Select tool. Corners are added and removed here; the rest is also in the panel.
  const ctx = useContextMenu();
  const mapMenu: NonNullable<MapCanvasProps["onMenu"]> = (at) => {
    const ll = (c: LonLat) => `${c[1].toFixed(7)}, ${c[0].toFixed(7)}`;
    const copy = (c: LonLat) => void copyText(ll(c), "latitude, longitude").then(ctx.say);
    const here = [
      { text: "Read this point", run: () => { pick(at.lonLat); if (following) stopFollowing(); } },
      { text: "Drop a pin here", run: () => addPin(at.lonLat) },
      "-" as const,
      { text: "Copy latitude, longitude here", run: () => copy(at.lonLat) },
      { text: "Centre the map here", run: () => fly({ center: at.lonLat, zoom: view.zoom }) },
    ];
    const f = at.featureId ? features.find((x) => x.id === at.featureId) : undefined;
    if (!f) { ctx.open(at, "Map", here); return; }
    const name = `${word(f)} ${f.name}`;
    const del = { text: `Delete ${name}`, danger: true, run: () => remove(f.id) };
    if (f.kind === "pin") {
      ctx.open(at, `Pin ${f.name}`, [
        { text: "Show its coordinates and heights", run: () => { setSelectedId(f.id); setPicked(null); } },
        { text: "Copy latitude, longitude", run: () => copy(f.coords[0]) },
        "-",
        del,
      ]);
    } else if (at.corner !== undefined) {
      const i = at.corner, least = f.kind === "shape" ? 3 : 2;
      const last = f.coords.length <= least;
      ctx.open(at, `Corner of ${name}`, [
        { text: "Read this point", run: () => pick(f.coords[i]) },
        { text: "Copy latitude, longitude", run: () => copy(f.coords[i]) },
        "-",
        // Greyed out, it says why: the line or area can't lose another corner.
        { text: last ? `Remove this corner (${f.kind === "shape" ? "an area needs 3" : "a line needs 2"})` : "Remove this corner", danger: true, disabled: last, run: () => change(features.map((x) => (x.id === f.id ? { ...x, coords: x.coords.filter((_, k) => k !== i) } : x)), `Removed a corner of ${name}.`) },
        del,
      ]);
    } else {
      const after = at.edge ?? f.coords.length - 1;
      ctx.open(at, `${name.charAt(0).toUpperCase()}${name.slice(1)}`, [
        { text: "Add a corner here", run: () => change(features.map((x) => (x.id === f.id ? { ...x, coords: [...x.coords.slice(0, after + 1), at.lonLat, ...x.coords.slice(after + 1)] } : x)), `Added a corner to ${name}.`) },
        ...here.slice(0, 2),
        "-",
        del,
      ]);
    }
  };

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
    if (fmt === "csv") downloadText(`${name}.csv`, pointsToCsv(exportPoints(exported, heightOf), exportCrs, today(), demKind), "text/csv");
    if (fmt === "geojson") downloadText(`${name}.geojson`, JSON.stringify(toGeoJson(exported, exportCrs, heightOf), null, 1), "application/geo+json");
    if (fmt === "kml") downloadText(`${name}.kml`, toKml(exported), "application/vnd.google-earth.kml+xml");
  };
  // COGO gets the ticked points as grid coordinates in the export projection, with ellipsoidal heights.
  const openInCogo = () => {
    const pts = exportPoints(exported, heightOf);
    const imp = importFromLonLat("map mode", pts.map((p) => ({ name: p.name, code: p.code, lonLat: p.lonLat, h: p.h })), exportCrs, {
      frame: "NAD83(CSRS)", heights: pts.some((p) => p.h !== undefined) ? "h" : "",
    });
    imp.note = [imp.note, `Positions picked on a web map are good to about 5 to 10 m. Heights from the ${demKind === "dsm" ? "surface" : "terrain"} model are good to a few metres.`].filter(Boolean).join(" ");
    transferPoints(COGO_IMPORT_KEY, serializeCogoImport(imp), "/cogo/", setLinkNote);
  };
  const copyLink = async () => {
    const pins = features.filter((f) => f.kind === "pin");
    const hash = encodeHash({ view, projection: choice, pins });
    const url = `${location.origin}${location.pathname}${hash}`;
    history.replaceState(null, "", hash || location.pathname);
    const count = Math.min(pins.length, MAX_LINK_PINS);
    const content = pins.length > MAX_LINK_PINS ? `Includes the first ${count} pins.` : `Includes ${count} pin${count === 1 ? "" : "s"}.`;
    try {
      await navigator.clipboard.writeText(url);
      setLinkNote(`Link copied. ${content} Send lines and areas as a file.`);
    } catch {
      setLinkNote(`Copy the link from your address bar. ${content} Send lines and areas as a file.`);
    }
  };

  const t = TOOLS.find((x) => x.id === tool)!;
  const hint = (phone || touch) && t.touch ? t.touch : t.hint;

  useShortcuts([
    { keys: "/", label: "Search for a place or coordinates", group: "Map", run: () => document.getElementById("mm-find")?.focus() },
    {
      keys: "Escape", group: "Map", when: tool !== "select" || !!selectedId,
      label: tool !== "select" ? "Stop drawing and go back to Select" : "Let go of what is selected",
      run: () => (tool !== "select" ? setTool("select") : setSelectedId(null)),
    },
    { keys: "mod+z", label: "Undo the last corner while drawing, or the last move or delete", group: "Map", run: () => { if (!undoCorner()) undo(); } },
    {
      keys: "Delete", group: "Map", when: tool !== "select" || !!selectedId, run: del,
      label: tool === "select" ? "Delete the selected pin, line or area" : tool === "pin" ? "Remove the last pin dropped" : "Remove the last corner while drawing",
    },
    { keys: "Shift", label: "Hold while dragging or drawing to snap onto the nearest pin or corner", group: "Map" },
    { keys: "Enter", label: "Finish the line or area being drawn", group: "Map", when: tool === "line" || tool === "shape" },
    { keys: "Click", label: "Select a pin, line or area; click the map to let go", group: "Mouse" },
    { keys: "Drag", label: "Move a pin or corner (Esc cancels), or pan the map", group: "Mouse" },
    { keys: "Right-click", label: "More: read a point, drop a pin, add or remove a corner, delete, copy coordinates", group: "Mouse" },
  ]);
  const focusHeights = focus ? heightsAt(focus, selected?.kind === "pin" ? selected.typed : undefined) : null;
  const chooseSnap = (s: Snap) => {
    setSnap(s);
    keep.set(SHEET_KEY, s === "full" ? "half" : s);
  };
  const setPanel = (open: boolean) => {
    setPanelOpen(open);
    keep.set(PANEL_KEY, open ? "1" : "0");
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
    setTool("select");
    chooseSnap("peek");
    fly(bbox ? { bounds: [[bbox[0], bbox[1]], [bbox[2], bbox[3]]] } : { center: c });
  };
  const crsSelect = (
    <label className="mm-field">
      <span>Coordinates in</span>
      <select title="Coordinates in" value={choice} onChange={(e) => setChoice(e.target.value)}>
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
    <button ref={settingsBtn} className="mm-settings-btn" title="Settings: base map and heights" aria-expanded={settingsOpen} aria-controls="mm-settings" onClick={() => setSettingsOpen((o) => !o)}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <path d="M2 4h7M12 4h2M2 12h2M7 12h7" /><circle cx="10.5" cy="4" r="1.5" /><circle cx="5.5" cy="12" r="1.5" />
      </svg>
      <span>Settings</span>
    </button>
  );

  // Kept in the page while hidden, so that location messages are still announced when they arrive.
  const hintText = [tipOpen ? hint : "", locating].filter(Boolean).join(" ");
  const hintEl = <p id="mm-hint" className="note mm-hint" aria-live="polite" hidden={!hintText}>{hintText}</p>;
  const tipButton = (
    <button className="mm-tip-btn" aria-label={`Tips for the ${t.text} tool`} title="Tips for this tool" aria-expanded={tipOpen} aria-controls="mm-hint" onClick={() => setTipOpen((o) => !o)}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 6.2a2 2 0 1 1 2.8 1.8c-.5.3-.8.7-.8 1.3v.4" /><circle cx="8" cy="12" r=".5" fill="currentColor" />
      </svg>
    </button>
  );
  const toolButtons = (
    <div className="mm-tools">
      {TOOLS.map((x) => (
        <button key={x.id} title={x.text} aria-pressed={tool === x.id} onClick={() => setTool(x.id)}><ToolIcon id={x.id} /><span>{x.text}</span></button>
      ))}
    </div>
  );
  const locateTools = (
    <div className="mm-tools mm-locate-tools">
      <button onClick={myPosition} title="My location">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="6" /><path d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5" /></svg>
        <span>My location</span>
      </button>
      <button aria-pressed={following} onClick={toggleFollow} title="Follow: keep the map on the device's position">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M20 4 4 10.5l6.5 3L13.5 20 20 4Z" /></svg>
        <span>Follow</span>
      </button>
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
        <select disabled={basemap === "outline"} value={demKind} onChange={(e) => setDemKind(e.target.value as DemKind)}>
          {DEMS.map((d) => <option key={d.id} value={d.id}>{d.text}</option>)}
        </select>
      </label>
    </div>
  );
  const privacy = "Map tiles come from OpenStreetMap (or NRCan if you choose it) and terrain heights from NRCan, so those servers see the area you look at. Your pins, lines and areas stay in this browser.";

  const pointSection = (
    <>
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
              <p className="note">{phone ? "Press and hold the map to drop a pin, use My location, or search above the map." : "Right-click the map and choose Read this point, search on the left, or select a pin."}</p>
            </div>
          </section>
        )}
        {basemap !== "outline" && demFailed && <p className="note warn mm-sec">NRCan&apos;s elevation model didn&apos;t answer, so terrain heights are missing. You can type a known height on a pin.</p>}
    </>
  );
  const featuresSection = (
        <section className="mm-features" aria-label="Pins, lines and areas">
          <h2>Pins, lines and areas</h2>
          {saveFailed && <p className="note warn mm-sec" role="alert">The browser couldn’t save this map. Export your features before closing the tab.</p>}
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
                <button className="link" onClick={() => { if (confirm("Remove every pin, line and area from this browser?")) { setFeatures([]); setSelectedId(null); } }}>Clear all</button>
              </p>
            )}
          </div>
        </section>
  );
  const exportSection = (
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
            {linkNote && <p role="status" className="note">{linkNote}</p>}
          </div>
        </section>
  );

  const details = (
    <aside id="mm-details" className={`mm-panel${phone ? " mm-float mm-sheet" : ""}`} aria-label="Details">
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
      ) : null}
      <div className="mm-panel-scroll">
        {pointSection}
        {featuresSection}
        {exportSection}

        {phone && <p className="note mm-sec">{privacy}</p>}
      </div>
    </aside>
  );

  const findBox = <FindBox center={[view.lon, view.lat]} onGo={goTo} />;
  const canvas = loaded ? <MapCanvas
    basemap={basemap}
    tool={tool}
    features={features}
    selectedId={selectedId}
    picked={focus}
    myLocation={myLocation}
    flyTo={flyTo}
    initialView={initialView}
    // On a desktop the panel and bars are docked beside the map, not over it, so nothing covers the canvas.
    inset={phone ? { bottom: PEEK_PX, top: 64 } : undefined}
    onPick={(c) => { pick(c); if (following) stopFollowing(); }}
    onLongPress={(c) => addPin(c)}
    onMenu={mapMenu}
    onUserMove={() => { if (following) { stopFollowing(); setLocating("Stopped following: the map was moved."); } }}
    onCreate={onCreate}
    onEdit={onEdit}
    onSelect={(id) => { setSelectedId(id); setPicked(null); setPickedAccuracy(undefined); }}
    onView={(v) => { viewReported.current = true; setView(v); }}
    commands={mapCommands}
  /> : <div className="map mm-map map-loading">Loading map…</div>;

  const sheetHeight = dragH !== null ? `${dragH}px` : sheetCss(snap);
  return (
    <main className={`mapmode${phone ? " mm-phone" : ""}`} data-snap={phone ? snap : undefined}>
      <h1 className="sr-only">Map</h1>
      <div className="mm-viewport" ref={viewport} data-drag={dragH !== null ? "" : undefined} style={{ "--sheet-h": sheetHeight } as CSSProperties}>
        {phone ? (
          <>
            <div className="mm-bar mm-float" role="toolbar" aria-label="Map tools" onKeyDown={closeSettings}>
              {findBox}
              {settingsButton}
              {tipButton}
              {toolButtons}
              {hintEl}
              {settingsFold}
            </div>
            <div className="mm-rstack">{locateTools}</div>
            {details}
            {canvas}
          </>
        ) : (
          <>
            {/* A workspace in three parts: the list on the left, the map in the middle with its tools floating at the
                bottom, and the details of the point in hand on the right. Hiding the panels gives the map the window. */}
            <div className="mm-body">
              {panelOpen && (
                <div className="mm-side">
                  <PanelResizer edge="side" label="Resize the list panel" />
                  <div className="mm-search">{findBox}</div>
                  <div className="mm-panel-scroll">{loaded && featuresSection}{loaded && exportSection}</div>
                </div>
              )}
              <div className="mm-main">
                <div className="mm-canvas">
                  {canvas}
                  {hintEl}
                  <div className="mm-dock" role="toolbar" aria-label="Map tools" onKeyDown={closeSettings}>
                    {toolButtons}
                    {tipButton}
                    <span className="mm-sep" aria-hidden="true" />
                    {locateTools}
                    <div className="mm-right">
                      {settingsButton}
                      <div className="mm-pop" id="mm-settings" role="group" aria-label="Map settings" ref={settingsBox} hidden={!settingsOpen}>
                        {!panelOpen && crsSelect}
                        <fieldset>
                          <legend>Base map</legend>
                          {BASEMAPS.map((b) => (
                            <label key={b.id} className="choice"><input type="radio" name="mm-basemap" checked={basemap === b.id} onChange={() => setBasemap(b.id)} />{b.text}</label>
                          ))}
                        </fieldset>
                        <fieldset>
                          <legend>Heights from</legend>
                          {DEMS.map((d) => (
                            <label key={d.id} className="choice"><input disabled={basemap === "outline"} type="radio" name="mm-dem" checked={demKind === d.id} onChange={() => setDemKind(d.id)} />{d.text}</label>
                          ))}
                        </fieldset>
                        <p className="note">{privacy}</p>
                        <p className="note">Esc or Settings closes this.</p>
                      </div>
                    </div>
                    <span className="mm-sep" aria-hidden="true" />
                    <button
                      className="mm-toggle" aria-expanded={panelOpen} aria-controls="mm-details"
                      aria-label={panelOpen ? "Hide details" : "Show details"} title={panelOpen ? "Hide the side panels" : "Show the side panels"}
                      onClick={() => setPanel(!panelOpen)}
                    >
                      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
                        <rect x="3" y="4.5" width="18" height="15" rx="2.5" /><path d="M8.5 4.5v15M15.5 4.5v15" />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
              {panelOpen && (
                <aside id="mm-details" className="mm-inspect" aria-label="Details">
                  <PanelResizer edge="props" label="Resize the details panel" />
                  <div className="mm-panel-scroll">
                    {loaded && pointSection}
                    <section className="mm-crs" aria-label="Coordinate system">
                      <div className="mm-sec">{crsSelect}</div>
                    </section>
                  </div>
                </aside>
              )}
            </div>
          </>
        )}
      </div>
      {ctx.menu}
    </main>
  );
}
