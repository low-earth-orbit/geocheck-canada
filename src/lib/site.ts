import type { Metadata } from "next";

/** The site's public address, used for canonical links, the sitemap and share images. */
export const SITE_URL = "https://geo.leohong.dev";
export const AUTHOR = { name: "Leo Hong", url: "https://leohong.dev" };
export const REPOSITORY_URL = "https://github.com/low-earth-orbit/geocheck-canada";
export const SITE_NAME = "GeoCheck Canada";

/**
 * A page's metadata with its canonical link and matching Open Graph tags. A page that sets
 * `openGraph` replaces the layout's whole object, so the shared fields are repeated here.
 * The share image is public/og.png, drawn by scripts/make-brand.mjs.
 */
export const SHARE_IMAGE = {
  url: "/og.png",
  width: 1200,
  height: 630,
  alt: "GeoCheck Canada: a survey point with a maple leaf as its north mark, beside a map of Canada with a traverse from Vancouver to St. John's.",
};

/** The checker's title and description, shared by the home page and its old address, /check/. */
export const CHECKER_PAGE = {
  title: "GeoCheck Canada: coordinate file checker for NAD83, UTM and MTM",
  description:
    "Paste or open a survey coordinate file (CSV, TXT, PNEZD) and plot it on a map. 14 checks find swapped northings and eastings, the wrong UTM or MTM zone, feet read as metres, missing epochs and mixed CGVD28 and CGVD2013 heights. Files stay in your browser.",
};

export function pageMeta({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  return {
    title: path === "/" ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: SITE_NAME, locale: "en_CA", url: path, title, description, images: [SHARE_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [SHARE_IMAGE] },
  };
}
