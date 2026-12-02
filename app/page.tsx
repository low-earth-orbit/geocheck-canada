import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";
import { Refresher } from "@/components/Refresher";

export const metadata: Metadata = pageMeta({
  title: "GeoCheck Canada: geodesy refresher and coordinate tools for surveyors",
  description:
    "Why one survey monument can have several sets of coordinates: the ellipsoid, the frame (NAD83(CSRS), ITRF), the epoch, the height (CGVD2013, CGVD28, ellipsoidal) and the full label. With a free coordinate file checker, map and COGO for Canada.",
  path: "/",
});

export default function Page() {
  return <Refresher />;
}
