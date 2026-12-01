// Angles and bearings as surveyors type them. The format is set once in the label, because
// "45.3" is 45°30′ in DDD.MMSS and 45°18′ in decimal degrees; every value is echoed as d°m′s″.
import { toAngle } from "@/lib/checker/angles";

export type AngleFormat = "dddmmss" | "dms" | "decimal" | "quadrant";

export const ANGLE_FORMATS: { id: AngleFormat; text: string; example: string }[] = [
  { id: "dddmmss", text: "DDD.MMSS (calculator style)", example: "45.3015 = 45°30′15″" },
  { id: "dms", text: "Degrees, minutes, seconds", example: "45°30′15″ or 45 30 15" },
  { id: "decimal", text: "Decimal degrees", example: "45.504167" },
  { id: "quadrant", text: "Quadrant bearing", example: "N 45 30 15 E or N45.3015E" },
];

export type Parsed = { ok: true; deg: number } | { ok: false; error: string };
const fail = (error: string): Parsed => ({ ok: false, error });

/** DDD.MMSS: digits after the point are minutes (2), seconds (2), then decimals of a second. */
export function parsePacked(text: string): Parsed {
  const m = text.trim().match(/^(\d{1,3})(?:\.(\d*))?$/);
  if (!m) return fail("Use DDD.MMSS, for example 45.3015 for 45°30′15″.");
  const d = Number(m[1]);
  const f = (m[2] ?? "").padEnd(4, "0");
  const mi = Number(f.slice(0, 2)), s = Number(`${f.slice(2, 4)}.${f.slice(4) || "0"}`);
  if (mi >= 60) return fail(`${f.slice(0, 2)} minutes: DDD.MMSS needs minutes under 60.`);
  if (s >= 60) return fail(`${f.slice(2, 4)} seconds: DDD.MMSS needs seconds under 60.`);
  return { ok: true, deg: d + mi / 60 + s / 3600 };
}

/** Degrees in d°m′s″ notation (symbols, spaces, colons or hyphens); a bare number is decimal degrees. */
export function parseDms(text: string): Parsed {
  const t = text.trim().replace(/^(\d{1,3})-(\d{1,2})-(\d{1,2}(?:\.\d+)?)$/, "$1 $2 $3");
  if (/[NSEW]/.test(t)) return fail("Letters belong in quadrant bearings; choose that format in the label.");
  const v = toAngle(t);
  if (v === undefined || v < 0) return fail("Use degrees, minutes and seconds, for example 45°30′15″ or 45 30 15.");
  return { ok: true, deg: v };
}

export function parseDecimal(text: string): Parsed {
  const t = text.trim();
  if (!/^\d+(?:\.\d+)?$/.test(t)) return fail("Use decimal degrees, for example 45.504167.");
  return { ok: true, deg: Number(t) };
}

/** N 45°30′15″ E, N45.3015E (DDD.MMSS inside), S 12 05 W… Returns an azimuth 0–360. */
export function parseQuadrant(text: string): Parsed {
  const m = text.trim().match(/^([NSns])\s*(.+?)\s*([EWew])$/);
  if (!m) return fail("Use a quadrant bearing, for example N 45 30 15 E or N45.3015E.");
  const [ns, inner, ew] = [m[1].toUpperCase(), m[2], m[3].toUpperCase()];
  const a = /[°'′"″\s:dms-]/.test(inner.replace(/^\d+\.\d+$/, "")) ? parseDms(inner) : parsePacked(inner);
  if (!a.ok) return a;
  if (a.deg > 90) return fail("A quadrant bearing is 90° or less from north or south.");
  const deg = ns === "N" ? (ew === "E" ? a.deg : 360 - a.deg) : ew === "E" ? 180 - a.deg : 180 + a.deg;
  return { ok: true, deg: deg % 360 };
}

/** An angle in the label's format, as a positive number of degrees. */
export function parseAngle(text: string, format: AngleFormat): Parsed {
  if (!text.trim()) return fail("Enter an angle.");
  switch (format) {
    case "dddmmss": return parsePacked(text);
    case "dms": return parseDms(text);
    case "decimal": return parseDecimal(text);
    case "quadrant": return parseQuadrant(text);
  }
}

/** A bearing or azimuth, 0 to under 360. */
export function parseBearing(text: string, format: AngleFormat): Parsed {
  const p = parseAngle(text, format);
  if (p.ok && p.deg >= 360) return fail("A bearing is under 360°.");
  return p;
}

/** An angle right (clockwise from backsight to foresight), 0 to under 360. Quadrant notation doesn't apply. */
export function parseAngleRight(text: string, format: AngleFormat): Parsed {
  const p = parseAngle(text, format === "quadrant" ? "dddmmss" : format);
  if (p.ok && p.deg >= 360) return fail("An angle right is under 360°.");
  return p;
}

/** A deflection angle: R or L before or after it (or a minus sign for left). Right is positive. */
export function parseDeflection(text: string, format: AngleFormat): Parsed {
  let t = text.trim();
  let sign = 0;
  const before = t.match(/^([LRlr])\s*(\d.*)$/), after = t.match(/^(.*?\d.*?)\s*([LRlr])$/);
  if (before || after) {
    sign = (before ? before[1] : after![2]).toUpperCase() === "R" ? 1 : -1;
    t = before ? before[2] : after![1];
  } else if (t.startsWith("-")) { sign = -1; t = t.slice(1); }
  else if (t.startsWith("+")) { sign = 1; t = t.slice(1); }
  if (!sign) return fail("Say which way: R or L, for example 12.3015 R.");
  const p = parseAngle(t, format === "quadrant" ? "dddmmss" : format);
  if (!p.ok) return p;
  if (p.deg >= 180) return fail("A deflection is under 180°.");
  return { ok: true, deg: sign * p.deg };
}

/** Degrees as d°mm′ss″, with tenths of a second only when the value has them. */
export function dms(deg: number, dp?: number): string {
  const neg = deg < 0;
  const v = Math.abs(deg);
  const places = dp ?? (Math.abs(v * 3600 - Math.round(v * 3600)) > 0.005 ? 1 : 0);
  const scale = 10 ** places;
  let s = Math.round(v * 3600 * scale) / scale;
  const d = Math.floor(s / 3600);
  s -= d * 3600;
  const m = Math.floor(s / 60 + 1e-9);
  s -= m * 60;
  const sec = s.toFixed(places).padStart(places ? places + 3 : 2, "0");
  return `${neg ? "−" : ""}${d}°${String(m).padStart(2, "0")}′${sec}″`;
}

/** An azimuth 0–360 as a quadrant bearing, N 45°30′15″ E. */
export function quadrant(az: number, dp?: number): string {
  const a = ((az % 360) + 360) % 360;
  if (a <= 90) return `N ${dms(a, dp)} E`;
  if (a < 180) return `S ${dms(180 - a, dp)} E`;
  if (a <= 270) return `S ${dms(a - 180, dp)} W`;
  return `N ${dms(360 - a, dp)} W`;
}

/** Seconds of arc, signed, for small corrections: +4.77″. */
export function seconds(sec: number, dp = 2): string {
  return `${sec < 0 ? "−" : "+"}${Math.abs(sec).toFixed(dp)}″`;
}

export const norm360 = (d: number) => ((d % 360) + 360) % 360;
/** Difference of two directions in -180..180. */
export const diff180 = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;
