"use client";

import { useEffect, useRef, useState } from "react";

export type Action = { text: string; label?: string; run: () => void };

/** One "Actions ▾" button per row, as in map mode. Esc closes it and focus returns to the button. */
export function ActionsMenu({ name, items }: { name: string; items: Action[] }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    wrap.current?.querySelector<HTMLButtonElement>("li button")?.focus();
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <div
      className="mm-menu"
      ref={wrap}
      onKeyDown={(e) => { if (e.key === "Escape" && open) { e.preventDefault(); setOpen(false); btn.current?.focus(); } }}
    >
      <button ref={btn} type="button" className="link" aria-expanded={open} aria-label={`Actions for ${name}`} onClick={() => setOpen((o) => !o)}>
        Actions ▾
      </button>
      {open && (
        <ul>
          {items.map((it) => (
            <li key={it.text}>
              <button type="button" aria-label={it.label} onClick={() => { setOpen(false); it.run(); }}>{it.text}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
