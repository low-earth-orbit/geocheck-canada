import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";
import { Checker } from "@/components/checker/Checker";

export const metadata: Metadata = pageMeta({
  title: "Coordinate file checker for NAD83, UTM and MTM",
  description:
    "Paste or open a survey coordinate file (CSV, TXT, PNEZD) and plot it on a map. 14 checks find swapped northings and eastings, the wrong UTM or MTM zone, feet read as metres, missing epochs and mixed CGVD28 and CGVD2013 heights. Files stay in your browser.",
  path: "/check/",
});

export default function Page() {
  return <Checker />;
}
