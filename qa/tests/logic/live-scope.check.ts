// One product's live view (lib/ads/liveScope, 2026-11-17): which visitors are a product's — by Meta's campaign id, the
// campaign's name, the landing word or the trade the live view names — and the report counted again from them;
// lib/traffic-live landingAdOf reads the word and the id off the visit's links.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/live-scope.check.ts
import { scopeLiveReport, visitBelongs, type LiveScope } from "../../../src/lib/ads/liveScope";
import { landingAdOf, type LiveReport, type LiveVisitor } from "../../../src/lib/traffic-live";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${JSON.stringify(detail)}`}`);
};
const HVAC: LiveScope = { key: "hvac", name: "HVAC Estimator", campaignIds: ["220001"], campaignNames: ["HVAC — heat pump load calc"], words: ["hvac", "hvac-estimator", "heating", "cooling"] };
const v = (o: Partial<LiveVisitor> & { landingWord?: string; adCampaignId?: string }) => ({ id: Math.random().toString(36).slice(2), stage: "browsing", fromAd: true, active: true, campaign: "", trade: "", platform: "facebook", ...o }) as unknown as LiveVisitor;

check("links: ?tool= first, then ?industry=, and Meta's campaign id", JSON.stringify(landingAdOf(["https://www.jobflex.app/", "https://www.jobflex.app/?tool=HVAC&jf_c=220001"])) === JSON.stringify({ word: "hvac", cid: "220001" }) && landingAdOf(["/?industry=roofing"]).word === "roofing" && landingAdOf(["/?jf_c=abc"]).cid === "");
check("by Meta's campaign id", visitBelongs(HVAC, v({ adCampaignId: "220001" })));
check("by the campaign's name", visitBelongs(HVAC, v({ campaign: "HVAC — heat pump load calc" })));
check("by the landing word", visitBelongs(HVAC, v({ landingWord: "heating" })));
check("by the trade the live view names (\"HVAC\")", visitBelongs(HVAC, v({ trade: "HVAC" })));
check("another product's visitor is not HVAC's", !visitBelongs(HVAC, v({ campaign: "Deck Studio — 3D to permit", landingWord: "deck", trade: "Decking" })) && !visitBelongs(HVAC, v({})));

const report = {
  visitors: [v({ adCampaignId: "220001", stage: "registering" }), v({ landingWord: "deck" }), v({ trade: "HVAC", active: false, stage: "signed-up" })],
  converted: [v({ landingWord: "hvac", stage: "signed-up" })],
  counts: { onSite: 9, fromAds: 9, signingUp: 9, signedUp: 9, members: 9 }, platforms: [], today: { signups: 7, fromAds: 7 }, otherSignups: [{}], headline: "site",
} as unknown as LiveReport;
const r = scopeLiveReport(report, HVAC);
check("the report keeps only HVAC's visitors", r.visitors.length === 2 && r.converted.length === 1);
check("…counted again: 1 on the site, signing up 1, today's sign-ups 2", r.counts.onSite === 1 && r.counts.signingUp === 1 && r.today.signups === 2, { counts: r.counts, today: r.today });
check("…its own platform cards and headline; the site's other sign-ups left to the product page", r.platforms.some((p) => p.platform === "facebook") && /HVAC Estimator/.test(r.headline) && r.otherSignups.length === 0);

console.log(bad ? `\n${bad} FAILED` : "\nall good");
process.exit(bad ? 1 : 0);
