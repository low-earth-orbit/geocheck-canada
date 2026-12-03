import { heightColumn } from "../columns";
import { isGiven } from "../label";
import type { CheckInput, Finding } from "../types";

/** R09: a height column whose kind (h or H) is unknown, or contradicts the label. */
export function r09(input: CheckInput): Finding[] {
  const hc = heightColumn(input.columns);
  if (hc === undefined) return [];
  const kind = input.columns.find((c) => c.index === hc)!.kind;
  const ref = input.label.heightRef;
  const base = { rule: "R09", severity: "warning" as const, column: hc, learn: "/learn/#height" };
  if (kind === "height-unknown" && !isGiven(ref))
    return [{
      ...base,
      message: "There is a height column, but nothing says whether it holds ellipsoidal heights (h, straight from GNSS) or orthometric heights (H, above the geoid). In Canada the two can differ by tens of metres.",
      suggestion: "Set the height reference in the label: ellipsoidal, or the vertical datum (CGVD2013 or CGVD28).",
    }];
  // With both h and H columns, the height reference describes H, so there's nothing to contradict.
  const hasH = input.columns.some((c) => c.kind === "height-orthometric");
  if (kind === "height-ellipsoidal" && !hasH && ref.value && ref.value !== "ellipsoidal")
    return [{
      ...base,
      message: `The column header says ellipsoidal height, but the label says ${ref.value}, which is an orthometric datum.`,
      suggestion: "Check which is right. If the heights came straight from GNSS, they are probably ellipsoidal.",
    }];
  if (hasH && ref.value === "ellipsoidal")
    return [{
      ...base,
      column: input.columns.find((c) => c.kind === "height-orthometric")!.index,
      message: "The column header says orthometric height, but the label says ellipsoidal.",
      suggestion: "Check which is right. Orthometric heights need a vertical datum, such as CGVD2013.",
    }];
  return [];
}
