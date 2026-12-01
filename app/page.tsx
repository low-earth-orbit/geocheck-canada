import type { Metadata } from "next";
import { Refresher } from "@/components/Refresher";

export const metadata: Metadata = {
  title: "Geodesy refresher",
  description: "Why one survey monument can have several sets of coordinates: the ellipsoid, the frame, the epoch, the height and the full label.",
};

export default function Page() {
  return <Refresher />;
}
