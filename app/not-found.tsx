import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found", robots: { index: false } };

export default function NotFound() {
  return (
    <main className="band">
      <h1>Page not found</h1>
      <p className="lede">There&apos;s nothing at this address. The site has four parts:</p>
      <ul>
        <li><Link href="/">Refresher</Link>: why one point can have three sets of coordinates.</li>
        <li><Link href="/check/">Checker</Link>: plot a coordinate file and check its labels.</li>
        <li><Link href="/map/">Map</Link>: read any point in Canada as a surveyor would.</li>
        <li><Link href="/cogo/">COGO</Link>: inverse and traverse on a real projection, with every reduction shown.</li>
      </ul>
    </main>
  );
}
