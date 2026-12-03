"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

type XY = [number, number];
export type PlotPoint = { row?: number; id?: string; x?: number; y?: number; computed?: boolean };
export type PlotLine = { a: XY; b: XY; curve?: { radius: number; side: "L" | "R"; large: boolean } };

type Props = {
  points: PlotPoint[];
  /** Legs drawn as lines (or arcs for curve legs). */
  lines?: PlotLine[];
  /** Misclosure: drawn as an arrow from the known point, exaggerated so it can be seen. */
  arrow?: { at: XY; dE: number; dN: number };
  /** Write point names next to the points. */
  labels?: boolean;
  caption?: ReactNode;
  ariaLabel?: string;
};

type Station = { x: number; y: number; name: string };
type Box = { x: number; y: number; width: number; height: number };

/** Fit labels beside their stations using the rendered font's dimensions in SVG units. */
function StationNames({ stations, width, height }: { stations: Station[]; width: number; height: number }) {
  const group = useRef<SVGGElement>(null);
  useLayoutEffect(() => {
    const nodes = Array.from(group.current!.querySelectorAll("text"));
    if (!nodes[0]?.getBBox) return;
    const sizes = nodes.map((node) => node.getBBox());
    const occupied: Box[] = stations.map(({ x, y }) => ({ x: x - 5, y: y - 5, width: 10, height: 10 }));
    nodes.forEach((node, i) => {
      const { x, y } = stations[i];
      const box = sizes[i];
      const left = x - box.width - 9, right = x + 9;
      const above = y - box.height - 9, below = y + 9;
      const centered = Math.min(Math.max(3, x - box.width / 2), width - box.width - 3);
      const middle = y - box.height / 2;
      const places = [[right, above], [left, above], [right, below], [left, below], [centered, above], [centered, below], [right, middle], [left, middle]];
      const place = places.find(([px, py]) =>
        px >= 2 && px + box.width <= width - 2 && py >= 27 && py + box.height <= height - 32 &&
        occupied.every((b) => px + box.width + 2 <= b.x || b.x + b.width + 2 <= px ||
          py + box.height + 2 <= b.y || b.y + b.height + 2 <= py));
      node.style.visibility = place ? "visible" : "hidden";
      if (place) {
        const [px, py] = place;
        node.setAttribute("transform", `translate(${px - box.x} ${py - box.y})`);
        occupied.push({ x: px, y: py, width: box.width, height: box.height });
      }
    });
  }, [stations, width, height]);
  return (
    <g ref={group} className="lp-names">
      {stations.map(({ name }, i) => <text key={i} className="lp-name">{name}</text>)}
    </g>
  );
}

