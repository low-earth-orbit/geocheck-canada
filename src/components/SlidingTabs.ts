"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Slides a segmented control's highlight to its chosen button instead of jumping. The list gets data-slide and the
 * chosen button's place as --slide-x and --slide-w, which its ::before (in globals.css) moves to. Without script the
 * buttons keep their own highlight, so nothing is lost if this never runs.
 *
 * @param chosen - CSS selector for the chosen button inside the list
 * @param key - changes whenever the choice does
 */
export function useSlidingTabs<T extends HTMLElement>(chosen: string, key: unknown) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const place = () => {
      const on = list.querySelector<HTMLElement>(chosen);
      if (!on) {
        list.removeAttribute("data-slide");
        return;
      }
      list.style.setProperty("--slide-x", `${on.offsetLeft}px`);
      list.style.setProperty("--slide-w", `${on.offsetWidth}px`);
      list.setAttribute("data-slide", "");
    };
    place();
    if (typeof ResizeObserver === "undefined") return;
    // A button's width changes with the bold of the chosen one, the font loading, or the window.
    const resized = new ResizeObserver(place);
    resized.observe(list);
    for (const b of list.children) resized.observe(b);
    return () => resized.disconnect();
  }, [chosen, key]);
  return ref;
}
