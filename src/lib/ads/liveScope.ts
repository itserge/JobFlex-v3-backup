// ONE PRODUCT'S LIVE VIEW (2026-11-17 — owner: "make sure everyone, when I click [Traffic 1 Deck Studio, Traffic 2
// HVAC …], they will have a map like in the picture"). The Traffic page's own live panel, map and list
// (components/v3/admin-traffic/live-panel) shown on a product's page with only that product's visitors — the same
// PostHog read (no new question), narrowed in the browser. Client-safe and pure.
//
// A visitor is the product's when the visit's link carried one of its campaigns — Meta's campaign id (`jf_c`) or the
// campaign's name (`utm_campaign`) — or one of its landing words (`?tool=` / `?industry=` / `?trade=`, or the trade
// the live view names). Everything is counted again from those visitors; the whole-site totals stay whole-site and say
// so on the page.
import { landingWordOf } from "@/lib/ads/shared";
import { platformCards, type LiveReport, type LiveVisitor } from "@/lib/traffic-live";

export interface LiveScope {
  key: string;
  name: string;
  /** Its campaigns' Meta ids and names. */
  campaignIds: string[];
  campaignNames: string[];
  /** Its landing words (lower case). */
  words: string[];
}

export function visitBelongs(scope: LiveScope, v: Pick<LiveVisitor, "campaign" | "trade"> & { landingWord?: string; adCampaignId?: string }): boolean {
  if (v.adCampaignId && scope.campaignIds.includes(v.adCampaignId)) return true;
  if (v.campaign && scope.campaignNames.includes(v.campaign)) return true;
  const word = (v.landingWord ?? "").toLowerCase();
  if (word && scope.words.includes(word)) return true;
  const trade = landingWordOf(v.trade);
  return !!trade && scope.words.includes(trade);
}

/** The live report with only the product's visitors, counted again. */
export function scopeLiveReport(r: LiveReport, scope: LiveScope): LiveReport {
  const keep = (v: LiveVisitor) => visitBelongs(scope, v);
  const visitors = r.visitors.filter(keep);
  const converted = r.converted.filter(keep);
  const signedToday = [...visitors, ...converted].filter((v, i, all) => v.stage === "signed-up" && all.findIndex((x) => x.id === v.id) === i);
  const counts = {
    onSite: visitors.filter((v) => v.active).length,
    fromAds: visitors.filter((v) => v.active && v.fromAd).length,
    signingUp: visitors.filter((v) => v.active && (v.stage === "registering" || v.stage === "checkout")).length,
    signedUp: visitors.filter((v) => v.stage === "signed-up").length,
    members: visitors.filter((v) => v.active && v.stage === "member").length,
  };
  const n = counts.onSite;
  const headline = n
    ? `${n} ${n === 1 ? "person" : "people"} from ${scope.name}'s ads on the site now${counts.signingUp ? ` · ${counts.signingUp} signing up` : ""}.`
    : `Nobody from ${scope.name}'s ads on the site right now.`;
  return {
    ...r, visitors, converted, counts, headline,
    platforms: platformCards(visitors, []),
    today: { signups: signedToday.length, fromAds: signedToday.filter((v) => v.fromAd).length },
    // Today's other sign-ups can't be told apart by product here: the product page lists its companies itself.
    otherSignups: [],
  };
}
