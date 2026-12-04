"use client";

import { openConsentManager, withdrawMarketing } from "@/lib/consent";
import { noteConsentMoment } from "./cookie-banner-place";

/** Reopens the cookie banner in its manage view — the withdrawal path. */
export function CookieSettingsLink({ className = "" }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={openConsentManager}>
      Cookie settings
    </button>
  );
}

/** The CCPA/CPRA link, always in the footer: marketing off — the Pixel stops on this page and Meta's cookies are
 *  removed (lib/consent, lib/ads/pixelPick), Meta's server events stop for this person (api/consent → lib/ads/capi)
 *  — then the manage view so the person sees the switch flipped. Remembered 180 days. */
export function DoNotSellLink({ className = "" }: { className?: string }) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        withdrawMarketing();
        void noteConsentMoment("dns");
        openConsentManager();
      }}
    >
      Do not sell or share my personal information
    </button>
  );
}
