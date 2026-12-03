import { isGiven, LABEL_NAMES, requiredParts } from "../label";
import type { CheckInput, Finding } from "../types";

// Epoch and height reference have their own rules (R08, R09, R10) that say why they matter.
const OWN_RULE = new Set(["epoch", "heightRef"]);

/** R06: label still incomplete after the surveyor's review. */
export function r06(input: CheckInput): Finding[] {
  const missing = requiredParts(input.label, input.columns).filter((k) => !OWN_RULE.has(k) && !isGiven(input.label[k]));
  if (!missing.length) return [];
  const names = missing.map((k) => LABEL_NAMES[k].toLowerCase());
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  return [{
    rule: "R06",
    severity: "warning",
    message: `The label is missing the ${list}. ${
      missing.some((k) => k === "frame" || k === "projection")
        ? `Without ${missing.length > 1 ? "them" : "it"}, the same numbers can mean positions metres or even kilometres apart.`
        : "NAD83(CSRS) versions differ by up to a few centimetres, which matters for precise work."
    }`,
    suggestion: "Find these in the job report or ask whoever produced the file, then fill them in above.",
    learn: "/learn/#recipe",
  }];
}
