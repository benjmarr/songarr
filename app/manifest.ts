import type { MetadataRoute } from "next";

// Lets friends add Songarr to their home screen; nothing ever prompts them to (see SuppressInstallPrompt)
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Songarr",
    short_name: "Songarr",
    display: "standalone",
    start_url: "/discover",
    background_color: "#faf9f7",
    theme_color: "#faf9f7",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
    ]
  };
}
