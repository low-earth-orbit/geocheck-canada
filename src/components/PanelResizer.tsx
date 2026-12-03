"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { browserStorage } from "@/lib/browser-storage";

/**
 * A handle on the inner edge of a docked panel: drag it, or focus it and use the arrow keys, to set the panel's width.
 * "side" is the panel on the left (the checker's findings, the map's list), "props" the one on the right (the
 * checker's label, the map's details). Each width is shared by the checker and the map, kept in this browser, and
 * applied before the first paint by the script in app/layout.tsx. Double-click or Home puts the default back.
 */
export type PanelEdge = "side" | "props";

export const PANEL_KEYS: Record<PanelEdge, string> = { side: "geocheck.panel.side", props: "geocheck.panel.props" };
const MIN = 240;
const STEP = 16;
const max = () => Math.max(MIN, Math.min(640, Math.round(window.innerWidth * 0.45)));
const clamp = (w: number) => Math.round(Math.min(max(), Math.max(MIN, w)));

/** Restores the saved widths before the first paint; kept in step with PANEL_KEYS and the CSS variables. */
export const PANEL_SCRIPT = `(function(){try{var s=document.documentElement.style;${(["side", "props"] as const)
  .map((p) => `var ${p}=Number(localStorage.getItem("${PANEL_KEYS[p]}"));if(${p}>0)s.setProperty("--${p}-user",${p}+"px");`)
  .join("")}}catch(e){}})()`;

export function PanelResizer({ edge, label }: { edge: PanelEdge; label: string }) {
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; w: number } | null>(null);
  const [now, setNow] = useState<{ width?: number; max: number }>({ max: 640 });
  const panel = () => handle.current?.parentElement;
  // The panel's real width, for the slider value that screen readers announce.
  useEffect(() => {
    const el = panel();
    if (!el || typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(() => setNow({ width: Math.round(el.getBoundingClientRect().width), max: max() }));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  const apply = (w: number | null) => {
    const root = document.documentElement.style;
    if (w === null) {
      root.removeProperty(`--${edge}-user`);
      try { localStorage.removeItem(PANEL_KEYS[edge]); } catch { /* nothing kept to remove */ }
      return;
    }
    root.setProperty(`--${edge}-user`, `${clamp(w)}px`);
  };
  const save = () => {
    const w = document.documentElement.style.getPropertyValue(`--${edge}-user`);
    if (w) browserStorage.set(PANEL_KEYS[edge], String(parseInt(w, 10)));
  };
  // Dragging right widens the left panel and narrows the right one.
  const sign = edge === "side" ? 1 : -1;

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, w: panel()?.getBoundingClientRect().width ?? 0 };
    document.documentElement.classList.add("resizing");
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) apply(drag.current.w + sign * (e.clientX - drag.current.x));
  };
  const up = () => {
    if (!drag.current) return;
    drag.current = null;
    document.documentElement.classList.remove("resizing");
    save();
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const w = panel()?.getBoundingClientRect().width ?? 0;
    const step = e.shiftKey ? STEP * 4 : STEP;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") apply(w + (e.key === "ArrowRight" ? sign : -sign) * step);
    else if (e.key === "Home") { apply(null); return void e.preventDefault(); }
    else if (e.key === "End") apply(max());
    else return;
    e.preventDefault();
    save();
  };

  return (
    <div
      ref={handle}
      className={`panel-resizer ${edge}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={MIN}
      aria-valuemax={now.max}
      aria-valuenow={now.width}
      tabIndex={0}
      title="Drag to resize. Double-click for the default width."
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onLostPointerCapture={up}
      onDoubleClick={() => apply(null)}
      onKeyDown={key}
    />
  );
}
