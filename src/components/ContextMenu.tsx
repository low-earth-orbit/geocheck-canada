"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/**
 * One line of a menu, right-click or "Actions ▾". A "-" draws a divider. `danger` (red, last, after a divider) is
 * for what deletes or removes; `label` names the item for a screen reader when its text alone is ambiguous.
 */
export type MenuItem = { text: string; run: () => void; danger?: boolean; disabled?: boolean; label?: string } | "-";

/** Dividers at the ends or doubled up come from items left out; tidy them away. */
export const tidyItems = (items: MenuItem[]) => items.filter((it, i, all) => it !== "-" || (i > 0 && i < all.length - 1 && all[i - 1] !== "-"));

/** The arrow keys, Home and End move between a menu's enabled items, wrapping round. True when the key was used. */
export function moveInMenu(e: KeyboardEvent, box: HTMLElement | null): boolean {
  const items = [...(box?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? [])];
  const i = items.indexOf(document.activeElement as HTMLElement);
  const to = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : null;
  if (to === null) return false;
  e.preventDefault();
  items[(to + items.length) % items.length]?.focus();
  return true;
}

/** A menu's lines as buttons and dividers, the same in every menu. */
export function MenuItems({ items, choose }: { items: MenuItem[]; choose: (run: () => void) => void }) {
  return items.map((it, i) =>
    it === "-" ? (
      <hr key={i} />
    ) : (
      <button key={i} type="button" role="menuitem" tabIndex={-1} disabled={it.disabled} aria-label={it.label} className={it.danger ? "danger" : undefined} onClick={() => choose(it.run)}>
        {it.text}
      </button>
    ),
  );
}
type Open = { x: number; y: number; label: string; items: MenuItem[]; back: Element | null };

/** Copy text and say so. Resolves to the message to show. */
export async function copyText(text: string, what: string): Promise<string> {
  try {
    await navigator.clipboard.writeText(text);
    return `Copied ${what}: ${text.length > 60 ? `${text.slice(0, 57)}…` : text}`;
  } catch {
    return `Couldn't copy. ${what.charAt(0).toUpperCase() + what.slice(1)}: ${text}`;
  }
}

/**
 * Right-click menus. `open(at, label, items)` shows a menu at a screen position; `menu` is the element to render
 * once in the component. Every item should also be reachable some other way: the menu is a shortcut, not the only door.
 *
 * Keyboard: the arrow keys, Home and End move; Enter or Space chooses; Esc or Tab closes and returns the focus.
 * The keyboard's menu key opens it wherever a right-click would; that is the browser's doing, not a shortcut of ours.
 */
export function useContextMenu(): { menu: ReactNode; open: (at: { x: number; y: number }, label: string, items: MenuItem[]) => void; say: (text: string) => void } {
  const [state, setState] = useState<Open | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [notice, setNotice] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const open = useCallback((at: { x: number; y: number }, label: string, items: MenuItem[]) => {
    const tidy = tidyItems(items);
    if (!tidy.length) return;
    setPos(null);
    setState({ ...at, label, items: tidy, back: document.activeElement });
  }, []);
  const close = useCallback((refocus: boolean) => {
    setState((s) => {
      if (refocus && s?.back instanceof HTMLElement) s.back.focus();
      return null;
    });
  }, []);
  const say = useCallback((text: string) => {
    setNotice(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNotice(""), 4000);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);

  // Place the menu at the pointer, moved back inside the window when it would spill over an edge.
  useLayoutEffect(() => {
    if (!state || !box.current) return;
    const { offsetWidth: w, offsetHeight: h } = box.current;
    setPos({
      left: Math.max(8, Math.min(state.x, window.innerWidth - w - 8)),
      top: Math.max(8, Math.min(state.y, window.innerHeight - h - 8)),
    });
  }, [state]);
  // Once it is placed (and so visible), the first item takes the focus.
  useEffect(() => {
    if (pos) box.current?.querySelector<HTMLElement>("[role=menuitem]:not(:disabled)")?.focus();
  }, [pos]);

  useEffect(() => {
    if (!state) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) close(false); };
    const gone = () => close(false);
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("wheel", away, { capture: true, passive: true });
    window.addEventListener("resize", gone);
    window.addEventListener("blur", gone);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("wheel", away, true);
      window.removeEventListener("resize", gone);
      window.removeEventListener("blur", gone);
    };
  }, [state, close]);

  const onKey = (e: KeyboardEvent) => {
    if (moveInMenu(e, box.current)) return;
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      close(true);
    }
  };

  const menu = (
    <>
      {state && (
        <div
          ref={box}
          className="ctx"
          role="menu"
          aria-label={state.label}
          style={pos ? pos : { left: state.x, top: state.y, visibility: "hidden" }}
          onKeyDown={onKey}
          onContextMenu={(e) => e.preventDefault()}
        >
          <MenuItems items={state.items} choose={(run) => { close(true); run(); }} />
        </div>
      )}
      <p className="toast" role="status">{notice}</p>
    </>
  );
  return { menu, open, say };
}
