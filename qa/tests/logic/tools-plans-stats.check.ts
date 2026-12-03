// The new plans in the statistics (2026-11-17 — owner: "they sign up for Basic and then add the tools … make sure it
// recalculates all the statistics, especially the investors link"). Against the stand's database:
//   · lib/toolPlans/numbersServer toolsMonthlyCentsByOrg — a new-plans shop's whole monthly bill: plan + tools + people;
//   · lib/trialProjectionRead valueSignups — what the investor link, the Traffic sign-up cards and the Trial board read
//     for a trial's after-trial bill and a paying shop's month: the whole bill, not the plan line's price alone (and
//     never "unpriced"); a Classic shop priced exactly as before.
//   DATABASE_URL=file:<stand.db> npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/tools-plans-stats.check.ts
import "../_lib/_server-only"; // `server-only` outside Next — see the file
import { db } from "../../../src/lib/db";
import { toolsMonthlyCentsByOrg } from "../../../src/lib/toolPlans/numbersServer";
import { valueSignups } from "../../../src/lib/trialProjectionRead";
import { readToolCatalog } from "../../../src/lib/toolPlans/prices";
import { catalogToolsLines, lineMonthlyCents, yearlyToolsLines } from "../../../src/lib/toolPlans/numbers";
import { emptyToolsRecord, YEAR_MONTHS } from "../../../src/lib/toolPlans/shared";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${JSON.stringify(detail)}`}`);
};
if (!(process.env.DATABASE_URL ?? "").startsWith("file:")) {
  console.error("Run against the stand's SQLite database.");
  process.exit(2);
}
const made: string[] = [];
const keys: string[] = [];

