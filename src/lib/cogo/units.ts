// Distance units for COGO. The foot is always named: the international foot (0.3048 m) and the
// US survey foot (1200/3937 m) differ by 2 parts per million. A Gunter's chain is 66 international
// feet (20.1168 m) and 100 links.

export type CoordUnit = "m" | "ft" | "usft";
export type DistUnit = CoordUnit | "ch";

export const TO_M: Record<DistUnit, number> = { m: 1, ft: 0.3048, usft: 1200 / 3937, ch: 66 * 0.3048 };

export const UNIT_TEXT: Record<DistUnit, string> = {
  m: "metres",
  ft: "international feet (0.3048 m)",
  usft: "US survey feet (1200/3937 m)",
  ch: "chains and links (1 ch = 66 ft = 100 lk)",
};
export const UNIT_SHORT: Record<DistUnit, string> = { m: "m", ft: "ft", usft: "US ft", ch: "ch" };

/** The checker's names for coordinate units. */
export const CHECKER_UNIT: Record<CoordUnit, string> = { m: "m", ft: "ft", usft: "US survey ft" };

export type ParsedLength = { ok: true; m: number; value: number } | { ok: false; error: string };

/** A length in the given unit, returned in metres. Chains: 20.50, 20 ch 50 lk, 20ch50lk or 50 lk. */
export function parseLength(text: string, unit: DistUnit): ParsedLength {
  const t = text.trim();
  if (!t) return { ok: false, error: "Enter a distance." };
  let value: number;
  if (unit === "ch") {
    const NUM = String.raw`(\d+(?:\.\d+)?)`;
    let ch = 0, lk = 0, m: RegExpMatchArray | null;
    if ((m = t.match(new RegExp(`^${NUM}\\s*(?:ch)?$`, "i")))) ch = Number(m[1]);
    else if ((m = t.match(new RegExp(`^${NUM}\\s*lk$`, "i")))) lk = Number(m[1]);
    else if ((m = t.match(new RegExp(`^(\\d+)\\s*ch\\s*${NUM}\\s*(?:lk)?$`, "i")))) { ch = Number(m[1]); lk = Number(m[2]); }
    else return { ok: false, error: "Use chains, for example 20.50 or 20 ch 50 lk." };
    if (lk >= 100) return { ok: false, error: "A chain has 100 links: links must be under 100." };
    value = ch + lk / 100;
  } else {
    if (!/^\d+(?:\.\d+)?$/.test(t)) return { ok: false, error: "Use a positive number, for example 820.017." };
    value = Number(t);
  }
  const metres = value * TO_M[unit];
  return Number.isFinite(metres) ? { ok: true, value, m: metres } : { ok: false, error: "This distance is too large." };
}

/** A coordinate or height in the label's unit (may be negative). */
export function parseCoord(text: string): number | undefined {
  const t = text.trim();
  const value = Number(t);
  return Number.isFinite(value) && /^[-+]?\d+(?:\.\d+)?$/.test(t) ? value : undefined;
}

/** A length in metres shown in a unit, with chains as ch and lk. */
export function showLength(m: number, unit: DistUnit, dp = 3): string {
  const v = m / TO_M[unit];
  if (unit === "ch") {
    const digits = Math.max(dp - 2, 1);
    const ch = Math.floor(Math.abs(v));
    const links = Number(((Math.abs(v) - ch) * 100).toFixed(digits));
    const carry = links === 100;
    return `${v < 0 ? "-" : ""}${ch + Number(carry)} ch ${(carry ? 0 : links).toFixed(digits)} lk`;
  }
  return `${v.toFixed(dp)} ${UNIT_SHORT[unit]}`;
}

/** Feet that don't match between coordinates and distances: worth a warning before computing. */
export function footMismatch(coord: CoordUnit, dist: DistUnit): string | undefined {
  const distFoot = dist === "ch" ? "ft" : dist;
  if (coord === "m" || distFoot === "m" || coord === distFoot) return undefined;
  const name = (u: string) => (u === "ft" ? "international feet" : "US survey feet");
  return `Coordinates are in ${name(coord)} but distances are in ${dist === "ch" ? "chains (66 international feet)" : name(distFoot)}. The two feet differ by 2 parts per million, so check the label before trusting the result.`;
}
