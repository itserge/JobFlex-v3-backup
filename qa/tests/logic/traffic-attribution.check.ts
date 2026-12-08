// Which product brought it, the giveaway's product, and today's spend across the ad accounts (2026-11-23 — owner:
// "All traffic … every sign-up all together and the total spend … per traffic like Deck Studio, HVAC, Promotions …
// the exact budget spent and the exact count of sign-ups per campaign"; Promotions = "only accounts that signed up for
// the complimentary, and the money spent only for the complimentary"). Pure: lib/ads/attributionRules, lib/ads/liveScope,
// lib/adSpendTodayShared spendFromAccounts.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/traffic-attribution.check.ts
import { campaignFinder, campaignIdIn, compHomeOf, compProductKeys, isOfferPath, possessive } from "../../../src/lib/ads/attributionRules";
import { inScope, scopeLiveReport, visitBelongs, type LiveScope } from "../../../src/lib/ads/liveScope";
import { spendFromAccounts, type AccountToday } from "../../../src/lib/adSpendTodayShared";
import type { LiveReport, LiveVisitor } from "../../../src/lib/traffic-live";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${JSON.stringify(detail)}`}`);
};

// ── campaigns: Meta's id, the id sent as the name, a name only one campaign has ──
check("a campaign id is a long number", campaignIdIn("120253859651010454") === "120253859651010454" && campaignIdIn(" 120253859651010454 ") === "120253859651010454" && campaignIdIn("thanksgiving") === null && campaignIdIn("12") === null && campaignIdIn(null) === null);
const campaigns = [
  { id: "c-thx", externalId: "120253859651010454", name: "Thanksgiving Campaign 11/20" },
  { id: "c-deck", externalId: "120249606358950280", name: "Deck FRESH Leads Campaign 11/13" },
  { id: "c-dup1", externalId: "1111111", name: "Leads Campaign" },
  { id: "c-dup2", externalId: "2222222", name: "Leads Campaign" },
];
const find = campaignFinder(campaigns);
check("found by Meta's id", find("120249606358950280", null)?.id === "c-deck");
check("found by the id the ad sent as utm_campaign ({{campaign.id}}) — these counted for no campaign before", find(null, "120253859651010454")?.id === "c-thx" && find("", "120249606358950280")?.id === "c-deck");
check("found by a name only one campaign has", find(null, "Thanksgiving Campaign 11/20")?.id === "c-thx");
check("a name two campaigns share finds none; an unknown id finds none", find(null, "Leads Campaign") === null && find("999999999", null) === null && find(null, "999999999") === null);

// ── the giveaway's product ──
const keyed = [
  { key: "promotions", name: "Thanksgiving Campaign 11/20" },
  { key: "promotions", name: "Complimentary — retarget" },
  { key: "deck", name: "Deck FRESH Leads Campaign 11/13" },
  { key: "deck", name: "Deck Thanksgiving promo" },
  { key: null, name: "Giveaway with no product" },
];
const comp = compProductKeys(keyed);
check("a product whose campaigns are all the giveaway's is the giveaway's", comp.has("promotions"));
check("…one with an ordinary campaign too is not; no product is never one", !comp.has("deck") && comp.size === 1);
check("…none at all: no giveaway product", compProductKeys([{ key: "deck", name: "Deck" }]).size === 0 && compProductKeys([]).size === 0);
check("its home: the first giveaway product in the page's order", compHomeOf(["deck", "hvac", "promotions", "zz"], new Set(["zz", "promotions"])) === "promotions" && compHomeOf(["deck"], new Set()) === null);

// ── the giveaway's page ──
check("the giveaway page and under it", isOfferPath("/thanksgiving") && isOfferPath("/thanksgiving?utm_source=fb") && isOfferPath("/thanksgiving/") && isOfferPath("/Thanksgiving#form"));
check("…not another page that starts the same, not the home page", !isOfferPath("/thanksgivings") && !isOfferPath("/") && !isOfferPath("") && !isOfferPath(null));
check("possessive: Promotions' and Deck Studio's", possessive("Promotions") === "Promotions'" && possessive("Deck Studio") === "Deck Studio's");

