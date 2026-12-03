import type { Metadata } from "next";
import { CHECKER_PAGE, pageMeta } from "@/lib/site";
import { Checker } from "@/components/checker/Checker";

export const metadata: Metadata = pageMeta({ ...CHECKER_PAGE, path: "/" });

export default function Page() {
  return <Checker />;
}
