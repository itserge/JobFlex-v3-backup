// PAGES OPENED BY PEOPLE WHO ARE NOT JOBFLEX'S OWN VISITORS (owner, 2026-11-30): a contractor's client reading a
// proposal, signing, paying an invoice or booking; a homeowner in their portal; a crew member or a subcontractor on
// their link; a partner or an investor on theirs. They came to do business with a contractor, not to be measured for
// JobFlex's advertising — so on these pages JobFlex's Meta Pixel is NEVER loaded, whatever the consent and the
// country (lib/ads/pixelPick pixelSnippet), no event is sent to it (lib/ads/pixelClient), the person is not bound to
// a Pixel (`jf_px` is neither written nor changed), and the cookie notice does not speak of ads
// (components/consent/cookie-banner). PostHog analytics stays, under the same consent rule as everywhere.
//
// THE LIST is the first segment of the path. When in doubt a page belongs here (owner: "if you doubt, it does").
// A new public page for anyone but a contractor shopping for JobFlex goes on it.
//
// No imports, on purpose: the Pixel's snippet and the tracker are part of every page's JavaScript.

export const OUTSIDE_ROOTS: readonly string[] = [
  // a contractor's client: the proposal and its portal, the project, quotes and deposits, the client's home
  "portal", "p", "q", "c", "co", "plan", "request", "report", "review",
  // booking, the public estimate and request forms, the company's reviews page, "call me"
  "book", "estimate", "r", "call-me",
  // picks, buying, lead and material links
  "b", "buy", "l",
  // subcontractors
  "s",
  // design and engineering deliverables sent to a client (/deck-materials and /deck-permit are the contractor's own
  // signed-in print pages — not on the list)
  "deck-design", "room-design", "engineering",
  // the homeowner's portal and its "price my project" entry
  "home", "homeowner",
  // the crew's portal
  "w",
  // partners and investors
  "influencer", "investors",
];

/** The same list as a regular expression source, for the Pixel's plain-script snippet. */
export const OUTSIDE_PAGE_RE = `^/(?:${OUTSIDE_ROOTS.join("|")})(?:/|$)`;

const RE = new RegExp(OUTSIDE_PAGE_RE);

/** True on a page that is not JobFlex's own audience's: no advertising Pixel, no word of ads. */
export const isOutsidePage = (pathname: string): boolean => RE.test(pathname);
