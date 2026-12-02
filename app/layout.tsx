import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { SiteNav } from "@/components/SiteNav";
import { SHARE_IMAGE, SITE_URL } from "@/lib/site";

// Downloaded at build time and served from this site, so pages make no font requests elsewhere.
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-sans" });

const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("geocheck.theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;

const DESCRIPTION =
  "Free coordinate tools for Canadian surveyors: check a survey coordinate file's frame, epoch, projection and heights (NAD83(CSRS), UTM, MTM, CGVD2013), read any point in Canada on a map, and run COGO inverses and traverses on a real projection.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "GeoCheck Canada", template: "%s · GeoCheck Canada" },
  description: DESCRIPTION,
  applicationName: "GeoCheck Canada",
  keywords: [
    "survey coordinate checker", "NAD83(CSRS)", "UTM", "MTM", "CGVD2013", "CGG2013a geoid", "geodesy",
    "geomatics", "land surveying", "COGO", "traverse", "scale factor", "convergence", "Canada",
  ],
  category: "Surveying",
  openGraph: { type: "website", siteName: "GeoCheck Canada", locale: "en_CA", images: [SHARE_IMAGE] },
  twitter: { card: "summary_large_image", images: [SHARE_IMAGE] },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#1a1f27" },
  ],
};

// Tells search engines what the site is: a free web app, in Canadian English, for surveyors.
const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "GeoCheck Canada",
  url: `${SITE_URL}/`,
  description: DESCRIPTION,
  applicationCategory: "UtilitiesApplication",
  operatingSystem: "Any (runs in a web browser)",
  browserRequirements: "Requires JavaScript",
  inLanguage: "en-CA",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "CAD" },
  audience: { "@type": "Audience", audienceType: "Land surveyors and geomatics professionals", geographicArea: { "@type": "Country", name: "Canada" } },
  image: `${SITE_URL}${SHARE_IMAGE.url}`,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        {/* The theme chosen with the header button, applied before the first paint so the page never flashes the other one. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />
        <SiteNav />
        {children}
      </body>
    </html>
  );
}
