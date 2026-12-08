// A Complimentary company's road to a paid plan, as Admin → User activity tells it (2026-11-23, lib/compPlan/journey):
// where it stands (still free · bought a plan in its free days · paying · overdue · ended · set by support), when it
// bought and how long after signing up free, when the card was first charged, and the trail's steps — every purchase
// said to be from the free account.
//   NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/comp-journey.check.ts
import { COMP_TAG_WORDS, FROM_FREE, compJourney, compSteps, daysToBuyWords, isCompTrailKind, type CompSubRow } from "../../../src/lib/compPlan/journey";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};

const now = new Date("2026-12-10T18:00:00Z");
const since = "2026-11-21T17:00:00.000Z";
const compRow: CompSubRow = { plan: "COMPLIMENTARY", status: "FREE", provider: "MANUAL", externalSubId: null, externalCustomerId: null, trialEndsAt: null, canceledAt: null };
const stripe = (over: Partial<CompSubRow>): CompSubRow => ({ plan: "tools-professional", status: "ACTIVE", provider: "STRIPE", externalSubId: "sub_1", externalCustomerId: "cus_1", trialEndsAt: null, canceledAt: null, ...over });
const money = (c: number) => `$${(c / 100).toFixed(2)}`;

// ── where it stands ──
const free = compJourney({ since, sub: compRow, now });
check("still on the sign-up's row = still free, nothing bought", free.stage === "free" && !free.bought && free.boughtAt === null && free.daysToBuy === null, free);
check("no row at all = still free", compJourney({ since, sub: null, now }).stage === "free");
check("still free reads 'Still free'", free.label === "Still free" && free.tone === "mute");

const trial = compJourney({ since, paidAt: "2026-11-26T20:00:00.000Z", sub: stripe({ status: "trialing", trialEndsAt: new Date("2026-12-12T20:00:00Z") }), now });
check("a card plan in its free days = trial, bought", trial.stage === "trial" && trial.bought && trial.label.startsWith("Bought a plan"), trial);
check("bought 5 days after signing up free", trial.daysToBuy === 5, trial.daysToBuy);
check("in its free days it is not paying yet", trial.payingSince === null);
check("the free days' end is kept", trial.trialEndsAt === "2026-12-12T20:00:00.000Z");

const paidAfterTrial = compJourney({ since, paidAt: "2026-11-26T20:00:00.000Z", sub: stripe({ trialEndsAt: "2026-12-03T20:00:00.000Z" }), now });
check("active after its free days = paying", paidAfterTrial.stage === "paying" && paidAfterTrial.tone === "ok" && paidAfterTrial.label === "Paying");
check("paying since the free days ended", paidAfterTrial.payingSince === "2026-12-03T20:00:00.000Z", paidAfterTrial.payingSince);

const paidNoTrial = compJourney({ since, paidAt: "2026-11-30T10:00:00.000Z", sub: stripe({}), now });
check("active with no free days = paying since the purchase", paidNoTrial.payingSince === "2026-11-30T10:00:00.000Z" && paidNoTrial.daysToBuy === 8, paidNoTrial);

const earlyEnd = compJourney({ since, paidAt: "2026-11-30T10:00:00.000Z", sub: stripe({ trialEndsAt: "2026-12-20T00:00:00.000Z" }), now });
check("active while the free days had not run out (ended early) = paying since the purchase", earlyEnd.stage === "paying" && earlyEnd.payingSince === "2026-11-30T10:00:00.000Z", earlyEnd);

const overdue = compJourney({ since, paidAt: "2026-11-26T20:00:00.000Z", sub: stripe({ status: "PAST_DUE", trialEndsAt: "2026-12-03T20:00:00.000Z" }), now });
check("a bill that did not go through = overdue, still a buyer", overdue.stage === "overdue" && overdue.bought && overdue.tone === "bad" && overdue.payingSince === "2026-12-03T20:00:00.000Z", overdue);

const ended = compJourney({ since, paidAt: "2026-11-26T20:00:00.000Z", sub: stripe({ status: "CANCELED", canceledAt: "2026-12-05T00:00:00.000Z", trialEndsAt: "2026-12-03T20:00:00.000Z" }), now });
check("a paid plan that ended = ended, still counted as bought", ended.stage === "ended" && ended.bought && ended.endedAt === "2026-12-05T00:00:00.000Z" && ended.payingSince === null, ended);
check("a plan ended into the mirror's FREE status = ended", compJourney({ since, paidAt: "2026-11-26T20:00:00.000Z", sub: stripe({ status: "FREE" }), now }).stage === "ended");

const given = compJourney({ since, paidAt: "2026-11-26T20:00:00.000Z", sub: { ...compRow, plan: "tools-professional", status: "ACTIVE", provider: "MANUAL" }, now });
check("a plan set by support (no Stripe ids) = given, NOT a purchase", given.stage === "given" && !given.bought && given.boughtAt === null, given);

