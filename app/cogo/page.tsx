import type { Metadata } from "next";
import { pageMeta } from "@/lib/site";
import { Cogo } from "@/components/cogo/Cogo";

export const metadata: Metadata = pageMeta({
  title: "COGO check: inverse and traverse on a Canadian projection",
  description:
    "Inverse and traverse on a real Canadian projection: ground, ellipsoid and grid distances, convergence, t − T, misclosure, compass rule and area, with every step shown.",
  path: "/cogo/",
});

export default function Page() {
  return <Cogo />;
}
