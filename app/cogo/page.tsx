import type { Metadata } from "next";
import { Cogo } from "@/components/cogo/Cogo";

export const metadata: Metadata = {
  title: "COGO check",
  description: "Inverse and traverse on a real Canadian projection: ground, ellipsoid and grid distances, convergence, t − T, misclosure, compass rule and area, with every step shown.",
};

export default function Page() {
  return <Cogo />;
}
