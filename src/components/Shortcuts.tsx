"use client";

import { useEffect, useRef, useState } from "react";
import { keyCaps, matchShortcut, type Shortcut } from "@/lib/shortcuts";

// Each mounted component that has shortcuts adds a getter here, so the list always reflects what is on screen.
const registry = new Set<() => Shortcut[]>();
const current = () => [...registry].flatMap((get) => get()).filter((s) => s.when !== false);

const PREF_KEY = "geocheck.shortcuts";

/** Register keyboard shortcuts for as long as the component is mounted. The list may change between renders. */
export function useShortcuts(list: Shortcut[]) {
  const ref = useRef(list);
  ref.current = list;
  useEffect(() => {
    const get = () => ref.current;
    registry.add(get);
    return () => {
      registry.delete(get);
    };
  }, []);
}

/**
 * Listens for shortcut keys on every page, and shows the list of them: press ? or use the button in the header.
 * Single-character shortcuts can be switched off there; the choice is kept in this browser.
 */
export function ShortcutsButton() {
  const [open, setOpen] = useState(false);
  const [singleKeys, setSingleKeys] = useState(true);
  const [mac, setMac] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null);

  useShortcuts([{ keys: "?", label: "Show this list", group: "Anywhere", run: () => setOpen(true) }]);

  useEffect(() => {
    try { setSingleKeys(localStorage.getItem(PREF_KEY) !== "off"); } catch { /* storage blocked: shortcuts stay on */ }
    setMac(/Mac|iPhone|iPad/.test(navigator.platform));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A control that used the key itself (a menu closing on Esc) or an open dialog comes first.
      if (e.defaultPrevented || e.isComposing || document.querySelector("dialog[open]")) return;
      const t = e.target instanceof HTMLElement ? e.target : null;
      const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      const hit = matchShortcut(current(), e, { typing, singleKeys, onMap: !!t?.classList.contains("maplibregl-canvas") });
      if (!hit) return;
      e.preventDefault();
      hit.run!(e);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [singleKeys]);

  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open]);

  const toggle = (on: boolean) => {
    setSingleKeys(on);
    try { localStorage.setItem(PREF_KEY, on ? "on" : "off"); } catch { /* not kept, still applies now */ }
  };

  const list = open ? current() : [];
  const groups = [...new Set(list.map((s) => s.group))].sort((a, b) => +(a === "Anywhere") - +(b === "Anywhere"));
  const off = (s: Shortcut) => !singleKeys && s.keys.length === 1;

  return (
    <>
      <button className="keys-btn" aria-haspopup="dialog" title="Keyboard shortcuts (?)" onClick={() => setOpen(true)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="2.5" y="6" width="19" height="12" rx="2.5" />
          <path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17.5 10h.01M7 14h10" />
        </svg>
        <span>Shortcuts</span>
      </button>
      <dialog
        ref={dlg}
        className="keys"
        aria-labelledby="keys-h"
        onClose={() => setOpen(false)}
        onClick={(e) => { if (e.target === dlg.current) setOpen(false); }}
      >
        <div className="keys-in">
          <div className="keys-head">
            <h2 id="keys-h">Keyboard shortcuts</h2>
            <button className="link" onClick={() => setOpen(false)}>Close</button>
          </div>
          {groups.map((g) => (
            <section key={g}>
              <h3>{g}</h3>
              <ul>
                {list.filter((s) => s.group === g && s.list !== false).map((s) => (
                  <li key={s.keys + s.label} className={off(s) ? "keys-off" : undefined}>
                    <span>{s.label}</span>
                    <span className="keys-caps">
                      {keyCaps(s.keys, mac).map((c, i) => <kbd key={i}>{c}</kbd>)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <div className="keys-pref">
            <label className="inline">
              <input type="checkbox" checked={singleKeys} onChange={(e) => toggle(e.target.checked)} /> Single-key shortcuts (?, /, + and −)
            </label>
            <p className="note">
              Turn these off if single keys get in the way, for example with speech input. Shortcuts that use {mac ? "⌘" : "Ctrl"}, Esc or the
              arrow keys keep working, and nothing fires while you type in a field.
            </p>
          </div>
        </div>
      </dialog>
    </>
  );
}
