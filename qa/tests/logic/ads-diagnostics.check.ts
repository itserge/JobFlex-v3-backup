// Tracking checks (lib/ads/diagnostics, 2026-11-17 — multi-account plan part 6), against the stand's database: an
// expired key and a Pixel that can't be read are "bad"; a product with no account and server events off are only
// noted; recent sign-ups by how their first ad is known; Meta sign-ups without Meta's ids; campaign names no read
// campaign has; the server events sent in 30 days against the sign-ups whose Pixel has them on.
//   DATABASE_URL=file:<stand.db> npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/ads-diagnostics.check.ts
// Wants the ad tables the ad-accounts walk leaves (act_333333333 expired with Pixel 3333333333333333 unreadable).
import "../_lib/_server-only"; // `server-only` outside Next — see the file
import { db } from "../../../src/lib/db";
import { diagnostics } from "../../../src/lib/ads/diagnostics";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 500)}`}`);
};
if (!(process.env.DATABASE_URL ?? "").startsWith("file:")) {
  console.error("Run against the stand's SQLite database.");
  process.exit(2);
}
const made: string[] = [];
const keys: string[] = [];

async function main() {
  const before = await diagnostics();
  check("a read with the tables ready", before.ready && before.accounts.length >= 2);
  const roof = before.checks.filter((c) => /act_333333333|Roofing/.test(c.text));
  check("the expired key and the unreadable Pixel are bad, with what to do", roof.some((c) => c.level === "bad" && /expired/.test(c.text) && !!c.fix) && roof.some((c) => c.level === "bad" && /can't be read/.test(c.text)), roof);
  check("a product with no account of its own is only noted", before.checks.some((c) => c.level === "ok" && /Landscaping Estimator: no Meta account/.test(c.text)));
  check("bad before warn before fine", before.checks.findIndex((c) => c.level !== "bad") >= before.checks.filter((c) => c.level === "bad").length - 0 && before.checks.findIndex((c) => c.level === "ok") > before.checks.findLastIndex((c) => c.level === "warn"));

  const hvac = await db.adAccount.findFirst({ where: { externalId: "222222222" } });
  await db.adAccount.update({ where: { id: hvac!.id }, data: { capiEnabled: true, capiLastError: null } });
  const mk = async (name: string, acq: Record<string, unknown> | null, utmCampaign: string | null = null) => {
    const o = await db.organization.create({ data: { name, slug: `diag-${name.toLowerCase().replace(/\W+/g, "-")}-${Date.now()}`, utmCampaign }, select: { id: true } });
    made.push(o.id);
    if (acq) await db.acquisition.create({ data: { organizationId: o.id, ...(acq as { source: string }) } });
    return o.id;
  };
  const a = await mk("Meta with ids", { source: "first-touch", platform: "facebook", campaignExternalId: "220001", utmCampaign: "HVAC — heat pump load calc", pixelId: "2222222222222222", productKey: "hvac" });
  await mk("Meta without ids", { source: "first-touch", platform: "instagram", utmCampaign: "Deck Studio — 3D to permit", productKey: "deck" });
  await mk("Unknown one", { source: "unknown" });
  await mk("Old tags", null, "Spring promo that nobody reads");
  keys.push(`capi:CompleteRegistration:${a}`);
  await db.syncState.create({ data: { key: keys[0], cursor: new Date().toISOString() } });

  const after = await diagnostics();
  const d = (k: string) => (after.attribution.bySource[k] ?? 0) - (before.attribution.bySource[k] ?? 0);
  check("recent sign-ups by how their first ad is known", d("first-touch") === 2 && d("unknown") === 1 && d("before-tracking") === 1, after.attribution.bySource);
  check("Meta sign-ups without Meta's ids, counted and said", after.attribution.metaWithoutIds - before.attribution.metaWithoutIds === 1 && after.checks.some((c) => /without Meta's campaign ids/.test(c.text) && /Links for your ads/.test(c.fix ?? "")));
  check("a campaign name no read campaign has, listed", after.attribution.unmatched.some((u) => u.name === "Spring promo that nobody reads"));
  check("server events sent: one CompleteRegistration; the HVAC sign-up counts as eligible", (after.events.sent.CompleteRegistration ?? 0) - (before.events.sent.CompleteRegistration ?? 0) === 1 && after.events.eligibleSignups - before.events.eligibleSignups >= 1);
  check("an account's health row carries its reads, Pixel, server events and geography", after.accounts.some((x) => x.externalId === "222222222" && x.capiEnabled && x.pixelId === "2222222222222222" && Array.isArray(x.log)));
}

main()
  .catch((err) => {
    bad++;
    console.error(err);
  })
  .finally(async () => {
    await db.syncState.deleteMany({ where: { key: { in: keys } } }).catch(() => undefined);
    await db.organization.deleteMany({ where: { id: { in: made } } }).catch(() => undefined);
    console.log(bad ? `\n${bad} FAILED` : "\nall good");
    await db.$disconnect();
    process.exit(bad ? 1 : 0);
  });
