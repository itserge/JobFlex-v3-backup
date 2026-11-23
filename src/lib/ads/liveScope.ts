// ONE PRODUCT'S LIVE VIEW (2026-11-17 — owner: "make sure everyone, when I click [Traffic 1 Deck Studio, Traffic 2
// HVAC …], they will have a map like in the picture"). The Traffic page's own live panel, map and list
// (components/v3/admin-traffic/live-panel) shown on a product's page with only that product's visitors — the same
// PostHog read (no new question), narrowed in the browser. Client-safe and pure.
//
// A visitor is the product's when the visit's link carried one of its campaigns — Meta's campaign id (`jf_c`) or the
// campaign's name (`utm_campaign`) — or one of its landing words (`?tool=` / `?industry=` / `?trade=`, or the trade
// the live view names). Everything is counted again from those visitors.
//
// THE PRODUCT'S OWN SIGN-UPS AND SPEND (owner, 2026-11-23: "per traffic … show the exact budget spent and the exact
// count of sign-ups"): the page reads the live report FOR the product (actions/trafficDashboard, `scopeKey`) — its
// sign-ups today come from the database by the product that first brought each company (lib/ads/attribution), not
// from the visitors the window still holds, and a visitor tied to one of them is the product's whatever its link said.
// THE GIVEAWAY'S PRODUCT (`comp`, lib/ads/attributionRules): also everyone who opened the giveaway's page or came by a
// campaign named for it.
import { landingWordOf } from "@/lib/ads/shared";
import { isCompCampaignName } from "@/lib/compPlan/shared";
import { possessive } from "@/lib/ads/attributionRules";
import { platformCards, type LiveReport, type LiveVisitor } from "@/lib/traffic-live";

export interface LiveScope {
  key: string;
  name: string;
  /** Its campaigns' Meta ids and names. */
  campaignIds: string[];
  campaignNames: string[];
  /** Its landing words (lower case). */
  words: string[];
  /** The Complimentary giveaway's product (lib/ads/attributionRules compProductKeys). */
  comp?: boolean;
}

export function visitBelongs(scope: LiveScope, v: Pick<LiveVisitor, "campaign" | "trade"> & { landingWord?: string; adCampaignId?: string; offer?: boolean }): boolean {
  if (v.adCampaignId && scope.campaignIds.includes(v.adCampaignId)) return true;
  // utm_campaign carries Meta's id ({{campaign.id}}) on most ads, its name on the rest.
  if (v.campaign && (scope.campaignNames.includes(v.campaign) || scope.campaignIds.includes(v.campaign.trim()))) return true;
  if (scope.comp && (v.offer || isCompCampaignName(v.campaign))) return true;
  const word = (v.landingWord ?? "").toLowerCase();
  if (word && scope.words.includes(word)) return true;
  const trade = landingWordOf(v.trade);
  return !!trade && scope.words.includes(trade);
}

/** A visitor of the product's live view: by its link, or — when the report was read for the product — tied to one of
 *  the product's own sign-ups. */
export function inScope(scope: LiveScope, readFor: string | undefined, v: LiveVisitor): boolean {
  return visitBelongs(scope, v) || (readFor === scope.key && !!v.signup);
}

/** The live report with only the product's visitors, counted again. */
export function scopeLiveReport(r: LiveReport, scope: LiveScope): LiveReport {
  const readFor = r.scopeKey === scope.key;
  const keep = (v: LiveVisitor) => inScope(scope, r.scopeKey, v);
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
  const from = `${possessive(scope.name)} ads${scope.comp ? " or the giveaway page" : ""}`;
  const headline = n
    ? `${n} ${n === 1 ? "person" : "people"} from ${from} on the site now${counts.signingUp ? ` · ${counts.signingUp} signing up` : ""}.`
    : `Nobody from ${from} on the site right now.`;
  return {
    ...r, visitors, converted, counts, headline,
    platforms: platformCards(visitors, []),
    // Read for the product: today's sign-ups are its companies from the database. Otherwise only the visitors can say.
    today: readFor ? r.today : { signups: signedToday.length, fromAds: signedToday.filter((v) => v.fromAd).length },
    otherSignups: readFor ? r.otherSignups : [],
  };
}
