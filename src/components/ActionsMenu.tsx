"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { MenuItems, moveInMenu, tidyItems, type MenuItem } from "./ContextMenu";

const GAP = 4, EDGE = 8;

/**
 * One "Actions ▾" button per row: the legs in COGO, drawn features on a phone in map mode. The menu looks and
 * works like the right-click menus: the arrow keys, Home and End move; Esc or Tab closes it and focus returns to
 * the button. It floats over the page (fixed to the button), so opening it never resizes the table and the
 * table's scroll box can't clip it. It opens upward when there is no room below.
 */
export function ActionsMenu({ name, items }: { name: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const b = btn.current?.getBoundingClientRect(), box = list.current;
      if (!b || !box) return;
      const { offsetWidth: w, offsetHeight: h } = box;
      const below = b.bottom + GAP + h <= innerHeight - EDGE || b.top - GAP - h < EDGE;
      box.style.top = `${below ? b.bottom + GAP : b.top - GAP - h}px`;
      box.style.left = `${Math.max(EDGE, Math.min(b.right - w, innerWidth - EDGE - w))}px`;
    };
    place();
    addEventListener("scroll", place, true);
    addEventListener("resize", place);
    return () => { removeEventListener("scroll", place, true); removeEventListener("resize", place); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    list.current?.querySelector<HTMLButtonElement>("[role=menuitem]:not(:disabled)")?.focus();
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const close = () => { setOpen(false); btn.current?.focus(); };

  return (
    <div
      className="mm-menu"
      ref={wrap}
      onKeyDown={(e) => {
        if (!open || moveInMenu(e, list.current)) return;
        if (e.key === "Escape" || (e.key === "Tab" && list.current?.contains(e.target as Node))) { e.preventDefault(); close(); }
      }}
    >
      <button ref={btn} type="button" className="link" aria-haspopup="menu" aria-expanded={open} aria-label={`Actions for ${name}`} onClick={() => setOpen((o) => !o)}>
        Actions ▾
      </button>
      {open && (
        <div ref={list} role="menu" aria-label={`Actions for ${name}`} className="ctx mm-menu-float">
          <MenuItems items={tidyItems(items)} choose={(run) => { close(); run(); }} />
        </div>
      )}
    </div>
  );
}
