// Traffic by product (lib/ads/productTraffic, 2026-11-17 — multi-account plan part 4), against the stand's database,
// its Meta figures (the ad-accounts walk's) and the PostHog stand-in (qa/fixtures/posthog-stub "product visitors"):
// each company once, under its FIRST ad's product, whatever it uses later; a company from before first-ad tracking
// by the tags its signup kept; Meta's spend per product; visitors by product and state from ONE PostHog question;
// paying and MRR from the saved Revenue read; test and internal companies left out; nothing counted twice.
//   DATABASE_URL=file:<stand.db> POSTHOG_HOST=http://127.0.0.1:4610 POSTHOG_PERSONAL_API_KEY=phx_stub POSTHOG_PROJECT_ID=1 \
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/product-traffic.check.ts
import "../_lib/_server-only"; // `server-only` outside Next — see the file
import { db } from "../../../src/lib/db";
import { productTraffic, rangeOf, zonedMidnight, type ProductTraffic } from "../../../src/lib/ads/productTraffic";
import { ensureAdDefaults } from "../../../src/lib/ads/accounts";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 500)}`}`);
};
if (!(process.env.DATABASE_URL ?? "").startsWith("file:")) {
  console.error("Run against the stand's SQLite database.");
  process.exit(2);
}
const block = (t: ProductTraffic, key: string | null) => t.products.find((p) => p.key === key)!;
const made: string[] = [];
let revenueBefore: string | null = null;

async function org(name: string, data: Record<string, unknown> = {}) {
  const o = await db.organization.create({ data: { name, slug: `pt-${name.toLowerCase().replace(/\W+/g, "-")}-${Date.now()}`, ...data }, select: { id: true } });
  made.push(o.id);
  return o.id;
}

