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
  const { cx, cy, box, nad83: D, itrf: I, natrf: N } = g;
  const moved = year !== 2020;
  return (
    <Svg label="Coordinates of one monument in three frames over time">
      {g.vlines.map((l, i) => (
        <line key={"v" + i} x1={l.x} y1={box.y0} x2={l.x} y2={box.y1} stroke="var(--rule)" strokeWidth={l.w} />
      ))}
      {g.hlines.map((l, i) => (
        <line key={"h" + i} x1={box.x0} y1={l.y} x2={box.x1} y2={l.y} stroke="var(--rule)" strokeWidth={l.w} />
      ))}
      <text x={cx} y={box.y0 - 6} textAnchor="middle" className="m">North</text>
      <text x={box.x1 + 4} y={cy + 4} className="m">East</text>
      <line x1={D[0]} y1={D[1]} x2={N[0]} y2={N[1]} stroke="var(--mute)" strokeDasharray="3 3" />
      {moved && <polyline points={pts(g.trail)} fill="none" stroke="var(--red)" strokeWidth={1.5} opacity={0.6} />}
      {moved && <polyline points={pts(g.plateTrail)} fill="none" stroke="var(--blue)" strokeWidth={1.5} opacity={0.6} />}
      <rect x={N[0] - 5} y={N[1] - 5} width={10} height={10} fill="var(--blue)" />
      {/* Plate-fixed labels stay at their trails' anchors, so only the markers move. */}
      <text x={cx + 10} y={cy - 12} style={{ fill: "var(--blue)" }}>NATRF2022</text>
      {g.nad83Trail.length > 1 && <polyline points={pts(g.nad83Trail)} fill="none" stroke="var(--ink)" strokeWidth={1.5} opacity={0.6} />}
      <circle cx={D[0]} cy={D[1]} r={5} fill="var(--ink)" />
      <text x={g.nad83Ref[0] - 10} y={g.nad83Ref[1] + 4} textAnchor="end">NAD83(CSRS)</text>
      <circle cx={I[0]} cy={I[1]} r={5} fill="var(--red)" />
      <text x={I[0]} y={I[1] + 24} textAnchor="middle" style={red}>ITRF2020</text>
      <line x1={box.x0} y1={box.y1 + 30} x2={box.x0 + g.metre} y2={box.y1 + 30} stroke="var(--ink)" strokeWidth={2} />
      <text x={box.x0 + g.metre + 6} y={box.y1 + 34}>1 m</text>
      <text x={180} y={292} textAnchor="middle" className="m">One monument, three coordinates</text>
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
      {/* The label sits at whichever end the point and its bars are not, so they never cross it. */}
      {px > 140 ? <text x={24} y={y0 - 8}>Ellipsoid, h = 0</text> : <text x={336} y={y0 - 8} textAnchor="end">Ellipsoid, h = 0</text>}
      <text x={24} y={g.yN0 + 18} style={red}>Geoid, about sea level</text>
      <line x1={px - 10} y1={y0} x2={px - 10} y2={yN} stroke="var(--red)" strokeWidth={3} />
      <line x1={px} y1={yN} x2={px} y2={yh} stroke="var(--blue)" strokeWidth={3} />
      <line x1={px + 10} y1={y0} x2={px + 10} y2={yh} stroke="var(--ink)" strokeWidth={3} />
      <circle cx={px} cy={yh} r={5} fill="var(--bg)" stroke="var(--ink)" strokeWidth={2} />
      {/* Each bar named in the readout's colour: N left of its red bar, H just under the point, h right of its bar.
          A bar too short to label goes unnamed; if H's label would land on N's, it moves right of the bars. */}
      {Math.abs(yN - y0) >= 12 && <text x={px - 16} y={(y0 + yN) / 2 + 4} textAnchor="end" style={red}>N</text>}
      {Math.abs(yN - y0) >= 12 && Math.abs(yh + 14 - ((y0 + yN) / 2 + 4)) < 20
        ? <text x={px + 16} y={yh + 14} style={{ fill: "var(--blue)" }}>H</text>
        : <text x={px - 14} y={yh + 14} textAnchor="end" style={{ fill: "var(--blue)" }}>H</text>}
      {Math.abs(yh - y0) >= 12 && <text x={px + 16} y={(y0 + yh) / 2 + 4}>h</text>}
      <text x={352} y={22} textAnchor="end" className="m">Vertical scale exaggerated</text>
    </Svg>
  );
}
