import type { Metadata, Viewport } from "next";
import { Inter, Noto_Sans_Math } from "next/font/google";
import "./globals.css";
import { PANEL_SCRIPT } from "@/components/PanelResizer";
import { SiteNav } from "@/components/SiteNav";
import { AUTHOR, SHARE_IMAGE, SITE_URL } from "@/lib/site";

// Downloaded at build time and served from this site, so pages make no font requests elsewhere.
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-sans" });
// Formulas (MathML) need a font with math tables for fraction bars, roots and sub/superscripts. The systems'
// own differ (STIX on Apple, Cambria on Windows, often none on Android); this sans one matches Inter everywhere.
// It has no subsets, so Next adds no preload link: the browser fetches it only on a page that shows a formula.
// Its fallbacks are other math fonts, not Next's metric-matched Arial, which has no math tables.
const mathFont = Noto_Sans_Math({ weight: "400", display: "swap", variable: "--font-math", adjustFontFallback: false, fallback: ["STIX Two Math", "Cambria Math", "math"] });

const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("geocheck.theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;

// The refresher used to live on /, and outside links still point at its steps (/#height). GitHub Pages can't
// redirect on a hash, so this script does it before anything draws, and again if such a hash is typed while on /.
// It sits here, not in app/page.tsx: React renders a page again on client-side navigation, and a <script> it renders
// on the client never runs (and warns). The layout's head is rendered once; the listener checks the path, since it
// stays for every page.
const STEPS = ["shape", "frame", "epoch", "height", "recipe"];
const HASH_FORWARD_SCRIPT = `(function(){function f(){var s=location.hash.slice(1);if(location.pathname==="/"&&${JSON.stringify(STEPS)}.indexOf(s)>=0)location.replace("/learn/#"+s)}f();addEventListener("hashchange",f)})()`;

const DESCRIPTION =
  "Free coordinate tools for Canadian surveyors: check a survey coordinate file's frame, epoch, projection and heights (NAD83(CSRS), UTM, MTM, CGVD2013), read any point in Canada on a map, and run COGO inverses and traverses on a real projection.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "GeoCheck Canada", template: "%s · GeoCheck Canada" },
  description: DESCRIPTION,
  authors: [AUTHOR],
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
  author: { "@type": "Person", ...AUTHOR },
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
    <html lang="en" className={`${inter.variable} ${mathFont.variable}`} suppressHydrationWarning>
      <head>
        {/* The theme chosen with the header button, applied before the first paint so the page never flashes the other one. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {/* Panel widths set by dragging a panel's edge, also before the first paint. */}
        <script dangerouslySetInnerHTML={{ __html: PANEL_SCRIPT }} />
        {/* Old links to the refresher's steps on / (/#height) go on to /learn/. */}
        <script dangerouslySetInnerHTML={{ __html: HASH_FORWARD_SCRIPT }} />
      </head>
      <body>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />
        <SiteNav />
        {/* No site-wide footer: the credits are under the header's About button. */}
        {children}
      </body>
    </html>
  );
}
