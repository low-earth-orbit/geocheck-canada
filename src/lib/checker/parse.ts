import { toAngle, toNumber } from "./angles";
export { toNumber } from "./angles";
import type { Dataset } from "./types";

export const COMMENT_PREFIX = /^\s*(#|\/\/|;)/;

const withoutEnding = (line: string) => line.replace(/[\r\n]+$/, "");

/** A quoted field can span physical lines. Quotes in a DMS value are seconds marks. */
function readRow(lines: string[], start: number, delim: string) {
  const cells: string[] = [];
  let value = "", quoted = false, closed = false;
  let end = start;
  for (; end < lines.length; end++) {
    const line = withoutEnding(lines[end]);
    if (delim === " ") return { cells: line.trim().split(/\s+/), end };
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quoted) {
        if (c !== '"') value += c;
        else if (line[i + 1] === '"') { value += '"'; i++; }
        else { quoted = false; closed = true; }
      } else if (c === delim) {
        cells.push(closed ? value : value.trim());
        value = "";
        closed = false;
      } else if (c === '"' && !closed && !value.trim()) {
        value = "";
        quoted = true;
      } else if (!closed || c.trim()) {
        value += c;
      }
    }
    if (!quoted || end + 1 === lines.length) break;
    value += lines[end].slice(line.length) || "\n";
  }
  cells.push(closed ? value : value.trim());
  return { cells, end };
}

export function splitLine(line: string, delim: string): string[] {
  return readRow([line], 0, delim).cells;
}

/** A leading semicolon can also mean an empty point ID before a coordinate pair. */
function isComment(line: string, delimiter: string): boolean {
  if (!COMMENT_PREFIX.test(line)) return false;
  if (delimiter !== ";" || !line.trimStart().startsWith(";")) return true;
  const cells = splitLine(line, ";");
  return cells.length < 3 || !cells.slice(1).some((c) => toAngle(c) !== undefined);
}

/** Pick the delimiter with the most consistent column count across complete records. */
export function detectDelimiter(lines: string[]): string {
  let best = " ", bestScore = -1;
  for (const d of [",", "\t", ";", "|", " "]) {
    const sample: string[][] = [];
    for (let i = 0; i < lines.length && sample.length < 50; i++) {
      if (!lines[i].trim() || isComment(lines[i], d)) continue;
      const { cells, end } = readRow(lines, i, d);
      sample.push(cells);
      i = end;
    }
    const first = sample[0]?.length ?? 0;
    if (first < 2) continue;
    const same = sample.filter((row) => row.length === first).length / sample.length;
    // Cells that are clean numbers or plain words; "1;45" under a comma split is neither.
    const cells = sample.flat();
    const clean = cells.filter((c) => toNumber(c) !== undefined || /^[^\d,;|\t]*$|^[A-Za-z]/.test(c)).length / cells.length;
    const score = same * 10 + clean * 5 + Math.min(first, 10) * 0.1 - (d === " " ? 0.5 : 0);
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

/** A first row is a header when it has a non-numeric cell where later rows are numeric. */
function looksLikeHeader(first: string[], rest: string[][]): boolean {
  const values = first.map(toAngle);
  if (!rest.length) return values.every((v) => v === undefined);
  if (values.filter((v) => v !== undefined).length >= 2) return false;
  return first.some((c, i) => c.trim() && values[i] === undefined && rest.some((r) => toAngle(r[i]) !== undefined));
}

export function parseText(text: string): Dataset {
  const physical = text.replace(/^\uFEFF/, "").match(/[^\r\n]*(?:\r\n|\r|\n|$)/g) ?? [];
  const delimiter = detectDelimiter(physical);
  const comments: string[] = [], commentLines: number[] = [];
  const rows: string[][] = [], rawRows: string[] = [], lines: number[] = [];
  for (let i = 0; i < physical.length; i++) {
    if (!physical[i].trim()) continue;
    if (isComment(physical[i], delimiter)) {
      comments.push(physical[i].replace(COMMENT_PREFIX, "").trim());
      commentLines.push(i + 1);
      continue;
    }
    const { cells, end } = readRow(physical, i, delimiter);
    rows.push(cells);
    lines.push(i + 1);
    rawRows.push(withoutEnding(i === end ? physical[i] : physical.slice(i, end + 1).join("")));
    i = end;
  }
  let headers: string[] | null = null;
  if (rows.length && looksLikeHeader(rows[0], rows.slice(1, 11))) {
    headers = rows.shift()!;
    rawRows.shift();
    lines.shift();
  }
  return { delimiter, headers, rows, rawRows, comments, commentLines, lines };
}
