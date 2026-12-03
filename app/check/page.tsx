import type { Metadata } from "next";
import { CHECKER_PAGE, pageMeta } from "@/lib/site";
import { Checker } from "@/components/checker/Checker";

// The checker's old address, kept for bookmarks and outside links. The home page is the same tool, and the
// canonical link points search engines there.
export const metadata: Metadata = pageMeta({ ...CHECKER_PAGE, path: "/" });

export default function Page() {
  return <Checker />;
}
