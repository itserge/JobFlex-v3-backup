// PAGES WHOSE ADDRESS IS THEIR KEY (2026-11-19). A roof report bought on its own has no account behind it: the link
// to the buyer's page (/roof-report/my/<token>, lib/roofReportShop) is all that opens their reports. So that address
// must never be handed to an analytics or advertising service, where it would be a working key in somebody else's
// logs: from such a page PostHog is sent nothing and records nothing (components/providers/posthog-capture,
// lib/traffic-client), the Meta Pixel is not loaded at all (lib/ads/pixelPick pixelSnippet), and the address is
// folded out of any URL a later page reports (a session's first page, a referrer).
//
// No imports, on purpose: the tracker and the Pixel's snippet are part of every page's JavaScript.

export const KEY_PAGE_PREFIXES: readonly string[] = ["/roof-report/my/"];

export const isKeyPage = (pathname: string): boolean => KEY_PAGE_PREFIXES.some((p) => pathname.startsWith(p));

/** The path with a key page's secret part folded away ("/roof-report/my/key"); any other path as it is. */
export function withoutKey(pathname: string): string {
  const prefix = KEY_PAGE_PREFIXES.find((p) => pathname.startsWith(p));
  return prefix ? `${prefix}key` : pathname;
}
