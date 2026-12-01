import type { Dataset } from "./types";

const COMMENT = /^\s*(#|\/\/|;)/;

/** Parse a number, accepting a comma as decimal separator only when no dot is present. */
export function toNumber(s: string | undefined): number | undefined {
  if (s == null) return undefined;
  const t = s.trim().replace(/^\+/, "");
  if (!t) return undefined;
  const norm = /^-?\d+,\d+$/.test(t) ? t.replace(",", ".") : t;
  if (!/^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(norm)) return undefined;
  return Number(norm);
}

function splitQuoted(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"' && !cur.trim()) q = true; // a quote opens a field only at its start, so 12'34.5" stays as is
    else if (c === delim) { out.push(cur.trim()); cur = ""; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

export function splitLine(line: string, delim: string): string[] {
  if (delim === " ") return line.trim().split(/\s+/);
  return splitQuoted(line, delim);
}

/** Pick the delimiter that gives the most consistent column count (>1) across lines. */
export function detectDelimiter(lines: string[]): string {
  const sample = lines.slice(0, 50);
  let best = " ", bestScore = -1;
  for (const d of [",", "\t", ";", "|", " "]) {
    const counts = sample.map((l) => splitLine(l, d).length);
    const first = counts[0] ?? 0;
    if (first < 2) continue;
    const same = counts.filter((c) => c === first).length / counts.length;
    // Cells that are clean numbers or plain words; "1;45" under a comma split is neither.
    const cells = sample.flatMap((l) => splitLine(l, d));
    const clean = cells.filter((c) => toNumber(c) !== undefined || /^[^\d,;|\t]*$|^[A-Za-z]/.test(c)).length / cells.length;
    const score = same * 10 + clean * 5 + Math.min(first, 10) * 0.1 - (d === " " ? 0.5 : 0);
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

/** A first row is a header when it has a non-numeric cell where later rows are numeric. */
function looksLikeHeader(first: string[], rest: string[][]): boolean {
  if (!rest.length) return first.every((c) => toNumber(c) === undefined);
  return first.some((c, i) => toNumber(c) === undefined && rest.slice(0, 10).some((r) => toNumber(r[i]) !== undefined));
}

export function parseText(text: string): Dataset {
  const raw = text.replace(/^﻿/, "").split(/\r\n|\r|\n/);
  const comments: string[] = [];
  const data: { line: string; n: number }[] = [];
  raw.forEach((line, i) => {
    if (!line.trim()) return;
    if (COMMENT.test(line)) comments.push(line.replace(COMMENT, "").trim());
    else data.push({ line, n: i + 1 });
  });
  const delimiter = detectDelimiter(data.map((d) => d.line));
  const rows = data.map((d) => splitLine(d.line, delimiter));
  const lines = data.map((d) => d.n);
  let headers: string[] | null = null;
  if (rows.length && looksLikeHeader(rows[0], rows.slice(1))) {
    headers = rows.shift()!;
    lines.shift();
  }
  return { delimiter, headers, rows, comments, lines };
}
