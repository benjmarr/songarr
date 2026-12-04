import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

describe("web app manifest", () => {
  it("installs as a standalone Songarr app that opens on search", () => {
    const result = manifest();

    expect(result).toMatchObject({
      name: "Songarr",
      short_name: "Songarr",
      display: "standalone",
      start_url: "/discover",
      background_color: "#faf9f7",
      theme_color: "#faf9f7"
    });
    expect(result.icons?.map(({ src, sizes, purpose }) => ({ src, sizes, purpose }))).toEqual([
      { src: "/icons/icon-192.png", sizes: "192x192", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", purpose: "maskable" }
    ]);
  });

  it("points only at icon files that exist", () => {
    for (const icon of manifest().icons ?? []) {
      expect(existsSync(fileURLToPath(new URL(`../public${icon.src}`, import.meta.url))), icon.src).toBe(true);
    }
  });
});
