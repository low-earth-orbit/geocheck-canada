import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";
import { Refresher } from "@/components/Refresher";

export const metadata: Metadata = pageMeta({
  title: "Geodesy refresher: why one point can have three sets of coordinates",
  description:
    "Why one survey monument can have three sets of coordinates: the ellipsoid, the frame (NAD83(CSRS), ITRF), the epoch, the height (CGVD2013, CGVD28, ellipsoidal) and the full label. A five-step interactive explainer for surveyors in Canada.",
  path: "/learn/",
});

export default function Page() {
  return <Refresher />;
}
