// The company's first ad (lib/ads/acquisition, 2026-11-17 — multi-account plan part 2), against the stand's database:
// the row written once at signup, the product by the campaign's own id or name or by the landing word, the later ads
// beside it, an admin's correction logged field by field, and the owner's acceptance scenario (§17: HVAC ad → Deck
// Studio → signup → upgrade → Roofing: still HVAC, one company, one row).
//   DATABASE_URL=file:<stand.db> npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/first-ad-record.check.ts
// Wants the ad tables the ad-accounts walk leaves (act_222222222 HVAC with campaign 220001 and Pixel 2222222222222222,
// act_111111111 Deck with "Deck Studio — 3D to permit"). FIRST_AD_PENDING=<file> → also the pending signup the
// first-ad walk left (its real firstTouch). Makes its own companies and deletes them after.
import "../_lib/_server-only"; // `server-only` outside Next — see the file
import { readFileSync } from "node:fs";
import { db } from "../../../src/lib/db";
import { correctAcquisition, recordAcquisition, recordAdVisit } from "../../../src/lib/ads/acquisition";
import { ensureAdDefaults } from "../../../src/lib/ads/accounts";
import type { Touch } from "../../../src/lib/ads/touch";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};
if (!(process.env.DATABASE_URL ?? "").startsWith("file:")) {
  console.error("Run against the stand's SQLite database (DATABASE_URL=file:…).");
  process.exit(2);
}

const touch = (t: Partial<Touch>): string => encodeURIComponent(JSON.stringify({ v: 1, t: Date.now() - 3 * 86400000, path: "/", ref: null, utm: {}, ids: {}, word: null, clicks: [], fbclid: null, ...t }));
const made: string[] = [];
async function company(name: string) {
  const o = await db.organization.create({ data: { name, slug: `first-ad-${name.toLowerCase().replace(/\W+/g, "-")}-${Date.now()}` }, select: { id: true } });
  made.push(o.id);
  return o.id;
}

