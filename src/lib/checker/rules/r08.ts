import { isGiven } from "../label";
import type { CheckInput, Finding } from "../types";

const GLOBAL = new Set(["ITRF", "WGS84"]);
const PLATE = new Set(["NAD83(CSRS)", "NATRF2022"]);

/** R08: a frame whose coordinates change with time, and no epoch. */
export function r08(input: CheckInput): Finding[] {
  const f = input.label.frame.value;
  if (!f || isGiven(input.label.epoch)) return [];
  if (GLOBAL.has(f))
    return [{
      rule: "R08",
      severity: "error",
      message: `${f} coordinates drift about 2 cm a year in Canada because the frame doesn't move with the plate. Without an epoch, the position is uncertain by centimetres to decimetres.`,
      suggestion: "Add the epoch (the date the coordinates refer to, such as 2010.0), from the processing report.",
      learn: "/learn/#epoch",
    }];
  if (PLATE.has(f))
    return [{
      rule: "R08",
      severity: "warning",
      message: `${f} moves with the plate, but the ground still shifts a few millimetres a year, more vertically where the land is still rising. Coordinates from different epochs can differ by a few centimetres.`,
      suggestion: "Add the epoch, such as 2010.0 (common for NAD83(CSRS) in Canada) or 1997.0.",
      learn: "/learn/#epoch",
    }];
  return [];
}
