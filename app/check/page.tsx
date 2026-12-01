import type { Metadata } from "next";
import { Checker } from "@/components/checker/Checker";

export const metadata: Metadata = {
  title: "Coordinate file checker",
  description: "Plot a survey coordinate file and check its labels: frame, epoch, projection, heights and units.",
};

export default function Page() {
  return <Checker />;
}
