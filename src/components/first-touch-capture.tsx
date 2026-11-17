"use client";

// THE FIRST AD, WRITTEN ONCE (2026-11-17, multi-account plan part 2; lib/ads/touch). Renders nothing. On a page whose
// link carries an ad signal (utm_*, a click id, Meta's ids): when the browser has no first ad yet, this visit becomes
// it (`jf_ft`, ~13 months, never replaced). When it already has one and this is another ad, the visit is offered to
// api/ad-touch, which keeps it as a later ad only for a signed-in member (anyone else: nothing is kept). A visit with
// no ad signal does nothing. Lives in the root layout beside AttributionCapture, so every entry page is covered.
import * as React from "react";
import { useSearchParams } from "next/navigation";
import { effectiveConsent } from "@/lib/consent";
import { FT_COOKIE, FT_MAX_AGE_S, parseTouch, sameAd, serializeTouch, touchFromUrl } from "@/lib/ads/touch";

const SENT_KEY = "jf-ad-touch-sent";

function readCookie(name: string): string | null {
  const row = document.cookie.split("; ").find((r) => r.startsWith(`${name}=`));
  return row ? row.split("=").slice(1).join("=") : null;
}

export function FirstTouchCapture() {
  const searchParams = useSearchParams();
  React.useEffect(() => {
    try {
      const touch = touchFromUrl(window.location.href, document.referrer, { marketing: effectiveConsent().marketing });
      if (!touch) return;
      const first = parseTouch(readCookie(FT_COOKIE));
      if (!first) {
        document.cookie = `${FT_COOKIE}=${encodeURIComponent(serializeTouch(touch))}; path=/; max-age=${FT_MAX_AGE_S}; samesite=lax`;
        return;
      }
      if (sameAd(first, touch)) return;
      // Once per ad per tab session.
      const mark = `${touch.utm.utm_source ?? ""}|${touch.utm.utm_campaign ?? ""}|${touch.utm.utm_content ?? ""}|${touch.ids.ad ?? touch.ids.campaign ?? ""}`;
      try {
        if (window.sessionStorage.getItem(SENT_KEY) === mark) return;
        window.sessionStorage.setItem(SENT_KEY, mark);
      } catch {
        /* private mode — sent anyway */
      }
      void fetch("/api/ad-touch", { method: "POST", headers: { "Content-Type": "application/json" }, body: serializeTouch(touch), keepalive: true }).catch(() => {});
    } catch {
      /* cookies blocked — the visit simply is not remembered */
    }
  }, [searchParams]);
  return null;
}
