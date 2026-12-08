// Meta's Conversions API — the server's own copy (lib/ads/capi, 2026-11-17, multi-account plan part 3), against the
// stand's database and its stand-in for Meta (META_GRAPH_HOST): the event goes to the company's BOUND Pixel
// (SyncState metaPixel:<org>, 2026-11-18 — the one its pages load) with that account's key and the browser's event id,
// once; only with marketing consent and with the account's server events on; a refused event
// is said on the account and may go again; the first paid invoice is a Purchase, a renewal is not.
//   DATABASE_URL=file:<stand.db> META_GRAPH_HOST=http://127.0.0.1:4651 META_ADS_ACCESS_TOKEN=… META_AD_ACCOUNT_ID=… \
//   CAPI_LOG=<the stand-in's capi.log> npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/capi-send.check.ts
// Wants the ad tables the ad-accounts walk leaves (HVAC act_222222222 with Pixel 2222222222222222 and its own key;
// act_333333333 with Pixel 3333333333333333, which the stand-in refuses). Makes its own companies and deletes them.
import "../_lib/_server-only"; // `server-only` outside Next — see the file
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { db } from "../../../src/lib/db";
import { capiPurchaseForInvoice, sendCapiEvent, type CapiVisitor } from "../../../src/lib/ads/capi";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 400)}`}`);
};
const LOG = process.env.CAPI_LOG ?? "";
if (!(process.env.DATABASE_URL ?? "").startsWith("file:") || !LOG || !process.env.META_GRAPH_HOST) {
  console.error("Run against the stand (DATABASE_URL=file:…, META_GRAPH_HOST, CAPI_LOG).");
  process.exit(2);
}
type Sent = { pixel: string; token: string; data: Array<Record<string, unknown> & { user_data: Record<string, unknown>; custom_data?: Record<string, unknown> }> };
const sent = (): Sent[] => (existsSync(LOG) ? readFileSync(LOG, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Sent) : []);
const sha = (s: string) => createHash("sha256").update(s.trim().toLowerCase()).digest("hex");
const visitor: CapiVisitor = { marketing: true, fbp: "fb.1.1763340000000.1234567890", fbc: "fb.1.1763340000000.IwAR0hvacTest", ip: "203.0.113.7", ua: "Mozilla/5.0 (stand)", url: "https://www.jobflex.app/dashboard" };

const made: string[] = [];
async function company(name: string, acquisition: { pixelId: string | null; productKey: string | null } | null, bound: string | null = acquisition?.pixelId ?? null) {
  const o = await db.organization.create({ data: { name, slug: `capi-${name.toLowerCase().replace(/\W+/g, "-")}-${Date.now()}` }, select: { id: true } });
  made.push(o.id);
  if (acquisition) await db.acquisition.create({ data: { organizationId: o.id, source: "first-touch", ...acquisition } });
  // The Pixel the company is bound to (lib/ads/visitorPixel) — what the server's copy follows since 2026-11-18.
  if (bound) await db.syncState.create({ data: { key: `metaPixel:${o.id}`, cursor: JSON.stringify({ px: bound, at: new Date().toISOString() }) } });
  return o.id;
}