// ── the live view ──
const v = (o: Partial<LiveVisitor>) => ({ id: Math.random().toString(36).slice(2), stage: "browsing", fromAd: true, active: true, campaign: "", trade: "", platform: "facebook", signup: null, ...o }) as unknown as LiveVisitor;
const PROMO: LiveScope = { key: "promotions", name: "Promotions", campaignIds: ["120253859651010454"], campaignNames: ["Thanksgiving Campaign 11/20"], words: ["promotions"], comp: true };
const DECK: LiveScope = { key: "deck", name: "Deck Studio", campaignIds: ["120249606358950280"], campaignNames: ["Deck FRESH Leads Campaign 11/13"], words: ["deck"] };
check("a visitor whose utm_campaign is the campaign's id is the product's", visitBelongs(DECK, v({ campaign: "120249606358950280" })) && visitBelongs(PROMO, v({ campaign: "120253859651010454" })));
check("the giveaway's product: a visitor of the giveaway page (no ad tag at all)", visitBelongs(PROMO, v({ offer: true, fromAd: false })));
check("…or by a campaign named for the giveaway that was never read", visitBelongs(PROMO, v({ campaign: "jobflex_thanksgiving_2years_free_2026" })));
check("…not for an ordinary product", !visitBelongs(DECK, v({ offer: true })) && !visitBelongs(DECK, v({ campaign: "jobflex_thanksgiving_2years_free_2026" })));
check("…and a Deck ad's visitor is not the giveaway's", !visitBelongs(PROMO, v({ campaign: "120249606358950280", landingWord: "deck" })));
const signed = v({ stage: "signed-up", campaign: "", signup: { orgName: "Acme", ownerEmail: "a@x.test", ownerName: "", at: "", plan: "", outcome: "", planLabel: "Complimentary plan · no card" } });
check("read FOR the product: a visitor tied to one of its sign-ups is its, whatever the link said", inScope(PROMO, "promotions", signed) && !inScope(PROMO, undefined, signed) && !inScope(PROMO, "deck", signed));

const report = (scopeKey?: string) => ({
  visitors: [v({ offer: true, stage: "registering" }), v({ landingWord: "deck" }), signed],
  converted: [],
  counts: { onSite: 9, fromAds: 9, signingUp: 9, signedUp: 9, members: 9 }, platforms: [],
  today: { signups: 4, fromAds: 4, complimentary: 4 }, otherSignups: [{ orgName: "Earlier", ownerEmail: "", at: "", source: "", planLabel: "" }], headline: "site",
  ...(scopeKey ? { scopeKey } : {}),
}) as unknown as LiveReport;
const forPromo = scopeLiveReport(report("promotions"), PROMO);
check("read for the product: today's sign-ups are its companies from the database (4), and the day's others are kept", forPromo.today.signups === 4 && forPromo.otherSignups.length === 1, { today: forPromo.today, others: forPromo.otherSignups.length });
check("…the giveaway page's visitor and the tied sign-up stay, the Deck visitor goes", forPromo.visitors.length === 2 && forPromo.counts.signingUp === 1);
check("…the sentence names the ads and the page, possessive right", /Promotions' ads or the giveaway page/.test(forPromo.headline), forPromo.headline);
const notFor = scopeLiveReport(report(), PROMO);
check("a report read for everyone: only the visitors can say (the tied sign-up no longer counts as the product's)", notFor.today.signups === 0 && notFor.otherSignups.length === 0 && notFor.visitors.length === 1);

// ── spent today across the accounts ──
const acc = (o: Partial<AccountToday>): AccountToday => ({ name: "A", today: "2026-11-23", readAt: "2026-11-23T22:35:00Z", readDay: "2026-11-23", error: null, cents: 0, ...o });
const all = spendFromAccounts([acc({ name: "Main", cents: 16944, readAt: "2026-11-23T22:35:33Z" }), acc({ name: "Promotions", cents: 8706, readAt: "2026-11-23T22:35:40Z" }), acc({ name: "Remodel", cents: 4682 }), acc({ name: "Roofing", cents: 2912 }), acc({ name: "Fence", cents: 0 })]);
check("every account read today: the sum ($332.44 on 2026-11-23, not the one account's $169.44)", all.cents === 33244 && all.source === "meta" && all.error === null, all);
check("…as of the oldest read that counts", all.asOf === "2026-11-23T22:35:00Z", all.asOf);
const late = spendFromAccounts([acc({ name: "Main", cents: 1000 }), acc({ name: "HVAC", readDay: "2026-11-22", cents: 500 })]);
check("an account not read today counts nothing and is named", late.cents === 1000 && /HVAC not read yet today/.test(late.error ?? ""), late);
const none = spendFromAccounts([acc({ readDay: "2026-11-22", error: "Meta did not answer." })]);
check("none read today: no figure (never a fake $0), Meta's own words", none.cents === null && none.error === "Meta did not answer.", none);
check("spend typed in for another platform is added", spendFromAccounts([acc({ cents: 1000 })], 250).cents === 1250 && spendFromAccounts([], 250).cents === 250 && spendFromAccounts([], 0).source === "none");
check("an account with nothing spent, read today, is $0 — Meta's word", spendFromAccounts([acc({ cents: 0 })]).cents === 0);

console.log(bad ? `\n${bad} FAILED` : "\nall good");
process.exit(bad ? 1 : 0);
