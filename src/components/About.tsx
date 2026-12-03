"use client";

import { useEffect, useRef, useState } from "react";
import { AUTHOR, REPOSITORY_URL, SITE_NAME } from "@/lib/site";

export const LICENSE_URL = `${REPOSITORY_URL}/blob/main/LICENSE`;
export const ISSUES_URL = `${REPOSITORY_URL}/issues`;

/**
 * The header's ⓘ button: who made the site, its licence and its code, in a small panel. No page has a
 * footer, so the map and the checker get the window's full height. Esc or a click elsewhere closes the panel.
 */
export function AboutButton() {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <div
      className="about"
      ref={wrap}
      onKeyDown={(e) => { if (e.key === "Escape" && open) { e.preventDefault(); setOpen(false); btn.current?.focus(); } }}
    >
      <button
        ref={btn}
        className="about-btn"
        aria-label={`About ${SITE_NAME}`}
        title={`About ${SITE_NAME}`}
        aria-expanded={open}
        aria-controls="about-pop"
        onClick={() => setOpen((o) => !o)}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" /><path d="M12 11v5.5" /><circle cx="12" cy="7.6" r=".6" fill="currentColor" />
        </svg>
      </button>
      <div id="about-pop" className="about-pop" role="group" aria-label={`About ${SITE_NAME}`} hidden={!open}>
        <p className="about-title">{SITE_NAME}</p>
        <p className="note">
          Catches the coordinate file mistakes that slip into Canadian survey jobs: swapped northings and eastings, the
          wrong UTM or MTM zone, feet read as metres, a missing epoch, mixed CGVD28 and CGVD2013 heights. Plus a map,
          COGO and a datum refresher.
        </p>
        <p className="note">Free. Your files stay in your browser.</p>
        <ul>
          <li><a href={REPOSITORY_URL}>GitHub repository<span aria-hidden="true">↗</span></a></li>
          <li><a href={LICENSE_URL}>MIT License<span aria-hidden="true">↗</span></a></li>
          <li><a href={ISSUES_URL}>Report a problem<span aria-hidden="true">↗</span></a></li>
        </ul>
        <p className="note">© 2026 <a href={AUTHOR.url} rel="author">{AUTHOR.name}</a></p>
      </div>
    </div>
  );
}
