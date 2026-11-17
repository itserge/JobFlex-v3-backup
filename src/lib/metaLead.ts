"use client";

/* Meta Lead (ad owner, 2026-10-17): the one event besides the layout's
   PageView. Sent where the old pixel sent it — step 1 of the signup passed
   with an address — once per person: a reload, Back or a second visit sends
   nothing more. Only when the pixel is on the page (layout.tsx, live site only).

   ONE PIXEL (2026-11-18, lib/ads/pixelClient): it goes BY ID to the Pixel the
   person is bound to (fbq trackSingle), and "once" is per that Pixel — a
   person an ad moved to another landing's Pixel can be that Pixel's Lead once.
   The key from before (`jf_meta_lead`, no Pixel named) still counts as sent. */

import { sendPixelEvent, whenPixel } from "@/lib/ads/pixelClient";

const LEGACY_KEY = "jf_meta_lead";
const keyFor = (px: string) => `${LEGACY_KEY}:${px}`;
const sentHere = new Set<string>();
let waiting = false;

export function trackMetaLeadOnce(): void {
  if (typeof window === "undefined" || waiting) return;
  waiting = true;
  whenPixel((px) => {
    waiting = false;
    if (sentHere.has(px)) return;
    try {
      if (window.localStorage.getItem(keyFor(px)) || window.localStorage.getItem(LEGACY_KEY)) {
        sentHere.add(px);
        return;
      }
    } catch {
      /* storage blocked: this page still remembers below */
    }
    sentHere.add(px);
    try {
      window.localStorage.setItem(keyFor(px), "1");
    } catch {
      /* storage blocked: once per page load then */
    }
    void sendPixelEvent("Lead", undefined, { pixel: px, waitMs: 0 });
  });
  // Never came (no Pixel on this page): a later call may try again.
  window.setTimeout(() => {
    waiting = false;
  }, 10_500);
}
