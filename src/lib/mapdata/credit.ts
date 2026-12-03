import type { Map as MLMap } from "maplibre-gl";

/** Below this width the map's credit line would run under the floating tools, so it folds into its (i) button. */
const NARROW = 900;
const SHOW = "maplibregl-compact-show";

/**
 * Keeps a narrow map's credit line folded into its (i) button: when the map becomes narrow (a side panel opening, the
 * window shrinking), and when MapLibre unfolds it by itself, which it does the first time a tile source brings a
 * credit. A credit the user opens on a narrow map stays open until the map narrows again.
 */
export function foldCreditWhenNarrow(map: MLMap): { check: () => void; stop: () => void } {
  let wide = true;
  let watching: MutationObserver | undefined;
  const narrow = () => map.getContainer().clientWidth < NARROW;
  const credit = () => map.getContainer().querySelector(".maplibregl-ctrl-attrib");
  const fold = () => {
    credit()?.classList.remove(SHOW);
    credit()?.removeAttribute("open");
  };
  const watch = () => {
    const el = credit();
    if (!el || watching) return;
    // MapLibre's own unfolding adds "maplibregl-compact" in the same change; a click on (i) only toggles SHOW.
    watching = new MutationObserver((changes) => {
      const byMapLibre = changes.some((c) => !(c.oldValue ?? "").split(" ").includes("maplibregl-compact"));
      if (byMapLibre && el.classList.contains(SHOW) && narrow()) fold();
    });
    watching.observe(el, { attributes: true, attributeFilter: ["class"], attributeOldValue: true });
  };
  const check = () => {
    watch();
    const nowWide = !narrow();
    if (wide && !nowWide) fold();
    wide = nowWide;
  };
  return { check, stop: () => watching?.disconnect() };
}
