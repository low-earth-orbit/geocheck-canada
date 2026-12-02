"use client";

import { useEffect, useState } from "react";

/** Where the chosen theme is kept. The same key is read by the inline script in app/layout.tsx before the first paint. */
export const THEME_KEY = "geocheck.theme";
/** Sent on `window` when the theme is switched, for things that read colours from CSS by script (the checker's map). */
export const THEME_EVENT = "geocheck-theme";

type Theme = "light" | "dark";

/** The theme in force: the one chosen here, or the system's when none has been chosen. */
function current(): Theme {
  const chosen = document.documentElement.dataset.theme;
  if (chosen === "light" || chosen === "dark") return chosen;
  return typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** Header control with a button each for the light and the dark theme. The choice is remembered in this browser. */
export function ThemeButton() {
  // Unknown until the page is live in the browser; the server renders the light label.
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => {
    setTheme(current());
    if (typeof matchMedia !== "function") return;
    // Until a theme is chosen here the page follows the system, and so does the label.
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onSystem = () => setTheme(current());
    mq.addEventListener("change", onSystem);
    return () => mq.removeEventListener("change", onSystem);
  }, []);

  const choose = (next: Theme) => {
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch { /* private window: the choice lasts for this visit */ }
    setTheme(next);
    window.dispatchEvent(new Event(THEME_EVENT));
  };
  return (
    <div className="theme-seg" role="group" aria-label="Theme">
      <button aria-label="Light mode" title="Light mode" aria-pressed={theme === "light"} onClick={() => choose("light")}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
        </svg>
      </button>
      <button aria-label="Dark mode" title="Dark mode" aria-pressed={theme === "dark"} onClick={() => choose("dark")}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a7 7 0 1 0 10.5 10.5Z" />
        </svg>
      </button>
    </div>
  );
}
