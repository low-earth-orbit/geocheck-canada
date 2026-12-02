import type { Metadata } from "next";

/** The site's public address, used for canonical links, the sitemap and share images. */
export const SITE_URL = "https://geo.leohong.dev";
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

export function pageMeta({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  return {
    title: path === "/" ? { absolute: title } : title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: SITE_NAME, locale: "en_CA", url: path, title, description, images: [SHARE_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [SHARE_IMAGE] },
  };
}