/** Points drawn on their own grid: for files that can't be placed on the Earth, and for COGO's plot. */
export function LocalPlot({ points, lines = [], arrow, labels = false, caption, ariaLabel }: Props) {
  const pts = points.filter((p) => p.x !== undefined && p.y !== undefined) as (PlotPoint & { x: number; y: number })[];
  if (!pts.length) return null;
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of pts) { w = Math.min(w, p.x); e = Math.max(e, p.x); s = Math.min(s, p.y); n = Math.max(n, p.y); }
  // Curves bulge past their ends: take in the middle of each arc.
  for (const l of lines) {
    if (!l.curve) continue;
    const [dx, dy] = [l.b[0] - l.a[0], l.b[1] - l.a[1]], c = Math.hypot(dx, dy), r = l.curve.radius;
    if (!c || r < c / 2) continue;
    const half = Math.sqrt(r * r - (c / 2) ** 2);
    const sag = l.curve.large ? r + half : r - half;
    const side = l.curve.side === "R" ? 1 : -1; // a right-hand curve bulges to the left of its chord
    const mx = (l.a[0] + l.b[0]) / 2 - (side * dy / c) * sag, my = (l.a[1] + l.b[1]) / 2 + (side * dx / c) * sag;
    w = Math.min(w, mx); e = Math.max(e, mx); s = Math.min(s, my); n = Math.max(n, my);
  }
  const span = Math.max(e - w, n - s, 1);
  const W = 400, H = 300, pad = labels ? 40 : 30;
  const k = Math.min((W - 2 * pad) / span, (H - 2 * pad) / span);
  const cx = (w + e) / 2, cy = (s + n) / 2;
  const X = (x: number) => W / 2 + (x - cx) * k, Y = (y: number) => H / 2 - (y - cy) * k;
  // Scale bar: a round length near a quarter of the drawing.
  const raw = span / 4, pow = 10 ** Math.floor(Math.log10(raw));
  const bar = [1, 2, 5, 10].map((m) => m * pow).filter((v) => v <= raw).at(-1) ?? pow;
  const len = arrow ? Math.hypot(arrow.dE, arrow.dN) : 0;
  // Enlarge the misclosure by a round factor (1, 2 or 5 × 10ⁿ) so the arrow is drawn 30 to 75 units long.
  const target = len > 0 ? 75 / (len * k) : 1;
  const tp = 10 ** Math.floor(Math.log10(Math.max(target, 1)));
  const times = Math.max(1, [5, 2, 1].map((m) => m * tp).find((v) => v <= target) ?? 1);
  const ah = arrow && len > 0 ? { x1: X(arrow.at[0]), y1: Y(arrow.at[1]), x2: X(arrow.at[0] + arrow.dE * times), y2: Y(arrow.at[1] + arrow.dN * times) } : undefined;
  const label = ariaLabel ?? `${pts.length} points drawn on the file's own grid`;
  return (
    <figure className="localplot">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <defs>
          <marker id="lp-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" className="lp-arrowhead" />
          </marker>
        </defs>
        <rect width={W} height={H} className="lp-bg" />
        {lines.map((l, i) =>
          l.curve ? (
            <path
              key={i}
              className="lp-line"
              d={`M${X(l.a[0])} ${Y(l.a[1])}A${l.curve.radius * k} ${l.curve.radius * k} 0 ${l.curve.large ? 1 : 0} ${l.curve.side === "R" ? 1 : 0} ${X(l.b[0])} ${Y(l.b[1])}`}
            />
          ) : (
            <line key={i} className="lp-line" x1={X(l.a[0])} y1={Y(l.a[1])} x2={X(l.b[0])} y2={Y(l.b[1])} />
          ),
        )}
        {pts.map((p, i) =>
          p.computed ? (
            <circle key={p.row ?? `c${i}`} cx={X(p.x)} cy={Y(p.y)} r={4} className="lp-pt lp-computed">
              <title>{`${p.id ?? i + 1} (computed): N ${p.y.toFixed(3)}, E ${p.x.toFixed(3)}`}</title>
            </circle>
          ) : (
            <rect key={p.row ?? `k${i}`} x={X(p.x) - 4} y={Y(p.y) - 4} width={8} height={8} className={`lp-pt${lines.length ? " lp-known" : ""}`} rx={lines.length ? 0 : 4}>
              <title>{`Point ${p.id ?? (p.row ?? i) + 1}: N ${p.y}, E ${p.x}`}</title>
            </rect>
          ),
        )}
        {labels && <StationNames stations={pts.map((p) => ({ x: X(p.x), y: Y(p.y), name: p.id ?? "" }))} width={W} height={H} />}
        {ah && <line {...ah} className="lp-arrow" markerEnd="url(#lp-head)" />}
        {ah && <text x={ah.x2 + 6} y={ah.y2 + 4} className="lp-text">{times > 1 ? `misclosure ×${times.toLocaleString()}` : "misclosure"}</text>}
        <line x1={pad} x2={pad + bar * k} y1={H - 14} y2={H - 14} className="lp-bar" />
        <text x={pad} y={H - 20} className="lp-text">{bar.toLocaleString()} m</text>
        <text x={W - 16} y={24} className="lp-text" textAnchor="middle">N ↑</text>
      </svg>
      <figcaption className="note">
        {caption ?? <>Not on a map: these points have no tie to the Earth, so they are drawn on the file&apos;s own grid.</>}
      </figcaption>
    </figure>
  );
}
