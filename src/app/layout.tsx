import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import localFont from "next/font/local";
import Script from "next/script";
import "./globals.css";
import { publicOrigin } from "@/lib/publicUrl";
import { MARK_INK } from "@/lib/brand/mark";
import { ToastHostLazy } from "@/components/ui/toast-host-lazy";
import { AttributionCapture } from "@/components/attribution-capture";
import { FirstTouchCapture } from "@/components/first-touch-capture";
import { pixelLive, pixelSnippet } from "@/lib/ads/pixelPick";
import { EXISTING_PIXEL_ID } from "@/lib/ads/shared";
import { PostHogCapture } from "@/components/providers/posthog-capture";
import { CookieBanner } from "@/components/consent/cookie-banner";
import { PixelFence } from "@/components/consent/pixel-fence";
import { ActionHaltBanner } from "@/components/action-halt-banner";

/* Bundle the official variable fonts so local and production builds never
   depend on a Google Fonts request. Every weight and axis is kept; licenses
   and sources live alongside the font files.
   LATIN ONLY (owner, 2026-10-23): Google's latin + latin-ext ranges plus the
   symbols the source draws (arrows, ≤ ≥ ≈, ✓ ★, ▲ ▼ ▶, fractions — see the
   fonts README), every OpenType feature kept. 213 KB + 48 KB on the wire,
   was 351 KB + 72 KB; both are preloaded on every page and shared the phone's
   line with the sign-up form's script. The interface is English: Cyrillic,
   Greek and anything else fall to the system font. The .ttf originals stay
   beside them (README). */
const inter = localFont({
  src: "./fonts/Inter-variable-latin.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-inter",
  display: "swap",
});

const jbMono = localFont({
  src: "./fonts/JetBrainsMono-variable-latin.woff2",
  weight: "100 800",
  style: "normal",
  adjustFontFallback: false,
  variable: "--font-jbmono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "JobFlex — CRM · AI Estimating · Proposals for contractors",
  description:
    "The modern operating system for contractors. AI-powered proposals, lead pipelines, scheduling, and client portals.",
  metadataBase: new URL(publicOrigin()),
  // The JobFlex mark's icons (owner, 2026-11-26; scripts/brand-icons.mts writes them from lib/brand/mark): the white
  // JF on the black square, which reads in a light and a dark tab alike — and in Google's round frame on a light
  // results page. GOOGLE'S RULES (2026-12-01): every address here is permanent and carries no ?v= (Google may ask
  // for the bare one), each size is a multiple of 48 px or SVG — so the 32 px PNG is no longer declared (the .ico
  // carries 16 / 32 / 48 for tabs); the 192 px PNG and the SVG first, the ones Google reads. These are declared on
  // every page, the home page included, from this root layout. app/manifest.ts lists the home-screen set;
  // mask-icon for Safari's pinned tab.
  icons: {
    icon: [
      { url: "/brand/jf-icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/brand/jf-mark-tile.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
      { url: "/brand/jf-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/brand/jf-apple-touch-180.png", sizes: "180x180", type: "image/png" }],
    other: [{ rel: "mask-icon", url: "/brand/jf-mark-ink.svg", color: MARK_INK }],
  },
};

export const viewport: Viewport = {
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: the landing hero's inline prelude sets
    // data-lp-entrance on <html> before React hydrates (landing-e/hero.tsx
    // ENTRANCE_PRELUDE) — on purpose, desk-width only. Covers <html>'s own
    // attributes, nothing below it.
    <html lang="en" className={`${inter.variable} ${jbMono.variable}`} suppressHydrationWarning>
      <head>
        {/* Meta Pixel Code — the ad owner's snippet (2026-10-17), with ONE Pixel per person (owner, 2026-11-18,
            lib/ads/pixelPick): the Pixel of the landing they came from, as Admin → Advertising → Meta accounts sets
            it (api/pixel-map), kept for 30 days (`jf_px`) — or the company's / pending sign-up's, which the page
            names (components/meta-pixel-hint). Only that Pixel is initialised and every event is sent to it by id
            (trackSingle): PageView here, Lead (lib/metaLead), CompleteRegistration and StartTrial (dashboard
            layout) through lib/ads/pixelClient; the server's copies (lib/ads/capi) carry the same event ids. Every page of the live site only
            (VERCEL_ENV=production: not preview, not local, not the QA Lab); a stand off Vercel may turn it on with
            META_PIXEL_STAND=1. Loaded after the page is interactive — never in the way of the form.
            CONSENT (owner, 2026-11-30): the snippet itself asks lib/consent — nothing of Meta's loads or is sent
            without marketing consent, and it follows `jf:consent` without a reload. Meta's <noscript> image is gone
            for the same reason: a page without JavaScript cannot ask, so it sends nothing.
            NEVER on a page for people who are not our own visitors — a contractor's client, a homeowner, a crew
            member, a partner (lib/outsidePages): the snippet stops there before anything, whatever the consent. */}
        {pixelLive() ? (
          <Script id="meta-pixel" strategy="afterInteractive" dangerouslySetInnerHTML={{ __html: pixelSnippet(EXISTING_PIXEL_ID) }} />
        ) : null}
        {/* End Meta Pixel Code */}
      </head>
      {/* suppressHydrationWarning: browser extensions (e.g. Grammarly) inject
          data-gr-* attributes on <body> before React hydrates — benign mismatch. */}
      {/* No `antialiased`: default subpixel rendering keeps text crisper
          (sharpness pass, owner 2026-08-18). Smoothing is set once, in
          globals.css (html, body). */}
      <body className="min-h-dvh" suppressHydrationWarning>
        <div className="relative z-10">{children}</div>
        {/* Root layout is the one shell every public entry page shares — the
            ?promo/?ref capture must live here to cover them all. Renders null. */}
        <Suspense fallback={null}>
          <AttributionCapture />
        </Suspense>
        {/* The first ad this browser came from, written once (lib/ads/touch, 2026-11-17). Renders null. */}
        <Suspense fallback={null}>
          <FirstTouchCapture />
        </Suspense>
        {/* Sends the $pageview events that /admin/traffic reads back. Renders
            null and no-ops entirely when NEXT_PUBLIC_POSTHOG_KEY is unset. */}
        <Suspense fallback={null}>
          <PostHogCapture />
        </Suspense>
        {/* Opens by itself only in the EU / EEA / UK / CH until a choice
            (owner, 2026-12-02); the footer's "Cookie settings" opens it for anyone. */}
        <CookieBanner />
        {/* A client's, homeowner's or crew member's page never has the Pixel speaking (lib/outsidePages). Renders null. */}
        <PixelFence />
        <ToastHostLazy />
        {/* A server action that never reached our code — a page from an older build, a sign-in that ran out, a body
            Vercel refused (lib/actionGuard): "JobFlex was just updated. Reload to continue." / "Your session expired
            — sign in again." instead of Next's raw words. Its import installs the fetch guard. */}
        <ActionHaltBanner />
      </body>
    </html>
  );
}
