import type { Metadata } from "next";
import { MapMode } from "@/components/mapmode/MapMode";

export const metadata: Metadata = {
  title: "Map",
  description: "Click a point in Canada and read it as a surveyor would: UTM, MTM or provincial grid coordinates, CGVD2013 and ellipsoidal heights, scale factor. Pin, draw, measure and export.",
};

export default function Page() {
  return <MapMode />;
}
