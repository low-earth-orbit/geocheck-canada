import type { ReactNode } from "react";
import type { epoch, frame, height, shape } from "@/lib/refresher/figures";

const pts = (p: [number, number][]) => p.map((q) => q.join(",")).join(" ");
const red = { fill: "var(--red)" } as const;

function Svg({ label, children }: { label: string; children: ReactNode }) {
  return (
    <svg viewBox="0 0 360 300" role="img" aria-label={label}>
      {children}
    </svg>
  );
}

export function ShapeFigure({ g }: { g: ReturnType<typeof shape> }) {
  const { cx, cy, a, b } = g;
  return (
    <Svg label="Sphere and ellipsoid">
      <circle cx={cx} cy={cy} r={a} fill="none" stroke="var(--mute)" strokeDasharray="4 4" />
      <ellipse cx={cx} cy={cy} rx={a} ry={b} fill="var(--blueT)" stroke="var(--blue)" strokeWidth={1.5} />
      <line x1={cx} y1={cy} x2={cx + a} y2={cy} stroke="var(--red)" strokeWidth={2} />
      <line x1={cx} y1={cy} x2={cx} y2={cy - b} stroke="var(--red)" strokeWidth={2} />
      <circle cx={cx} cy={cy} r={3} fill="var(--ink)" />
      <text x={cx + a / 2} y={cy + 20} textAnchor="middle">a, equator</text>
      <text x={cx + 8} y={cy - b / 2}>b, pole</text>
      <text x={cx} y={292} textAnchor="middle" className="m">Dashed circle: a perfect sphere</text>
    </Svg>
  );
}

export function FrameFigure({ g }: { g: ReturnType<typeof frame> }) {
  const { cx, cy, a, b, mx, my, tx, ty } = g;
  return (
    <Svg label="Frame origin offset">
      <ellipse cx={cx} cy={cy} rx={a} ry={b} fill="var(--blueT)" stroke="var(--blue)" strokeWidth={1} />
      <ellipse cx={tx} cy={ty} rx={a} ry={b} fill="none" stroke="var(--red)" strokeWidth={1.2} strokeDasharray="6 4" />
      {g.lat.map((l, i) => (
        <line key={i} x1={tx - l.w} y1={l.y} x2={tx + l.w} y2={l.y} stroke="var(--red)" strokeWidth={0.6} strokeDasharray="3 3" />
      ))}
      <line x1={tx} y1={ty} x2={mx} y2={my} stroke="var(--ink)" strokeWidth={1.2} />
      <circle cx={cx} cy={cy} r={4} fill="var(--ink)" />
      <text x={cx - 8} y={cy - 10} textAnchor="end">Centre of mass</text>
      <path d={`M${tx - 6} ${ty}h12M${tx} ${ty - 6}v12`} stroke="var(--red)" strokeWidth={2} />
      {g.showOrigin && <text x={tx + 8} y={ty + 20} style={red}>NAD83 origin</text>}
      <polygon points={`${mx},${my - 9} ${mx - 7},${my + 4} ${mx + 7},${my + 4}`} fill="var(--ink)" />
      <text x={mx + 10} y={my - 8}>Monument</text>
      <text x={180} y={292} textAnchor="middle" className="m">Blue: the Earth. Red dashed: the frame.</text>
    </Svg>
  );
}

export function EpochFigure({ g, year }: { g: ReturnType<typeof epoch>; year: number }) {
  const { cx, cy, nad83: D, itrf: I } = g;
  return (
    <Svg label="Coordinates of one monument in three frames over time">
      {g.vlines.map((l, i) => (
        <line key={"v" + i} x1={l.x} y1={22} x2={l.x} y2={250} stroke="var(--rule)" strokeWidth={l.w} />
      ))}
      {g.hlines.map((l, i) => (
        <line key={"h" + i} x1={54} y1={l.y} x2={306} y2={l.y} stroke="var(--rule)" strokeWidth={l.w} />
      ))}
      <line x1={D[0]} y1={D[1]} x2={cx} y2={cy} stroke="var(--mute)" strokeDasharray="3 3" />
      {year > 1997 && <polyline points={pts(g.trail)} fill="none" stroke="var(--red)" strokeWidth={1.5} opacity={0.6} />}
      <rect x={cx - 5} y={cy - 5} width={10} height={10} fill="var(--blue)" />
      <text x={cx + 10} y={cy - 14} style={{ fill: "var(--blue)" }}>NATRF2022</text>
      <circle cx={D[0]} cy={D[1]} r={5} fill="var(--ink)" />
      <text x={D[0] - 10} y={D[1] + 4} textAnchor="end">NAD83(CSRS)</text>
      <circle cx={I[0]} cy={I[1]} r={5} fill="var(--red)" />
      <text x={I[0]} y={I[1] + 24} textAnchor="middle" style={red}>ITRF2020</text>
      <line x1={54} y1={278} x2={114} y2={278} stroke="var(--ink)" strokeWidth={2} />
      <text x={120} y={282}>1 m</text>
      <text x={352} y={282} textAnchor="end" className="m">One monument, three coordinates</text>
    </Svg>
  );
}

export function HeightFigure({ g }: { g: ReturnType<typeof height> }) {
  const { px, y0, yN, yh } = g;
  return (
    <Svg label="Ellipsoid, geoid and ground in cross-section">
      <polygon points={`${pts(g.sea)} ${g.seaEndX},300 20,300`} fill="var(--blueT)" />
      <polygon points={`${pts(g.terrain)} 340,300 20,300`} fill="var(--land)" />
      <line x1={20} y1={y0} x2={340} y2={y0} stroke="var(--ink)" strokeWidth={1} />
      <polyline points={pts(g.geoid)} fill="none" stroke="var(--red)" strokeWidth={1.5} strokeDasharray="5 3" />
      <text x={24} y={y0 - 8}>Ellipsoid, h = 0</text>
      <text x={24} y={g.yN0 + 18} style={red}>Geoid, about sea level</text>
      <line x1={px - 10} y1={y0} x2={px - 10} y2={yN} stroke="var(--red)" strokeWidth={3} />
      <line x1={px} y1={yN} x2={px} y2={yh} stroke="var(--blue)" strokeWidth={3} />
      <line x1={px + 10} y1={y0} x2={px + 10} y2={yh} stroke="var(--ink)" strokeWidth={3} />
      <circle cx={px} cy={yh} r={5} fill="var(--bg)" stroke="var(--ink)" strokeWidth={2} />
      <text x={352} y={22} textAnchor="end" className="m">Vertical scale exaggerated</text>
    </Svg>
  );
}
