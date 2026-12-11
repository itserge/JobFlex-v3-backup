// Yard and Lawn Works for a CLASSIC shop: the add-on line (owner, 2026-11-20 — "users that came before new sign up
// pricing just add it to their subscription as a tool to add $55"). The rules that need no database and no Stripe
// (lib/lawnAddon): the price per term and its words, how the line is told on a subscription — and that it is never
// taken for the plan's own line, so the plan a shop is on is read as before — what a stored record says, and that a
// record opens the tool only on the subscription it was bought on.
// The billing itself (add: the rest of the period charged at once, all or nothing; remove: Stripe's proration; a
// trial, a new-plan shop and an ended plan refused; the webhook's mirror; a change of term carried) is driven against
// a fake Stripe on the stand's database — .cache/lawn-addon-drive.ts, 29 checks, not part of this file.
//   npx tsx qa/tests/logic/lawn-addon.check.ts
import {
  LAWN_ADDON_CENTS,
  LAWN_ADDON_KIND,
  isLawnAddonLine,
  lawnAddonOn,
  lawnAddonTermCents,
  lawnAddonWords,
  lawnComesWithPlan,
  lawnTrialWords,
  parseLawnAddonRecord,
} from "../../../src/lib/lawnAddon";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DECK_ADDON_KIND, isAddonLine, isDeckAddonLine, planLine, planLines } from "../../../src/lib/deckAddon";
import { toolById, toolKind } from "../../../src/lib/toolPlans/shared";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail !== "" ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};
const line = (id: string, kind?: string): { id: string; price: { metadata: Record<string, string> } } => ({ id, price: { metadata: kind ? { jfKind: kind } : {} } });

console.log("── the price");
check("the add-on's list price is the tool's own: $55 a month", LAWN_ADDON_CENTS === 5500 && toolById("lawn").cents === LAWN_ADDON_CENTS);
check("a yearly plan pays ten months for twelve: $550", lawnAddonTermCents(5500, "YEAR") === 55000 && lawnAddonTermCents(5500, "MONTH") === 5500 && lawnAddonTermCents(5500) === 5500);
check("its words: $55/mo, $550/yr, $55/month, $550/year", lawnAddonWords(5500) === "$55/mo" && lawnAddonWords(55000, "YEAR") === "$550/yr" && lawnAddonWords(5500, "MONTH", true) === "$55/month" && lawnAddonWords(55000, "YEAR", true) === "$550/year");
check("a price with cents is said with them; thousands get a comma", lawnAddonWords(5999) === "$59.99/mo" && lawnAddonWords(120000, "YEAR") === "$1,200/yr");
check("the trial's line names the price after it", lawnTrialWords(5500) === "Included in your trial. After the trial, Yard and Lawn Works is a $55/mo add-on.");

console.log("── the line on a subscription");
check("the add-on is told by its price's kind, never by its amount", isLawnAddonLine(line("si_1", LAWN_ADDON_KIND)) && !isLawnAddonLine(line("si_2")) && !isLawnAddonLine(line("si_3", DECK_ADDON_KIND)) && !isLawnAddonLine(null) && !isLawnAddonLine({ price: null }));
check("it is not the new plans' tool line (a Classic shop's line and a tool's line are different kinds)", LAWN_ADDON_KIND !== toolKind("lawn") && !isLawnAddonLine(line("si_4", toolKind("lawn"))));
check("it is an add-on line like Deck Studio's", isAddonLine(line("si_1", LAWN_ADDON_KIND)) && isAddonLine(line("si_3", DECK_ADDON_KIND)) && !isDeckAddonLine(line("si_1", LAWN_ADDON_KIND)));
const items = [line("si_lawn", LAWN_ADDON_KIND), line("si_plan"), line("si_deck", DECK_ADDON_KIND)];
check("so the plan is still read off the plan's own line, wherever the add-on sits", planLines(items).length === 1 && planLine(items)?.id === "si_plan");
check("a subscription that is all add-ons still gives a first line (as before)", planLine([line("si_lawn", LAWN_ADDON_KIND)])?.id === "si_lawn");

console.log("── the record");
const rec = parseLawnAddonRecord(JSON.stringify({ subId: "sub_1", itemId: "si_1", interval: "YEAR", since: "2026-11-20T00:00:00.000Z", cents: 55000 }));
check("a stored record reads back: its subscription, its line, its term and its own price", rec?.subId === "sub_1" && rec.itemId === "si_1" && rec.interval === "YEAR" && rec.cents === 55000 && rec.since === "2026-11-20T00:00:00.000Z");
check("a record with no term is monthly; one with no price has none", parseLawnAddonRecord(JSON.stringify({ subId: "s", itemId: "i" }))?.interval === "MONTH" && !("cents" in (parseLawnAddonRecord(JSON.stringify({ subId: "s", itemId: "i", cents: 0 })) ?? { cents: 1 })));
check("a record that names no subscription or no line is no record", parseLawnAddonRecord(JSON.stringify({ subId: "", itemId: "i" })) === null && parseLawnAddonRecord(JSON.stringify({ subId: "s" })) === null && parseLawnAddonRecord("not json") === null && parseLawnAddonRecord(null) === null);
check("it opens the tool on the subscription it was bought on — never on another, never with none", lawnAddonOn(rec, "sub_1") && !lawnAddonOn(rec, "sub_2") && !lawnAddonOn(rec, null) && !lawnAddonOn(null, "sub_1"));

// A PLAN GIVEN BY HAND (2026-12-10: "check why yard and lawn doesn't work — 404"): the Subscription page said the tool
// was included while the tool's own page answered not-found, because only one of the two asked the rule.
check("a plan given by hand comes with the tool; a plan bought on Stripe, or one that names no provider, does not", lawnComesWithPlan({ provider: "MANUAL" }) && !lawnComesWithPlan({ provider: "STRIPE" }) && !lawnComesWithPlan({ provider: null }) && !lawnComesWithPlan({}));
{
  const billing = readFileSync(path.join(__dirname, "../../../src/lib/lawnAddonBilling.ts"), "utf8");
  const open = billing.slice(billing.indexOf("export async function classicLawnOpen"), billing.indexOf("export async function lawnAddonMonthCents"));
  const view = billing.slice(billing.indexOf("export async function lawnAddonView"));
  check("what opens the tool asks that rule — after a free or ended plan is turned away, with the provider read", /provider: true/.test(open) && /onFreePlan\(row\)\) return false;[\s\S]*if \(lawnComesWithPlan\(row\)\) return true;/.test(open));
  check("…and what the Subscription page says asks the same one, so the two cannot part again", /if \(lawnComesWithPlan\(row\)\) return \{ kind: "included" \};/.test(view) && !/provider === "MANUAL"/.test(billing));
  const door = readFileSync(path.join(__dirname, "../../../src/app/dashboard/lawn-estimator/lawn-gate.tsx"), "utf8");
  check("the page's door opens for whoever holds the tool before it thinks of an offer or a not-found", /if \(await lawnOpenFor\(user, organizationId\)\) return \{ kind: "open" \};[\s\S]*lawnAddonView\(organizationId\)/.test(door));
}

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