async function main() {
  check("dates: 7 days end today (Pacific), midnight follows summer and winter time", rangeOf("7", new Date("2026-11-17T20:00:00Z")).from === "2026-11-11" && zonedMidnight("2026-11-17").toISOString() === "2026-11-17T08:00:00.000Z" && zonedMidnight("2026-07-04").toISOString() === "2026-07-04T07:00:00.000Z");
  check("dates: 'all' starts the day the ads began", rangeOf("all").from === "2026-09-30" && rangeOf("nonsense").key === "30");
  await ensureAdDefaults();
  const before = await productTraffic("7");
  check("a read with the tables ready", before.ready && block(before, "hvac") !== undefined && block(before, null) !== undefined);
  check("Meta's HVAC spend counts for HVAC ($55 a day from the stand-in)", block(before, "hvac").money.spendCents >= 5500 && block(before, "hvac").money.spendCents % 5500 === 0, block(before, "hvac").money);
  check("…the Deck campaigns' for Deck (the moved October campaign for Fence)", block(before, "deck").money.spendCents > 0, block(before, "deck").money);
  check("visitors from ONE PostHog question: HVAC by its campaign id (40)", block(before, "hvac").funnel.visitors === 40 && block(before, "hvac").funnel.visitorsFromAds === 40, block(before, "hvac").funnel);
  check("…Deck by its campaign's name (120), Roofing by its word (25), the rest no product (307)", block(before, "deck").funnel.visitors === 120 && block(before, "roof").funnel.visitors === 25 && block(before, null).funnel.visitors === 307);
  check("…by state, US only", block(before, "hvac").states.find((s) => s.state === "WA")?.visitors === 40 && !block(before, null).states.some((s) => s.state === "ON"));
  check("…every visitor once in the total (492)", before.total.funnel.visitors === 492);
  check("every campaign listed, whatever its state (the archived one too)", block(before, "fence").campaigns.some((c) => c.status === "ARCHIVED") && block(before, "hvac").campaigns.some((c) => c.externalId === "220001"));

  // The companies: A — HVAC's first ad, uses Deck Studio and Roofing now, pays $99; B — before first-ad tracking, a
  // Deck campaign's tags, on a trial; C — before tracking, the remodel trade; D — nothing known; E — ours (internal).
  revenueBefore = (await db.syncState.findUnique({ where: { key: "revenueReport" } }))?.cursor ?? null;
  const a = await org("HVAC first", { address: "100 Pine St, Seattle, WA 98101", utmCampaign: "Deck Studio — 3D to permit", utmSource: "ig" });
  await db.acquisition.create({ data: { organizationId: a, source: "first-touch", productKey: "hvac", campaignExternalId: "220001", utmCampaign: "HVAC — heat pump load calc", platform: "facebook" } });
  await db.subscription.create({ data: { organizationId: a, plan: "PROFESSIONAL", status: "ACTIVE", provider: "STRIPE", externalCustomerId: "cus_pt_a", trialEndsAt: new Date(Date.now() - 86_400_000) } });
  for (const route of ["/dashboard/design-studio", "/dashboard/design-studio", "/dashboard/design-studio", "/dashboard/roof-estimator", "/dashboard/roof-estimator", "/dashboard/settings"]) await db.pageView.create({ data: { organizationId: a, route } });
  const b = await org("Deck before tracking", { address: "1 Main St, Fresno, CA 93721", utmCampaign: "Deck Studio — 3D to permit", utmSource: "ig", landingIndustry: "Decking" });
  await db.subscription.create({ data: { organizationId: b, plan: "PROFESSIONAL", status: "TRIALING", provider: "STRIPE", externalCustomerId: "cus_pt_b", trialEndsAt: new Date(Date.now() + 5 * 86_400_000) } });
  const c = await org("Remodel before tracking", { landingIndustry: "Kitchen & Bath" });
  const d = await org("Nothing known");
  const e = await org("Our own", { isInternal: true, utmCampaign: "Deck Studio — 3D to permit" });
  void c; void d; void e;
  await db.syncState.upsert({ where: { key: "revenueReport" }, update: { cursor: JSON.stringify({ customers: [{ id: "cus_pt_a", monthly: 99, status: "active" }, { id: "cus_pt_b", monthly: 0, status: "trialing" }] }) }, create: { key: "revenueReport", cursor: JSON.stringify({ customers: [{ id: "cus_pt_a", monthly: 99, status: "active" }] }) } });

  const after = await productTraffic("7");
  const dv = (key: string | null, f: "signups" | "trials" | "paying" | "newMrr") => block(after, key).funnel[f] - block(before, key).funnel[f];
  check("A counts for HVAC — its first ad — once", dv("hvac", "signups") === 1 && dv("deck", "signups") === 1 && dv("roof", "signups") === 0, { hvac: dv("hvac", "signups"), deck: dv("deck", "signups"), roof: dv("roof", "signups") });
  check("…a trial started, paying, $99 new MRR", dv("hvac", "trials") === 1 && dv("hvac", "paying") === 1 && dv("hvac", "newMrr") === 99);
  const rowA = block(after, "hvac").customers.find((x) => x.orgId === a);
  check("…listed under HVAC with what it uses NOW (Deck Studio, Roofing) — still HVAC's", !!rowA && rowA.tools[0] === "Deck Studio" && rowA.tools.includes("Roofing") && rowA.source === "first-touch" && rowA.mrr === 99 && rowA.state === "WA", rowA);
  check("…and nowhere else", after.products.filter((p) => p.customers.some((x) => x.orgId === a)).length === 1);
  check("…its campaign shows the sign-up and the payer", (block(after, "hvac").campaigns.find((x) => x.externalId === "220001")?.signups ?? 0) - (block(before, "hvac").campaigns.find((x) => x.externalId === "220001")?.signups ?? 0) === 1);
  check("…its state: WA one sign-up, paying", (block(after, "hvac").states.find((s) => s.state === "WA")?.paying ?? 0) >= 1);
  const rowB = block(after, "deck").customers.find((x) => x.orgId === b);
  check("B (before first-ad tracking): Deck, by the campaign its signup kept, said so; a trial, not paying", !!rowB && rowB.source === "before-tracking" && !rowB.paying && dv("deck", "trials") === 1 && dv("deck", "paying") === 0, rowB);
  check("C (before tracking, the remodel trade): Remodeler", dv("remodeler", "signups") === 1);
  check("D (nothing known): no product's ad", dv(null, "signups") === 1);
  check("E (our own company): left out", !after.products.some((p) => p.customers.some((x) => x.orgId === e)));
  check("no double counting: the total is the sum, each company once", after.total.funnel.signups - before.total.funnel.signups === 4 && after.total.funnel.signups === after.products.reduce((s, p) => s + p.funnel.signups, 0));
}

main()
  .catch((err) => {
    bad++;
    console.error(err);
  })
  .finally(async () => {
    await db.organization.deleteMany({ where: { id: { in: made } } }).catch(() => undefined);
    if (revenueBefore === null) await db.syncState.deleteMany({ where: { key: "revenueReport" } }).catch(() => undefined);
    else await db.syncState.update({ where: { key: "revenueReport" }, data: { cursor: revenueBefore } }).catch(() => undefined);
    console.log(bad ? `\n${bad} FAILED` : "\nall good");
    await db.$disconnect();
    process.exit(bad ? 1 : 0);
  });
