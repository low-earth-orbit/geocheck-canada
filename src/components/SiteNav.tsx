"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShortcutsButton } from "./Shortcuts";
import { ThemeButton } from "./ThemeButton";
import { LogoMark } from "./Logo";
import { AboutButton } from "./About";

const LINKS = [
  { href: "/", text: "Checker" },
  { href: "/map/", text: "Map" },
  { href: "/cogo/", text: "COGO" },
  { href: "/learn/", text: "Learn" },
];

export function SiteNav() {
  const path = usePathname();
  // /check/ is the checker's old address: the same page as /.
  const norm = (p: string) => p.replace(/\/$/, "").replace(/^\/check$/, "") || "/";
  return (
    <header className="sitebar">
      <div className="sitebar-in">
        <Link className="home" href="/">
          <LogoMark size={28} />
          <span>GeoCheck <span className="home-sub">Canada</span></span>
        </Link>
        <nav className="sitenav" aria-label="Site">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} aria-current={norm(path ?? "/") === norm(l.href) ? "page" : undefined}>
              {l.text}
            </Link>
          ))}
        </nav>
        <ThemeButton />
        <ShortcutsButton />
        <AboutButton />
      </div>
    </header>
  );
}
