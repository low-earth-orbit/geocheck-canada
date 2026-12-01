import type { GeoidGrid } from "@/lib/geo/geoid";
import { guessColumns } from "./columns";
import { extractLabel } from "./label";
import { parseText } from "./parse";
import { toPoints } from "./points";
import { runRules } from "./rules";
import type { ColumnGuess, Dataset, Finding, Label, Point } from "./types";

export type Analysis = { dataset: Dataset; columns: ColumnGuess[]; label: Label };
export type CheckResult = { points: Point[]; findings: Finding[] };

/** Parse a file and pre-fill the label from whatever hints it carries. */
export function analyze(text: string, filename?: string): Analysis {
  const dataset = parseText(text);
  const columns = guessColumns(dataset);
  return { dataset, columns, label: extractLabel(dataset, columns, filename) };
}

/** Plot and check a parsed file against a (possibly edited) label. */
export function check({ dataset, columns, label }: Analysis, opts: { geoid?: GeoidGrid } = {}): CheckResult {
  const points = toPoints(dataset, columns, label);
  return { points, findings: runRules({ dataset, columns, label, points, geoid: opts.geoid }) };
}
