import { inCanadaBox } from "@/lib/geo/crs";
import type { CheckInput, Finding } from "../types";
import { fmtRows } from "./util";

/** R04: plotted points that fall outside Canada, except rows another finding already explains. */
export function r04(input: CheckInput, explained: Set<number> = new Set()): Finding[] {
  const rows = input.points.flatMap((p) =>
    p.lonLat && !inCanadaBox(p.lonLat[0], p.lonLat[1]) && !explained.has(p.row) ? [p.row] : [],
  );
  if (!rows.length) return [];
  const all = rows.length === input.points.filter((p) => p.lonLat).length; // nothing else explains any of them
  return [{
    rule: "R04",
    severity: "warning",
    message: `${all ? "Every plotted point falls" : `${rows.length} point${rows.length > 1 ? "s fall" : " falls"}`} outside Canada (${fmtRows(rows, input)}).`,
    rows,
    suggestion: all
      ? "Check the label: the projection, zone or units may be wrong. If the job really is outside Canada, ignore this."
      : "Check these rows for typing errors, such as a dropped or extra digit.",
  }];
}
