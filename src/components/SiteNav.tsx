"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", text: "Refresher" },
  { href: "/check/", text: "Checker" },
  { href: "/map/", text: "Map" },
  { href: "/cogo/", text: "COGO" },
];

export function SiteNav() {
  const path = usePathname();
  const norm = (p: string) => p.replace(/\/$/, "") || "/";
  return (
    <header className="sitebar">
      <div className="sitebar-in">
        <span className="home">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="10" cy="10" r="6" />
            <path d="M10 1v5M10 14v5M1 10h5M14 10h5" />
          </svg>
          geo.leohong.dev
        </span>
        <nav className="sitenav" aria-label="Site">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} aria-current={norm(path ?? "/") === norm(l.href) ? "page" : undefined}>
              {l.text}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
