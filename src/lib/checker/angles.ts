/** Parse a number, accepting a comma as decimal separator only when no dot is present. */
export function toNumber(s: string | undefined): number | undefined {
  if (s == null) return undefined;
  const t = s.trim().replace(/^\+/, "");
  if (!t) return undefined;
  const norm = /^-?\d+,\d+$/.test(t) ? t.replace(",", ".") : t;
  if (!/^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(norm)) return undefined;
  const value = Number(norm);
  return Number.isFinite(value) ? value : undefined;
}

// Degrees, minutes, seconds in the forms survey software writes:
//   45°30'15.123"N   45 30 15.123   N45:30:15.123   -75 27 04.5   45d30m15.1s W   45°30.252'
const DMS = /^\s*([NSEWnsew])?\s*([+-])?\s*(\d{1,3}(?:\.\d+)?)\s*(?:°|d|º|:|\s)\s*(?:(\d{1,2}(?:\.\d+)?)\s*(?:'|′|m|:|\s)?\s*(?:(\d{1,2}(?:\.\d+)?)\s*(?:"|″|''|s)?)?)?\s*([NSEWnsew])?\s*$/;

/** True when the text uses DMS notation rather than a plain number. */
export const looksLikeDms = (s: string) => toNumber(s) === undefined && DMS.test(s) && /[°dº:'′"″\s]|[NSEWnsew]/.test(s.trim());

/** Parse an angle in decimal degrees or DMS. West and south are negative. */
export function toAngle(s: string | undefined): number | undefined {
  if (s == null) return undefined;
  const plain = toNumber(s);
  if (plain !== undefined) return plain;
  const m = s.match(DMS);
  if (!m) return undefined;
  const [, hemiBefore, sign, d, mi, se, hemiAfter] = m;
  if (hemiBefore && hemiAfter) return undefined;
  const deg = Number(d), min = mi ? Number(mi) : 0, sec = se ? Number(se) : 0;
  if (min >= 60 || sec >= 60) return undefined;
  if ((mi?.includes(".") && se) || (d.includes(".") && mi)) return undefined; // only the last part may have decimals
  let v = deg + min / 60 + sec / 3600;
  const hemi = (hemiBefore ?? hemiAfter)?.toUpperCase();
  if (sign === "-" || hemi === "S" || hemi === "W") v = -v;
  if (sign === "-" && (hemi === "S" || hemi === "W")) return undefined; // contradictory
  return v;
}