async function main() {
  await ensureAdDefaults();
  const hvacCampaign = await db.adCampaign.findFirst({ where: { externalId: "220001" }, select: { id: true } });
  if (!hvacCampaign) throw new Error("Run the ad-accounts walk first (it reads campaign 220001 into the stand).");

  // 1 · the owner's scenario: HVAC ad (by Meta's own campaign id) → a Deck ad → signup.
  const a = await company("HVAC first");
  const r1 = await recordAcquisition(a, null, {
    firstTouch: touch({ utm: { utm_source: "fb", utm_medium: "paid", utm_campaign: "HVAC — heat pump load calc" }, ids: { campaign: "220001", adset: "330001", ad: "440001" }, word: "hvac", clicks: ["fbclid"], fbclid: "IwAR0x", path: "/?tool=hvac&jf_c=220001" }),
    utm: { utm_source: "ig", utm_medium: "paid", utm_campaign: "Deck Studio — 3D to permit" },
    landingTool: "deck",
    analytics: { distinctId: "ph-visitor-1" },
  });
  const acqA = await db.acquisition.findUnique({ where: { organizationId: a } });
  check("HVAC ad first: product HVAC, from the first ad", r1?.source === "first-touch" && acqA?.productKey === "hvac", acqA);
  check("…its ad account, campaign, ad set, ad and Pixel", acqA?.adAccountExternalId === "222222222" && acqA?.campaignExternalId === "220001" && acqA?.adsetExternalId === "330001" && acqA?.adExternalId === "440001" && acqA?.pixelId === "2222222222222222");
  check("…platform facebook, the visitor id, the first visit's time", acqA?.platform === "facebook" && acqA?.visitorId === "ph-visitor-1" && !!acqA?.firstVisitAt && acqA.firstVisitAt < acqA.registeredAt);
  const before = await db.adInteraction.findMany({ where: { organizationId: a } });
  check("…the Deck ad before signup kept apart as a later ad (Deck, by its campaign name)", before.length === 1 && before[0].kind === "before-signup" && before[0].productKey === "deck" && before[0].platform === "instagram", before);
  check("a second record for the same company changes nothing", (await recordAcquisition(a, null, { utm: { utm_source: "google" }, landingTool: "roof" })) === null && (await db.acquisition.count({ where: { organizationId: a } })) === 1 && (await db.acquisition.findUnique({ where: { organizationId: a } }))?.productKey === "hvac");
  // …uses Deck Studio, upgrades, starts on Roofing: none of it touches the row (B and C live elsewhere).
  await db.subscription.create({ data: { organizationId: a, plan: "PROFESSIONAL", status: "ACTIVE", provider: "MANUAL" } }).catch(() => undefined);
  await db.subscription.updateMany({ where: { organizationId: a }, data: { plan: "BUSINESS" } }).catch(() => undefined);
  const u = await db.user.create({ data: { email: `first-ad-${Date.now()}@qa.jobflex.test`, name: "First Ad", activeOrgId: a }, select: { id: true } });
  const roofVisit = await recordAdVisit(u.id, { v: 1, t: Date.now(), path: "/?tool=roof", ref: null, utm: { utm_source: "fb", utm_campaign: "Roof from an address" }, ids: {}, word: "roof", clicks: [], fbclid: null });
  const after = await db.acquisition.findUnique({ where: { organizationId: a } });
  check("…later a Roofing ad while signed in: kept as a later ad", roofVisit === "kept" && (await db.adInteraction.count({ where: { organizationId: a, kind: "signed-in", productKey: "roof" } })) === 1);
  check("…after the upgrade and the Roofing ad, the first ad is still HVAC, same campaign", after?.productKey === "hvac" && after?.campaignExternalId === "220001" && after?.registeredAt.getTime() === acqA?.registeredAt.getTime());
  check("…one company, one first-ad row", (await db.acquisition.count({ where: { organizationId: a } })) === 1);
  await db.user.delete({ where: { id: u.id } });

  // 2 · no first-ad cookie: the signup's own tags (the last ad), named so — the campaign by its name.
  const b = await company("Tags only");
  await recordAcquisition(b, null, { utm: { utm_source: "ig", utm_medium: "paid", utm_campaign: "Deck Studio — 3D to permit" }, landingIndustry: "Decking" });
  const acqB = await db.acquisition.findUnique({ where: { organizationId: b } });
  check("no first-ad cookie: the signup's tags, source signup-tags, Deck by the campaign's name", acqB?.source === "signup-tags" && acqB?.productKey === "deck" && acqB?.adAccountExternalId === "111111111", acqB);

  // 3 · nothing at all: unknown, never a guess.
  const c = await company("Nothing known");
  await recordAcquisition(c, null, {});
  const acqC = await db.acquisition.findUnique({ where: { organizationId: c } });
  check("nothing known: source unknown, no product", acqC?.source === "unknown" && acqC?.productKey === null, acqC);

  // 4 · a Google ad on the remodel hero: Remodeler by the landing word; no campaign read for it.
  const d = await company("Remodel by word");
  await recordAcquisition(d, null, { firstTouch: touch({ utm: { utm_source: "google", utm_campaign: "Kitchen remodel search" }, word: "kitchen-bath", clicks: ["gclid"] }) });
  const acqD = await db.acquisition.findUnique({ where: { organizationId: d } });
  check("a Google ad on the remodel hero: Remodeler, by the landing word", acqD?.productKey === "remodeler" && acqD?.platform === "google" && acqD?.campaignExternalId === null, acqD);

  // 5 · the signup's trade as it keeps it ("Kitchen & Bath") with no tags at all → Remodeler, but not called an ad.
  const e = await company("Trade only");
  await recordAcquisition(e, null, { landingIndustry: "Kitchen & Bath" });
  const acqE = await db.acquisition.findUnique({ where: { organizationId: e } });
  check("a landing trade with no ad tags: Remodeler, source unknown (not an ad)", acqE?.productKey === "remodeler" && acqE?.source === "unknown", acqE);

  // 6 · an admin's correction.
  const short = await correctAcquisition(b, { productKey: "fence" }, "admin-1", "no");
  check("a correction without a reason is refused", !short.ok);
  const fixed = await correctAcquisition(b, { productKey: "fence", utmSource: "ig" }, "admin-1", "The ad ran in the Fence account by mistake");
  const log = await db.acquisitionCorrection.findMany({ where: { acquisition: { organizationId: b } } });
  check("a correction changes the field and logs only what changed (utm_source was already ig)", fixed.ok && fixed.changed === 1 && log.length === 1 && log[0].field === "productKey" && log[0].before === "deck" && log[0].after === "fence" && log[0].byUserId === "admin-1", log);
  check("…and marks the row corrected", !!(await db.acquisition.findUnique({ where: { organizationId: b } }))?.correctedAt);
  check("an unknown product is refused", !(await correctAcquisition(b, { productKey: "nope" }, "admin-1", "testing a typo")).ok);

  // 7 · the real pending signup the first-ad walk left (its firstTouch read off the request by the server).
  const pendingFile = process.env.FIRST_AD_PENDING;
  if (pendingFile) {
    const tok = readFileSync(pendingFile, "utf8").trim();
    const row = await db.syncState.findUnique({ where: { key: `signup:${tok}` } });
    const rec = row ? JSON.parse(row.cursor) : null;
    const f = await company("From the walk");
    await recordAcquisition(f, null, { firstTouch: rec?.firstTouch, utm: rec?.utm, landingIndustry: rec?.landingIndustry, landingTool: rec?.landingTool, analytics: rec?.analytics });
    const acqF = await db.acquisition.findUnique({ where: { organizationId: f } });
    check("the walk's real sign-up: first ad HVAC (campaign 220001), the Deck ad kept apart", acqF?.source === "first-touch" && acqF?.productKey === "hvac" && acqF?.campaignExternalId === "220001" && (await db.adInteraction.count({ where: { organizationId: f, productKey: "deck" } })) === 1, acqF);
    check("…the walk's visitor id from PostHog's identity (when the stand has PostHog; else none)", acqF?.visitorId === (rec?.analytics?.distinctId ?? null));
  }
}

main()
  .catch((err) => {
    bad++;
    console.error(err);
  })
  .finally(async () => {
    await db.organization.deleteMany({ where: { id: { in: made } } }).catch(() => undefined);
    console.log(bad ? `\n${bad} FAILED` : "\nall good");
    await db.$disconnect();
    process.exit(bad ? 1 : 0);
  });
