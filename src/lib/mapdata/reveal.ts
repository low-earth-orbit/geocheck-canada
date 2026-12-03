import type { Map as MLMap } from "maplibre-gl";

/**
 * Marks the map's box `data-ready` as soon as a frame is drawn with every tile in hand, or after `cap` ms if the
 * network is slow. The stylesheet keeps the canvas hidden until then and fades it in, so moving between pages shows
 * one short fade instead of an empty frame followed by tiles popping in. ("idle" would be later: it also waits for
 * MapLibre's own tile fade, which nobody sees while the canvas is hidden.)
 */
export function revealWhenDrawn(map: MLMap, box: HTMLElement, cap = 450): () => void {
  const stop = () => { clearTimeout(timer); map.off("render", check); };
  const reveal = () => { box.setAttribute("data-ready", ""); stop(); };
  const check = () => { if (map.loaded()) reveal(); };
  const timer = setTimeout(reveal, cap);
  map.on("render", check);
  return stop;
}
