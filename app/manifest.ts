import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "GeoCheck Canada",
    short_name: "GeoCheck",
    description: "Coordinate file checker, map and COGO for Canadian surveyors.",
    start_url: "/check/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#2b63d9",
    lang: "en-CA",
    icons: [
      { src: "/icon.svg", type: "image/svg+xml", sizes: "any" },
      { src: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { src: "/icon-512.png", type: "image/png", sizes: "512x512" },
      { src: "/icon-maskable-512.png", type: "image/png", sizes: "512x512", purpose: "maskable" },
    ],
  };
}
