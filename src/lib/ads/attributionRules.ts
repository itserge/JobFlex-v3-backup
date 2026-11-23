// WHICH PRODUCT BROUGHT IT — the rules every traffic page shares (2026-11-23; owner: "when I open All traffic … it
// combines every sign-up all together and the total spend … per traffic like Deck Studio, HVAC, Promotions, when we
// open it separately, show the exact budget spent and the exact count of sign-ups per campaign", and of Promotions:
// "show only accounts that signed up for the complimentary, and the money spent only for the complimentary").
// Pure and client-safe: lib/ads/attribution (the server's reader) and lib/ads/liveScope (the live panel) both ask here.
//
// · A CAMPAIGN is found by Meta's id, else by its name — and a "name" that is all digits is Meta's id: the ads send
//   `utm_campaign={{campaign.id}}`, so most sign-ups carry the campaign's number where its name was looked for (they
//   counted for no campaign before this).
// · THE GIVEAWAY'S PRODUCT: a product whose campaigns are all the Complimentary giveaway's (lib/compPlan/shared
//   isCompCampaignName — named Complimentary, Thanksgiving or Giveaway). Its page is the giveaway's: its ads' money,
//   the giveaway page's visitors, and the companies that claimed the Complimentary plan.
import { COMP_LANDING_PATH, isCompCampaignName } from "@/lib/compPlan/shared";

/** Meta's campaign ids are long numbers (18 digits today). */
const CAMPAIGN_ID = /^\d{6,30}$/;
export function campaignIdIn(text: string | null | undefined): string | null {
  const t = (text ?? "").trim();
  return CAMPAIGN_ID.test(t) ? t : null;
}

export interface CampaignLite { id: string; externalId: string; name: string }

/** Find a campaign by Meta's id, else by a number sent as the name, else by a name only one campaign has. */
export function campaignFinder<C extends CampaignLite>(campaigns: readonly C[]): (ext: string | null | undefined, name: string | null | undefined) => C | null {
  const byExt = new Map(campaigns.map((c) => [c.externalId, c]));
  const byName = new Map<string, C[]>();
  for (const c of campaigns) if (c.name) byName.set(c.name, [...(byName.get(c.name) ?? []), c]);
  return (ext, name) => {
    const id = campaignIdIn(ext);
    if (id && byExt.has(id)) return byExt.get(id) as C;
    const asId = campaignIdIn(name);
    if (asId && byExt.has(asId)) return byExt.get(asId) as C;
    const named = name ? byName.get(name) : undefined;
    return named && named.length === 1 ? named[0] : null;
  };
}

/** The products whose campaigns (one at least) are all the giveaway's. `key` = the product a campaign counts for. */
export function compProductKeys(campaigns: ReadonlyArray<{ key: string | null; name: string }>): Set<string> {
  const seen = new Map<string, boolean>();
  for (const c of campaigns) {
    if (!c.key) continue;
    seen.set(c.key, (seen.get(c.key) ?? true) && isCompCampaignName(c.name));
  }
  return new Set([...seen].filter(([, all]) => all).map(([k]) => k));
}

/** Where a complimentary company with no giveaway ad of its own is counted: the first giveaway product in the page's
 *  order (null when there is none — then it is counted nowhere, as before). */
export function compHomeOf(productKeysInOrder: readonly string[], comp: ReadonlySet<string>): string | null {
  return productKeysInOrder.find((k) => comp.has(k)) ?? null;
}

/** The giveaway's landing page (and anything under it). */
export function isOfferPath(path: string | null | undefined): boolean {
  const p = (path ?? "").split(/[?#]/)[0].toLowerCase();
  return p === COMP_LANDING_PATH || p.startsWith(`${COMP_LANDING_PATH}/`);
}

/** "Promotions'" and "Deck Studio's". */
export function possessive(name: string): string {
  return /s$/i.test(name.trim()) ? `${name.trim()}'` : `${name.trim()}'s`;
}
