import type { Metadata } from "next";
import { Open_Sans } from "next/font/google";
import "./globals.css";
import { SiteNav } from "@/components/SiteNav";

// Downloaded at build time and served from this site, so pages make no font requests elsewhere.
const openSans = Open_Sans({ subsets: ["latin"], weight: ["400", "600", "700"], display: "swap", variable: "--font-sans" });

export const metadata: Metadata = {
  title: { default: "Geodesy for Canadian surveyors", template: "%s · geo.leohong.dev" },
  description:
    "A refresher on why one survey monument can have several sets of coordinates, a checker for coordinate files, and a map that reads any point as a surveyor would.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={openSans.variable}>
      <body>
        <SiteNav />
        {children}
      </body>
    </html>
  );
}
