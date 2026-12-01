import type { CheckInput, Finding } from "../types";
import { r01 } from "./r01";
import { r02 } from "./r02";
import { r03 } from "./r03";
import { r04 } from "./r04";
import { r05 } from "./r05";
import { r06 } from "./r06";
import { r07 } from "./r07";
import { r08 } from "./r08";
import { r09 } from "./r09";
import { r10 } from "./r10";
import { r11 } from "./r11";
import { r12 } from "./r12";
import { r13 } from "./r13";
import { r14 } from "./r14";

export const RULES: ((input: CheckInput) => Finding[])[] = [r01, r02, r03, r05, r06, r07, r08, r09, r10, r11, r12, r13, r14];

/** Rule ids, for the report. */
export const RULE_IDS = ["R01", "R02", "R03", "R04", "R05", "R06", "R07", "R08", "R09", "R10", "R11", "R12", "R13", "R14"];

const ORDER = { error: 0, warning: 1, info: 2 } as const;

// A more specific finding explains the same symptom, so the general one is dropped:
// R05 (wrong projection) when the cause is swapped axes, feet or a local grid,
// and R04 (outside Canada) for rows any of these already explain.
const EXPLAINS_R05 = new Set(["R02", "R11", "R12"]);
const EXPLAINS_R04 = new Set(["R01", "R02", "R03", "R05", "R11", "R12"]);

export function runRules(input: CheckInput): Finding[] {
  let all = RULES.flatMap((r) => r(input));
  if (all.some((f) => EXPLAINS_R05.has(f.rule))) all = all.filter((f) => f.rule !== "R05");
  const explained = new Set(all.filter((f) => EXPLAINS_R04.has(f.rule)).flatMap((f) => f.rows ?? []));
  all.push(...r04(input, explained));
  return all.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}
