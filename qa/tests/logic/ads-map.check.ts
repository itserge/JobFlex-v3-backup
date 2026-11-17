// The ads map (2026-11-17, multi-account plan part 5): Meta's region breakdown read and kept (lib/ads/sync readGeo),
// and the map's data (lib/ads/adsMap) — against the stand's database, its stand-in for Meta and the PostHog stand-in.
//   DATABASE_URL=file:<stand.db> META_GRAPH_HOST=http://127.0.0.1:4651 META_ADS_ACCESS_TOKEN=… META_AD_ACCOUNT_ID=… \
//   POSTHOG_HOST=http://127.0.0.1:4610 POSTHOG_PERSONAL_API_KEY=phx_stub POSTHOG_PROJECT_ID=1 \
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/ads-map.check.ts
// Wants the ad tables the ad-accounts walk leaves (Deck act_111111111 campaign 110001; HVAC act_222222222 campaign 220001).
import "../_lib/_server-only"; // `server-only` outside Next — see the file
import { db } from "../../../src/lib/db";
import { readGeo } from "../../../src/lib/ads/sync";
import { adsMapData } from "../../../src/lib/ads/adsMap";
import { stateCodeOf, STATE_NAMES } from "../../../src/lib/ads/shared";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 400)}`}`);
};
if (!(process.env.DATABASE_URL ?? "").startsWith("file:")) {
  console.error("Run against the stand.");
  process.exit(2);
}

async function main() {
  check("state names: Meta's names → codes; other countries' regions and Unknown → none", stateCodeOf("California") === "CA" && stateCodeOf("Washington") === "WA" && stateCodeOf("Ontario") === null && stateCodeOf("Unknown") === null && STATE_NAMES.DC === "District of Columbia");
  const deck = await db.adAccount.findFirst({ where: { externalId: "111111111" } });
  const hvac = await db.adAccount.findFirst({ where: { externalId: "222222222" } });
  if (!deck || !hvac) throw new Error("Run the ad-accounts walk first.");
  await db.adGeoStat.deleteMany({});
  await db.syncState.deleteMany({ where: { key: { startsWith: "adgeo:" } } });

  const g1 = await readGeo(deck.id);
  check("Deck's region breakdown read: 3 days × 5 regions", g1.ok && g1.rows === 15, g1);
  const rows = await db.adGeoStat.findMany({ where: { accountId: deck.id } });
  check("…kept with US codes; Ontario and Unknown kept as regions without a state", rows.filter((r) => r.state === "CA").length === 3 && rows.some((r) => r.region === "Ontario" && r.state === null) && rows.some((r) => r.region === "Unknown" && r.state === null));
  check("…California's spend in cents", rows.find((r) => r.state === "CA")?.spendCents === 6000);
  const g2 = await readGeo(deck.id);
  check("a second read the same day is skipped (once a day per account)", g2.ok && g2.skipped === true);
  const g3 = await readGeo(deck.id, { force: true });
  check("…forced: re-read, the same rows replaced, none doubled", g3.ok && (await db.adGeoStat.count({ where: { accountId: deck.id } })) === 15);
  await readGeo(hvac.id);
  check("HVAC's own key reads HVAC's geography (WA, OR)", (await db.adGeoStat.count({ where: { accountId: hvac.id } })) === 4);

  const map = await adsMapData("7");
  check("map data: ready, every product, every account", map.ready && map.products.some((p) => p.key === "remodeler") && map.accounts.some((a) => a.externalId === "222222222" && !!a.geoReadAt));
  check("…every campaign listed, with whether Meta gave it a geography", map.campaigns.find((c) => c.externalId === "110001")?.hasGeo === true && map.campaigns.find((c) => c.externalId === "110002")?.hasGeo === false && map.campaigns.some((c) => c.status === "ARCHIVED"));
  const wa = map.geo.filter((g) => g.state === "WA");
  check("…Meta's WA from two accounts' campaigns, summed over the range", wa.length === 2 && wa.reduce((s, g) => s + g.spendCents, 0) === 3 * 2500 + 2 * 4000, wa);
  check("…the off-map regions are there, not dropped", map.geo.some((g) => g.region === "Ontario") && map.geo.some((g) => g.region === "Unknown"));
  check("…visitors by product and state (PostHog stand-in: HVAC WA 40, campaign known)", map.visitors.some((v) => v.productKey === "hvac" && v.state === "WA" && v.visitors === 40 && !!v.campaignId) && map.visitors.some((v) => v.country === "CA" && v.state === null));
}

main()
  .catch((err) => {
    bad++;
    console.error(err);
  })
  .finally(async () => {
    console.log(bad ? `\n${bad} FAILED` : "\nall good");
    await db.$disconnect();
    process.exit(bad ? 1 : 0);
  });
