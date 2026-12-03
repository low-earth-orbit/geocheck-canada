import type { CheckInput, Finding } from "../types";

/** R07: a frame name that could mean more than one thing. */
export function r07(input: CheckInput): Finding[] {
  const f = input.label.frame.value;
  if (f === "NAD83 (unspecified)")
    return [{
      rule: "R07",
      severity: "warning",
      message: "The frame says NAD83 without saying which: NAD83 (original, 1986) or NAD83(CSRS). The two can differ by decimetres or more, depending on where you are.",
      suggestion: "Check the job report or the control used. Most GNSS work since the late 1990s is NAD83(CSRS).",
      learn: "/learn/#frame",
    }];
  if (f === "WGS84")
    return [{
      rule: "R07",
      severity: "warning",
      message: "WGS84 is often written for GNSS results that are really in ITRF or NAD83(CSRS). WGS84 and NAD83(CSRS) differ by about 1 to 2 m in Canada.",
      suggestion: "Check the processing report (for example CSRS-PPP output names the frame and epoch).",
      learn: "/learn/#frame",
    }];
  return [];
}