const before = compJourney({ since, paidAt: null, sub: stripe({}), now });
check("bought before the moment was kept: a buyer with no date", before.bought && before.boughtAt === null && before.daysToBuy === null && before.payingSince === null, before);

check("the same day reads as such", compJourney({ since, paidAt: "2026-11-21T23:00:00.000Z", sub: stripe({}), now }).daysToBuy === 0 && daysToBuyWords(0) === "the same day it signed up free");
check("1 day / 12 days words", daysToBuyWords(1) === "1 day after signing up free" && daysToBuyWords(12) === "12 days after signing up free");
check("a purchase stamped before the sign-up never counts negative days", compJourney({ since, paidAt: "2026-11-20T00:00:00.000Z", sub: stripe({}), now }).daysToBuy === 0);

// ── the trail's steps ──
const freeSteps = compSteps({ since, journey: free, planWords: null, monthlyCents: null, money });
check("still free: one step, signing up free", freeSteps.length === 1 && freeSteps[0].kind === "COMP_CLAIMED" && freeSteps[0].at === since, freeSteps);
check("the sign-up step says no card", /no card/.test(freeSteps[0].summary));

const paySteps = compSteps({ since, journey: paidAfterTrial, planWords: "Professional + Deck Studio", monthlyCents: 12900, money, roofBuys: [{ at: "2026-12-01T00:00:00.000Z", cents: 3900, reports: 5 }] });
const kinds = paySteps.map((s) => s.kind);
check("a buyer's steps: signed up, bought, paying, roof report", JSON.stringify(kinds) === JSON.stringify(["COMP_CLAIMED", "COMP_BOUGHT", "COMP_PAYING", "COMP_ROOF"]), kinds);
const buy = paySteps.find((s) => s.kind === "COMP_BOUGHT")!;
check("the purchase is said to be from the free account", buy.summary.startsWith(FROM_FREE), buy.summary);
check("the purchase names the plan and how long after signing up free", buy.summary.includes("Professional + Deck Studio") && buy.summary.includes("5 days after signing up free"), buy.summary);
check("the purchase names the free days' end", /free days until Dec 3/.test(buy.summary), buy.summary);
const pay = paySteps.find((s) => s.kind === "COMP_PAYING")!;
check("becoming a paying customer is said to be from the free account, with the bill", pay.summary.startsWith(FROM_FREE) && pay.summary.includes("$129.00 a month") && pay.summary.includes("after the free days"), pay.summary);
check("the roof report is said to be from the free account", paySteps.find((s) => s.kind === "COMP_ROOF")!.summary === `${FROM_FREE}: bought 5 Instant roof reports — $39.00`);
check("one roof report reads 'an Instant roof report'", compSteps({ since, journey: free, planWords: null, monthlyCents: null, money, roofBuys: [{ at: since, cents: 999, reports: 1 }] })[1].summary.endsWith("bought an Instant roof report — $9.99"));
check("a roof buy with no money or no date is no step", compSteps({ since, journey: free, planWords: null, monthlyCents: null, money, roofBuys: [{ at: since, cents: 0, reports: 1 }, { at: "nope", cents: 999, reports: 1 }] }).length === 1);
check("every purchase step carries the words, every time", paySteps.filter((s) => s.kind !== "COMP_CLAIMED").every((s) => s.summary.startsWith(FROM_FREE)));

const endSteps = compSteps({ since, journey: ended, planWords: null, monthlyCents: null, money });
check("an ended plan's steps: signed up, bought a paid plan, ended", JSON.stringify(endSteps.map((s) => s.kind)) === JSON.stringify(["COMP_CLAIMED", "COMP_BOUGHT", "COMP_ENDED"]), endSteps);
check("with no plan words it says 'bought a paid plan'", endSteps[1].summary.includes("bought a paid plan"));
check("an ended plan says it is back on the free plan", /back on the free Complimentary plan/.test(endSteps[2].summary));
check("no date kept = no purchase step (never a made-up moment)", compSteps({ since, journey: before, planWords: "Professional", monthlyCents: 9500, money }).length === 1);
check("a support-set plan has no purchase step", compSteps({ since, journey: given, planWords: "Professional", monthlyCents: null, money }).length === 1);

// ── kinds and tags ──
check("the trail kinds are known", ["COMP_CLAIMED", "COMP_BOUGHT", "COMP_PAYING", "COMP_ENDED", "COMP_ROOF"].every(isCompTrailKind) && !isCompTrailKind("SENT") && !isCompTrailKind("SCREEN"));
check("the tags' words", COMP_TAG_WORDS.comp === "Complimentary" && COMP_TAG_WORDS["from-comp"] === "From Complimentary");

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
