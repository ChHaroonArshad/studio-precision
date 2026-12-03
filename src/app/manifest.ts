import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/studio-precision",
    name: "Studio Precision",
    short_name: "Studio Precision",
    description: "Your gym’s Studio Precision workspace",
    start_url: "/account",
    scope: "/",
    display: "standalone",
    background_color: "#f3f0e8",
    theme_color: "#293f35",
    icons: [
      { src: "/pwa/studio-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa/studio-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa/studio-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
