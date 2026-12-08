"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { effectiveConsent } from "@/lib/consent";
import { isOutsidePage } from "@/lib/outsidePages";

/* THE PIXEL STAYS OFF A CLIENT'S PAGE WHEN THE TAB CAME FROM OURS (owner, 2026-11-30; lib/outsidePages). A page
   opened directly never loads the Pixel there (lib/ads/pixelPick). This is the other way in: a contractor's own tab,
   Pixel already loaded, follows a link into a proposal or a portal without a reload — the Pixel is told to stop
   (fbq consent revoke: nothing is sent, Meta's automatic click events included) and may speak again only back on our
   own pages, and only if marketing is still allowed. Renders nothing. */
export function PixelFence() {
  const pathname = usePathname();
  useEffect(() => {
    const fbq = (window as Window & { fbq?: (...a: unknown[]) => void }).fbq;
    if (typeof fbq !== "function" || !pathname) return;
    try {
      if (isOutsidePage(pathname)) fbq("consent", "revoke");
      else if (effectiveConsent().marketing) fbq("consent", "grant");
    } catch {
      /* the Pixel is not ours to fix */
    }
  }, [pathname]);
  return null;
}
