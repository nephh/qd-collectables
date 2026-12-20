import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Queen's Collect",
    short_name: "Queen's Collect",
    description: "Every Queen's Domain collectible you're missing, on a map.",
    start_url: "/",
    display: "standalone",
    background_color: "#16120d",
    theme_color: "#16120d",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
