"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShortcutsButton } from "./Shortcuts";
import { ThemeButton } from "./ThemeButton";
import { LogoMark } from "./Logo";

const LINKS = [
  { href: "/check/", text: "Checker" },
  { href: "/map/", text: "Map" },
  { href: "/cogo/", text: "COGO" },
  { href: "/", text: "Learn" },
];

export function SiteNav() {
  const path = usePathname();
  const norm = (p: string) => p.replace(/\/$/, "") || "/";
  return (
    <header className="sitebar">
      <div className="sitebar-in">
        <Link className="home" href="/check/">
          <LogoMark size={28} />
          <span>GeoCheck Canada</span>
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
      </div>
    </header>
  );
}
