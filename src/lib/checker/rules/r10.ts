import { heightColumn } from "../columns";
import { isGiven } from "../label";
import type { CheckInput, Finding } from "../types";

/** R10: orthometric heights with no vertical datum, or hints of both CGVD28 and CGVD2013. */
export function r10(input: CheckInput): Finding[] {
  const out: Finding[] = [];
  const hc = heightColumn(input.columns);
  const kind = hc !== undefined ? input.columns.find((c) => c.index === hc)!.kind : undefined;
  if (kind === "height-orthometric" && !isGiven(input.label.heightRef))
    out.push({
      rule: "R10",
      severity: "warning",
      column: hc,
      message: "The heights are orthometric, but the vertical datum isn't given. CGVD2013 and CGVD28 heights differ by up to about a metre across Canada.",
      suggestion: "Set the height reference to CGVD2013 or CGVD28.",
      learn: "/#height",
    });
  const text = [...input.dataset.comments, ...(input.dataset.headers ?? [])].join(" ");
  if (/CGVD\s*-?\s*2013/i.test(text) && /CGVD\s*-?\s*28\b/i.test(text))
    out.push({
      rule: "R10",
      severity: "warning",
      message: "The file mentions both CGVD2013 and CGVD28. If heights from both datums are mixed, some will be off by up to about a metre.",
      suggestion: "Make sure every height is in one datum, and set it in the label.",
      learn: "/#height",
    });
  return out;
}
