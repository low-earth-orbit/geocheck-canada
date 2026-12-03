import type { Metadata } from "next";
import { CHECKER_PAGE, pageMeta } from "@/lib/site";
import { Checker } from "@/components/checker/Checker";

export const metadata: Metadata = pageMeta({ ...CHECKER_PAGE, path: "/" });

// The refresher used to live here, and outside links still point at its steps (/#height). GitHub Pages can't
// redirect on a hash, so the page does it before anything draws, and again if such a hash is typed while on /.
// The script runs only when / is the first page loaded; the listener checks the path, since it outlives the page.
const STEPS = ["shape", "frame", "epoch", "height", "recipe"];
const FORWARD = `(function(){function f(){var s=location.hash.slice(1);if(location.pathname==="/"&&${JSON.stringify(STEPS)}.indexOf(s)>=0)location.replace("/learn/#"+s)}f();addEventListener("hashchange",f)})()`;

export default function Page() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: FORWARD }} />
      <Checker />
    </>
  );
}
