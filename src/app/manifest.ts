import type { MetadataRoute } from "next";
import { BRAND_ICON_V } from "@/lib/brand/mark";

// The web app manifest (2026-10-01): the name and the home-screen icons — the
// JobFlex mark, the white JF on the black square (owner, 2026-11-26), rounded
// for "any" and full-bleed for "maskable" (scripts/brand-icons.mts).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "JobFlex",
    short_name: "JobFlex",
    description: "The operating system for contractors — CRM, AI estimating and proposals.",
    start_url: "/",
    display: "standalone",
    background_color: "#f2f0eb",
    theme_color: "#0a0a0a",
    icons: [
      { src: `/favicon.ico?v=${BRAND_ICON_V}`, sizes: "16x16 32x32 48x48", type: "image/x-icon" },
      { src: "/brand/jf-app-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/jf-app-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/jf-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