async function main() {
  writeFileSync(LOG, "");
  const hvac = await db.adAccount.findFirst({ where: { externalId: "222222222" } });
  const roof = await db.adAccount.findFirst({ where: { externalId: "333333333" } });
  if (!hvac || !roof) throw new Error("Run the ad-accounts walk first.");
  await db.adAccount.updateMany({ where: { id: { in: [hvac.id, roof.id] } }, data: { capiEnabled: true, capiLastAt: null, capiLastError: null, capiLastEvent: null } });
  await db.adAccount.updateMany({ where: { externalId: "111111111" }, data: { capiEnabled: false } });

  // 1 · an HVAC company's sign-up → HVAC's Pixel, with the browser's id.
  const a = await company("HVAC co", { pixelId: "2222222222222222", productKey: "hvac" });
  const r1 = await sendCapiEvent({ event: "CompleteRegistration", eventId: `cr-${a}`, organizationId: a, email: "Owner@Example.com ", visitor });
  const s1 = sent();
  const e1 = s1[0]?.data[0];
  check("CompleteRegistration sent to HVAC's Pixel with HVAC's own key", r1 === "sent" && s1.length === 1 && s1[0].pixel === "2222222222222222" && s1[0].token === "hvac-own-key-0123456789abcdef", { r1, s1 });
  check("…the browser's event id, a website event with its page", e1?.event_id === `cr-${a}` && e1?.event_name === "CompleteRegistration" && e1?.action_source === "website" && e1?.event_source_url === "https://www.jobflex.app/dashboard");
  check("…email hashed (lower-cased, trimmed), never plain", JSON.stringify(e1?.user_data.em) === JSON.stringify([sha("owner@example.com")]) && !JSON.stringify(s1).includes("Owner@Example.com"));
  check("…fbp, fbc, IP, user agent, the company id hashed", e1?.user_data.fbp === visitor.fbp && e1?.user_data.fbc === visitor.fbc && e1?.user_data.client_ip_address === visitor.ip && e1?.user_data.client_user_agent === visitor.ua && JSON.stringify(e1?.user_data.external_id) === JSON.stringify([sha(a)]));
  check("the same event again: not sent twice", (await sendCapiEvent({ event: "CompleteRegistration", eventId: `cr-${a}`, organizationId: a, email: "owner@example.com", visitor })) === "already" && sent().length === 1);
  const st = await sendCapiEvent({ event: "StartTrial", eventId: `st-${a}`, organizationId: a, email: "owner@example.com", visitor, custom: { value: 99, currency: "USD", predicted_ltv: 1188, content_name: "professional" } });
  const e2 = sent()[1]?.data[0];
  check("StartTrial with its value, to the same Pixel", st === "sent" && e2?.event_id === `st-${a}` && e2?.custom_data?.value === 99 && e2?.custom_data?.currency === "USD" && sent()[1].pixel === "2222222222222222", e2);
  check("the account says what it sent last", (await db.adAccount.findUnique({ where: { id: hvac.id } }))?.capiLastEvent === "StartTrial");

  // 2 · the first paid invoice → Purchase (Stripe has no browser: what the first event kept); a renewal → nothing.
  await db.subscription.create({ data: { organizationId: a, plan: "PROFESSIONAL", status: "ACTIVE", provider: "STRIPE", externalSubId: `sub_capi_${Date.now()}` } });
  const subId = (await db.subscription.findUnique({ where: { organizationId: a } }))!.externalSubId as string;
  check("a $0 trial invoice is not a Purchase", (await capiPurchaseForInvoice({ id: "in_zero", amount_paid: 0, currency: "usd", subscriptionId: subId })) === "skipped");
  const p1 = await capiPurchaseForInvoice({ id: "in_first", amount_paid: 9900, currency: "usd", subscriptionId: subId });
  const e3 = sent()[2]?.data[0];
  check("the first paid invoice: Purchase, $99.00 USD, id pu-<invoice>", p1 === "sent" && e3?.event_name === "Purchase" && e3?.event_id === "pu-in_first" && e3?.custom_data?.value === 99 && e3?.custom_data?.currency === "USD", { p1, e3 });
  check("…a system event carrying what the sign-up's event kept (email hash, fbp, IP)", e3?.action_source === "system_generated" && JSON.stringify(e3?.user_data.em) === JSON.stringify([sha("owner@example.com")]) && e3?.user_data.fbp === visitor.fbp && e3?.user_data.client_ip_address === visitor.ip);
  check("a renewal: no second Purchase", (await capiPurchaseForInvoice({ id: "in_second", amount_paid: 9900, currency: "usd", subscriptionId: subId })) === "already" && sent().length === 3);

  // 3 · no consent → nothing sent, nothing kept.
  const b = await company("No consent", { pixelId: "2222222222222222", productKey: "hvac" });
  check("no marketing consent: nothing sent", (await sendCapiEvent({ event: "CompleteRegistration", eventId: `cr-${b}`, organizationId: b, email: "x@example.com", visitor: { ...visitor, marketing: false } })) === "skipped" && sent().length === 3);
  check("…and nothing kept for later", !(await db.organization.findUnique({ where: { id: b }, select: { metaSignupJson: true } }))?.metaSignupJson);

  // 4 · server events off on the company's Pixel's account (the Deck account, the default) → nothing.
  const c = await company("Deck default", null);
  check("no first ad → the Deck account, whose server events are off: nothing", (await sendCapiEvent({ event: "CompleteRegistration", eventId: `cr-${c}`, organizationId: c, email: "d@example.com", visitor })) === "skipped" && sent().length === 3);
  await db.adAccount.updateMany({ where: { externalId: "111111111" }, data: { capiEnabled: true } });
  const c2 = await sendCapiEvent({ event: "CompleteRegistration", eventId: `cr-${c}`, organizationId: c, email: "d@example.com", visitor });
  check("…turned on: to the Deck Pixel with JobFlex's key", c2 === "sent" && sent()[3]?.pixel === "1086396204114658" && sent()[3]?.token === process.env.META_ADS_ACCESS_TOKEN);
  await db.adAccount.updateMany({ where: { externalId: "111111111" }, data: { capiEnabled: false } });

  // 5 · Meta refuses → said on the account, and the next due moment may try again.
  const d = await company("Roof refused", { pixelId: "3333333333333333", productKey: "roof" });
  const f1 = await sendCapiEvent({ event: "StartTrial", eventId: `st-${d}`, organizationId: d, email: "r@example.com", visitor });
  const roofAfter = await db.adAccount.findUnique({ where: { id: roof.id } });
  check("Meta refuses: failed, the reason on the account", f1 === "failed" && /refuses the event/.test(roofAfter?.capiLastError ?? ""), roofAfter?.capiLastError);
  check("…and not marked sent, so it can go again", !(await db.syncState.findUnique({ where: { key: `capi:StartTrial:${d}` } })));

  // 5b · the binding wins over the first ad: a company whose first ad was HVAC's but who is bound to the Deck Pixel.
  await db.adAccount.updateMany({ where: { externalId: "111111111" }, data: { capiEnabled: true } });
  const g = await company("Bound to Deck", { pixelId: "2222222222222222", productKey: "hvac" }, "1086396204114658");
  const g1 = await sendCapiEvent({ event: "CompleteRegistration", eventId: `cr-${g}`, organizationId: g, email: "g@example.com", visitor });
  check("the bound Pixel wins over the first ad's", g1 === "sent" && sent().at(-1)?.pixel === "1086396204114658", sent().at(-1));
  await db.adAccount.updateMany({ where: { externalId: "111111111" }, data: { capiEnabled: false } });

  // 6 · our own companies never.
  const e = await company("Internal", { pixelId: "2222222222222222", productKey: "hvac" });
  await db.organization.update({ where: { id: e }, data: { isInternal: true } });
  check("an internal company: nothing", (await sendCapiEvent({ event: "CompleteRegistration", eventId: `cr-${e}`, organizationId: e, email: "i@example.com", visitor })) === "skipped");
}

main()
  .catch((err) => {
    bad++;
    console.error(err);
  })
  .finally(async () => {
    await db.syncState.deleteMany({ where: { OR: made.map((id) => ({ key: { endsWith: `:${id}` } })) } }).catch(() => undefined);
    await db.organization.deleteMany({ where: { id: { in: made } } }).catch(() => undefined);
    console.log(bad ? `\n${bad} FAILED` : "\nall good");
    await db.$disconnect();
    process.exit(bad ? 1 : 0);
  });
