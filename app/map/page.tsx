import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";
import { MapMode } from "@/components/mapmode/MapMode";

export const metadata: Metadata = pageMeta({
  title: "Map: UTM, MTM and heights for any point in Canada",
  description:
    "Click a point in Canada and read it as a surveyor would: UTM, MTM or provincial grid coordinates, CGVD2013 and ellipsoidal heights, scale factor. Pin, draw, measure and export.",
  path: "/map/",
});

export default function Page() {
  return <MapMode />;
}