async function main() {
  const cat = await readToolCatalog();
  const cents = (id: string) => cat.tools.find((t) => t.id === id)!.cents;
  const plan = (id: string) => cat.plans.find((p) => p.id === id)!;
  const since = new Date().toISOString();
  const mk = async (name: string, sub: { plan: string; status: string; provider?: string; stripePriceId?: string | null; trialEndsAt?: Date | null }, record: object | null) => {
    const o = await db.organization.create({ data: { name, slug: `tps-${name.toLowerCase().replace(/\W+/g, "-")}-${Date.now()}` }, select: { id: true, createdAt: true } });
    made.push(o.id);
    await db.subscription.create({ data: { organizationId: o.id, plan: sub.plan, status: sub.status, provider: sub.provider ?? "STRIPE", stripePriceId: sub.stripePriceId ?? null, trialEndsAt: sub.trialEndsAt ?? null, externalSubId: `sub_tps_${o.id}` } });
    if (record) { keys.push(`orgTools:${o.id}`); await db.syncState.create({ data: { key: `orgTools:${o.id}`, cursor: JSON.stringify(record) } }); }
    return o;
  };

  // A: Basic, a trial, Deck Studio as its main tool and Fence added — both on the bill when the trial ends.
  const recA = { ...emptyToolsRecord("basic", "deck"), lines: { deck: { itemId: "si_a1", cents: cents("deck"), since }, fence: { itemId: "si_a2", cents: cents("fence"), since } } };
  const a = await mk("Basic deck fence", { plan: "tools-basic", status: "TRIALING", stripePriceId: "price_tools_basic_stand", trialEndsAt: new Date(Date.now() + 4 * 86_400_000) }, recA);
  // B: Professional, paying, Roof its main tool + Smart CRM + Texting, 2 more people than the plan holds.
  const recB = { ...emptyToolsRecord("professional", "roof"), lines: { roof: { itemId: "si_b1", cents: cents("roof"), since }, smartcrm: { itemId: "si_b2", cents: cents("smartcrm"), since }, texting: { itemId: "si_b3", cents: cents("texting"), since } }, seat: { itemId: "si_b4", quantity: 2, cents: plan("professional").seatCents ?? 0 } };
  const b = await mk("Pro roof crm texting", { plan: "tools-professional", status: "ACTIVE", stripePriceId: "price_tools_pro_stand" }, recB);
  // C: Classic Professional — priced as before.
  const c = await mk("Classic pro", { plan: "PROFESSIONAL", status: "ACTIVE" }, null);

  const wantA = plan("basic").cents + cents("deck") + cents("fence");
  const wantB = catalogToolsLines(recB as never, "tools-professional", cat).reduce((n, l) => n + lineMonthlyCents(l), 0);
  const map = await toolsMonthlyCentsByOrg([{ organizationId: a.id, plan: "tools-basic" }, { organizationId: b.id, plan: "tools-professional" }, { organizationId: c.id, plan: "PROFESSIONAL" }]);
  check("Basic + Deck Studio + Fence: the whole bill", map.get(a.id) === wantA, { got: map.get(a.id), wantA });
  check("Professional + its tools + 2 more people: more than the plan alone", map.get(b.id) === wantB && wantB > plan("professional").cents + (plan("professional").seatCents ?? 0), { got: map.get(b.id), wantB });
  check("a Classic shop is not a new-plans shop", !map.has(c.id));

  const { values } = await valueSignups([
    { orgId: a.id, createdAt: a.createdAt, state: "trial", sub: { plan: "tools-basic", status: "TRIALING", trialEndsAt: new Date(Date.now() + 4 * 86_400_000), stripePriceId: "price_tools_basic_stand", externalSubId: `sub_tps_${a.id}`, provider: "STRIPE" } },
    { orgId: b.id, createdAt: b.createdAt, state: "paying", sub: { plan: "tools-professional", status: "ACTIVE", trialEndsAt: null, stripePriceId: "price_tools_pro_stand", externalSubId: `sub_tps_${b.id}`, provider: "STRIPE" } },
    { orgId: c.id, createdAt: c.createdAt, state: "paying", sub: { plan: "PROFESSIONAL", status: "ACTIVE", trialEndsAt: null, stripePriceId: null, externalSubId: `sub_tps_${c.id}`, provider: "STRIPE" } },
  ]);
  check("the investor link's trial value: Basic's trial priced at its whole after-trial bill (was unpriced)", values.get(a.id)?.monthlyCents === wantA, values.get(a.id));
  check("…a paying new-plans shop at its whole month", values.get(b.id)?.monthlyCents === wantB, values.get(b.id));
  const classic = (await db.pricingPlan.findUnique({ where: { slug: "professional" }, select: { priceCents: true } }).catch(() => null)) ?? (await db.pricingPlan.findFirst({ where: { slug: { equals: "PROFESSIONAL" } }, select: { priceCents: true } }).catch(() => null));
  check("…a Classic shop priced exactly as before (the plan's list price)", classic ? values.get(c.id)?.monthlyCents === classic.priceCents : values.get(c.id)?.monthlyCents == null, { got: values.get(c.id), classic });

  // D (2026-12-02, lib/yearlyPlans): Professional + Roof, BILLED BY THE YEAR — its plan price is one the record
  // remembers as a yearly one (lib/stripePriceCache's key). It pays ten months' price for the twelve, up front, so its
  // month is a twelfth of that year's bill — not the monthly list price it used to read at.
  const yearPrice = `price_tps_year_${Date.now()}`;
  const yearKey = `stripePrice:test:tps-check-${Date.now()}:YEAR:${plan("professional").cents * YEAR_MONTHS}`;
  keys.push(yearKey);
  await db.syncState.create({ data: { key: yearKey, cursor: yearPrice } });
  const recD = { ...emptyToolsRecord("professional", "roof"), lines: { roof: { itemId: "si_d1", cents: cents("roof"), since } } };
  const d = await mk("Pro roof yearly", { plan: "tools-professional", status: "ACTIVE", stripePriceId: yearPrice }, recD);
  const monthD = plan("professional").cents + cents("roof");
  // Line by line, as the subscribers read counts Stripe's own yearly lines: a twelfth of each line's year.
  const yearOf = (rec: object, slug: string) => yearlyToolsLines(catalogToolsLines(rec as never, slug, cat)).reduce((n, l) => n + lineMonthlyCents(l), 0);
  const wantD = yearOf(recD, "tools-professional");
  const yearMap = await toolsMonthlyCentsByOrg([{ organizationId: d.id, plan: "tools-professional", stripePriceId: yearPrice }, { organizationId: b.id, plan: "tools-professional", stripePriceId: "price_tools_pro_stand" }, { organizationId: a.id, plan: "tools-basic", yearly: true }]);
  check("a shop billed by the year reads at ten months' price over twelve, not its monthly list price", yearMap.get(d.id) === wantD && Math.abs(wantD - (monthD * YEAR_MONTHS) / 12) <= 1 && wantD < monthD, { got: yearMap.get(d.id), wantD, monthD });
  check("…a monthly shop's month is unchanged", yearMap.get(b.id) === wantB, { got: yearMap.get(b.id), wantB });
  check("…and a card-less trial's yearly pick, said outright, counts the same way", yearMap.get(a.id) === yearOf(recA, "tools-basic") && Math.abs(yearMap.get(a.id)! - (wantA * YEAR_MONTHS) / 12) <= 2, { got: yearMap.get(a.id), wantA });
  const yearValues = await valueSignups([{ orgId: d.id, createdAt: d.createdAt, state: "paying", sub: { plan: "tools-professional", status: "ACTIVE", trialEndsAt: null, stripePriceId: yearPrice, externalSubId: `sub_tps_${d.id}`, provider: "STRIPE" } }]);
  check("…the investors link, the Traffic cards and the Trial board value it as that twelfth", yearValues.values.get(d.id)?.monthlyCents === wantD, yearValues.values.get(d.id));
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
