// Admin → User activity: what a trail row is and what it counts as (lib/adminActivityTrail, 2026-12-07 — owner: "the
// history shows what they do, but the summary shows accepted and 0 sent, 0 created … an accurate count and an accurate
// activity"). Every sentence an estimator writes is pinned here, and a new writer fails the last section until its
// sentence is filed in the lib.
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/admin-activity-trail.check.ts
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { estimateSplit, estimateStep, estimateTrade, foldBursts, isChangeOrderDraft, madeEstimate, madeEstimateWhere, trailGroup, trailVerb, type BurstRow, type TrailRow } from "../../../src/lib/adminActivityTrail";

let bad = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || !detail ? "" : ` — ${detail}`}`);
};
const row = (kind: string, summary: string, on: Partial<TrailRow> = {}): TrailRow => ({ kind, summary, proposalId: null, leadId: null, clientId: null, ...on });

// ── every sentence filed under the kind ESTIMATE, as its writer writes it ──
console.log("── the kind ESTIMATE, sentence by sentence");
const SENTENCES: Array<[string, "made" | "tabled" | "repriced" | "other", string]> = [
  // actions/fenceEstimator, actions/roofEstimator (the AI estimators), lib/deck, lib/lawn, actions/designStudio
  ["Priced a fence estimate — 120 ft of 6-ft cedar, 2 gates, $8,400", "made", "fence"],
  ["Priced a roof estimate at 12 Oak St — 24 squares, $18,000", "made", "roof"],
  ["Priced a deck — 14 ft × 10 ft deck · 140 sq ft · 2 ft high · Cedar, $6,400", "made", "deck"],
  ["Priced a lawn — 5 Elm St, $320", "made", "lawn"],
  ["Priced a kitchen design — Galley, $14,000", "made", "kitchen"],
  // actions/ai, lib/estimate/convertCore (Smart Proposal, the video and the blueprint estimator)
  ["Drafted an AI proposal — Bath remodel, $12,000 over 8 lines", "made", "ai"],
  ["Saved a kitchen remodel estimate at Seattle — Kitchen, $22,000", "made", "smart"],
  ["Saved a addition estimate — Back room, $41,000", "made", "smart"],
  // The roof measurements and HVAC sizings: their tables count them (lib/roofInstantMeasure, lib/roofSolarMeasure, actions/hvacEstimator, lib/assistant/hvac)
  ["Ordered an aerial roof measurement at 12 Oak St, Tacoma, WA", "tabled", "roof"],
  ["Measured the roof at 12 Oak St from the earlier aerial order", "tabled", "roof"],
  ["Created a Google aerial roof estimate at 12 Oak St", "tabled", "roof"],
  ["Saved an HVAC estimate at 5 Elm St — 3 tons, replace, $9,800", "tabled", "hvac"],
  ["Saved an HVAC estimate at 5 Elm St — 3 tons, heat pump, $9,800 (the AI Operator)", "tabled", "hvac"],
  // An estimate priced again
  ["Updated an HVAC estimate at 5 Elm St — 3 tons, $9,900", "repriced", "hvac"],
  ["Re-priced the roof from the estimator — $18,400", "repriced", "roof"],
  ["Re-priced the deck from its design — 12 ft × 11 ft deck, $6,100", "repriced", "deck"],
  ["Re-priced the lawn estimate from the estimator — $340", "repriced", "lawn"],
  // Filed under ESTIMATE, not an estimate (actions/lawnEstimator, the design links, lib/paymentsPanel, lib/proposalRow)
  ["Put Smith on a lawn plan — 12 visits, $240 a month", "other", "other"],
  ["Changed Smith's lawn plan from $200 to $240 a month", "other", "other"],
  ["Put \"Front yard\" on the lawn schedule — 2026-12-01", "other", "other"],
  ["Balanced the mowing days — 14 yards over 5 days, 3 mowings moved", "other", "other"],
  ["Made a design link for Smith — Kitchen", "other", "other"],
  ["Made a deck design link for Smith — a blank deck", "other", "other"],
  ["Added a payment to Deck: Deposit 30%", "other", "other"],
  ["Removed the payment \"Deposit\" from Deck", "other", "other"],
  ["Set \"Deposit\" due 2026-12-20 on Deck", "other", "other"],
  ["Cleared the due date of \"Deposit\" on Deck", "other", "other"],
  ["Set the commission on Deck to 8%", "other", "other"],
  ["Credited Deck to Sam", "other", "other"],
  ["The crew calls the rep first on Deck", "other", "other"],
  ["No call-first on Deck", "other", "other"],
  ["Cancelled the sold job Deck — client moved", "other", "other"],
  ["Reopened the sold job Deck", "other", "other"],
];
for (const [s, step, trade] of SENTENCES) check(`${step.padEnd(8)} ${trade.padEnd(7)} ${s.slice(0, 58)}`, estimateStep(s) === step && estimateTrade(s) === trade, `${estimateStep(s)} / ${estimateTrade(s)}`);

console.log("── what counts as an estimate made");
check("a priced deck, fence, roof, lawn, kitchen, a Smart Proposal estimate and an AI draft count — 8 of the sentences above", SENTENCES.filter(([s]) => madeEstimate(row("ESTIMATE", s)) !== null).length === 8);
check("the roof measurements and HVAC sizings do not count here (their tables count them, once)", SENTENCES.filter(([, step]) => step === "tabled").every(([s]) => madeEstimate(row("ESTIMATE", s)) === null));
check("a re-price, a payment plan, a commission and a lawn schedule are not estimates made", SENTENCES.filter(([, step]) => step === "repriced" || step === "other").every(([s]) => madeEstimate(row("ESTIMATE", s)) === null));
check("Fence Studio writes no ESTIMATE row: the layout drawn with a new proposal is its estimate", madeEstimate(row("FENCE_PLAN", "Fence layout drawn for the proposal — 120 ft, 2 gates", { proposalId: "p1" })) === "fence" && madeEstimate(row("FENCE_PLAN", "Fence layout changed — 130 ft")) === null);
check("the same words under another kind count nothing", madeEstimate(row("CREATED", "Priced a deck — 12 ft")) === null && madeEstimate(row("DECK_PLAN", "Deck designed for the proposal — 12 ft × 11 ft")) === null);

// The database filter is the same rule: read as Prisma reads it, over every sentence above.
type Cond = { kind?: string; summary?: { startsWith: string }; OR?: Cond[]; NOT?: Cond[] };
const matches = (e: { kind: string; summary: string }, c: Cond): boolean =>
  (c.kind === undefined || c.kind === e.kind) &&
  (c.summary === undefined || e.summary.startsWith(c.summary.startsWith)) &&
  (c.OR === undefined || c.OR.some((x) => matches(e, x))) &&
  (c.NOT === undefined || !c.NOT.some((x) => matches(e, x)));
const where = madeEstimateWhere() as Cond;
const everyRow = [...SENTENCES.map(([s]) => row("ESTIMATE", s)), row("FENCE_PLAN", "Fence layout drawn for the proposal — 120 ft"), row("FENCE_PLAN", "Fence layout changed"), row("CREATED", "Priced a deck — x"), row("EDITED", "Saved a thing")];
check("the count over the whole range and the trail use one rule: the filter picks exactly the rows madeEstimate does", everyRow.every((e) => matches(e, where) === (madeEstimate(e) !== null)), everyRow.filter((e) => matches(e, where) !== (madeEstimate(e) !== null)).map((e) => e.summary).join(" | "));
check("…and it leaves out the HVAC sizing that begins like a saved estimate", !matches(row("ESTIMATE", "Saved an HVAC estimate at 5 Elm"), where) && matches(row("ESTIMATE", "Saved an addition estimate"), where));

console.log("── by estimator");
check("\"5 deck · 2 roof · 1 hvac\": the most first, nothing for none", estimateSplit({ hvac: 1, deck: 5, roof: 2 }) === "5 deck · 2 roof · 1 hvac" && estimateSplit({}) === "" && estimateSplit({ deck: 0 }) === "", estimateSplit({ hvac: 1, deck: 5, roof: 2 }));
check("a tie keeps the page's order: roof, hvac, deck, fence", estimateSplit({ fence: 1, deck: 1, hvac: 1, roof: 1 }) === "1 roof · 1 hvac · 1 deck · 1 fence", estimateSplit({ fence: 1, deck: 1, hvac: 1, roof: 1 }));
check("a Smart Proposal and an AI draft in words; an estimator with no words here is counted with \"other\"", estimateSplit({ smart: 3, ai: 1, pool: 2, other: 1 }) === "3 smart proposal · 3 other · 1 AI draft", estimateSplit({ smart: 3, ai: 1, pool: 2, other: 1 }));

console.log("── the tab a row sits under, and its words");
const pricedDeck = row("ESTIMATE", "Priced a deck — 14 ft × 10 ft, $6,400", { proposalId: "p1" });
check("a priced deck is an ESTIMATE even though it carries the proposal it made — it sat under Proposals", trailGroup(pricedDeck) === "ESTIMATES" && trailVerb(pricedDeck)?.verb === "Priced a deck");
check("a re-price is under Estimates too", trailGroup(row("ESTIMATE", "Re-priced the roof from the estimator — $18,400", { proposalId: "p1" })) === "ESTIMATES" && trailVerb(row("ESTIMATE", "Re-priced the roof from the estimator — $18,400"))?.verb === "Re-priced an estimate" && trailVerb(row("ESTIMATE", "Updated an HVAC estimate at 5 Elm"))?.verb === "Updated an estimate");
check("a payment plan filed under ESTIMATE stays with its proposal, in plain words", trailGroup(row("ESTIMATE", "Added a payment to Deck: Deposit 30%", { proposalId: "p1", clientId: "c1" })) === "PROPOSALS" && trailVerb(row("ESTIMATE", "Added a payment to Deck: Deposit 30%", { proposalId: "p1" }))?.verb === "Updated a proposal");
check("a lawn plan and a design link, with no proposal, are not estimates", trailGroup(row("ESTIMATE", "Put Smith on a lawn plan — 12 visits")) === "OTHER" && trailVerb(row("ESTIMATE", "Put Smith on a lawn plan — 12 visits"))?.verb === "Lawn plan" && trailGroup(row("ESTIMATE", "Made a design link for Smith — Kitchen", { clientId: "c1" })) === "PEOPLE" && trailVerb(row("ESTIMATE", "Made a design link for Smith — Kitchen"))?.verb === "Made a design link");
check("the trail's own copy of a roof measurement, where the table's row is not shown, reads as one", trailGroup(row("ESTIMATE", "Ordered an aerial roof measurement at 12 Oak St")) === "ESTIMATES" && trailVerb(row("ESTIMATE", "Ordered an aerial roof measurement at 12 Oak St"))?.verb === "Measured a roof" && trailVerb(row("ESTIMATE", "Saved an HVAC estimate at 5 Elm"))?.verb === "Sized an HVAC system");
check("the tables' rows stay under Estimates", trailGroup(row("ESTIMATE_ROOF", "Measured the roof at 12 Oak")) === "ESTIMATES" && trailGroup(row("ESTIMATE_HVAC", "Sized the HVAC replacement at 5 Elm", { proposalId: "p1" })) === "ESTIMATES");
check("Fence Studio's new proposal is a fence priced; a later save of the layout is not", trailGroup(row("FENCE_PLAN", "Fence layout drawn for the proposal — 120 ft", { proposalId: "p1" })) === "ESTIMATES" && trailVerb(row("FENCE_PLAN", "Fence layout drawn for the proposal — 120 ft"))?.verb === "Priced a fence" && trailGroup(row("FENCE_PLAN", "Fence layout changed", { proposalId: "p1" })) === "PROPOSALS" && trailVerb(row("FENCE_PLAN", "Fence layout changed"))?.verb === "Saved the fence layout");
const co = row("CREATED", "Drafted change order #2 \"Extra step\"", { proposalId: "p1" });
check("a change order drafted on a proposal is not a proposal created — it counted as one", isChangeOrderDraft(co) && trailVerb(co)?.verb === "Drafted a change order" && trailGroup(co) === "PROPOSALS" && !isChangeOrderDraft(row("CREATED", "Created proposal \"Deck\"", { proposalId: "p1" })) && !isChangeOrderDraft(row("EDITED", "Drafted change order #2")));
check("a proposal created, a lead added: as before", trailVerb(row("CREATED", "Converted \"deck\" AI estimate to proposal \"Deck\"", { proposalId: "p1" }))?.verb === "Created a proposal" && trailVerb(row("CREATED", "New lead", { leadId: "l1" }))?.verb === "Added a lead" && trailVerb(row("CREATED", "Imported 3 leads"))?.verb === "Created");
check("the drawings' own rows say what they are", trailVerb(row("DECK_PLAN", "Deck designed for the proposal — 12 ft × 11 ft", { proposalId: "p1" }))?.verb === "Saved the deck design" && trailVerb(row("DECK_PLAN", "Deck design changed — 12 ft × 12 ft"))?.verb === "Changed the deck design" && trailVerb(row("fence.takeoff", "Fence material list kept for the crew — 14 items"))?.verb === "Kept the material list" && trailVerb(row("LAWN_SITE", "Measured in Yard and Lawn Works — 5 Elm"))?.verb === "Saved the yard drawing");
check("a proposal's, a lead's, a screen's and anything else's tab: as before", trailGroup(row("SENT", "Sent \"Deck\"", { proposalId: "p1" })) === "PROPOSALS" && trailGroup(row("CLIENT", "Added Smith", { clientId: "c1" })) === "PEOPLE" && trailGroup(row("SCREEN", "On Proposals")) === "SCREENS" && trailGroup(row("STOCK", "Counted 4 ea of Posts")) === "OTHER" && trailVerb(row("SENT", "Sent \"Deck\"")) === null);

// ── the same thing done many times in one go ──
console.log("── one go, one row");
const T0 = Date.parse("2026-12-01T18:00:00Z");
const at = (secAgo: number) => new Date(T0 - secAgo * 1000).toISOString();
let seq = 0;
const ev = (kind: string, secAgo: number, on: Partial<BurstRow> = {}): BurstRow => ({ id: `e${++seq}`, at: at(secAgo), kind, actorId: "u1", orgId: "o1", proposalId: null, leadId: null, clientId: null, ...on });
const newest = (rows: BurstRow[]) => [...rows].sort((a, b) => (a.at < b.at ? 1 : -1));
// A stock list brought in: 30 rows two seconds apart; a proposal sent before it, another made after it.
const stock = Array.from({ length: 30 }, (_, i) => ev("STOCK", 600 + i * 2));
const before = ev("SENT", 3000, { proposalId: "p1" });
const after = ev("ESTIMATE", 60, { proposalId: "p2" });
const one = foldBursts(newest([after, ...stock, before]));
check("30 stock rows in one go are one row that stands for the 29 others, back to the first of them", one.length === 3 && one[1].kind === "STOCK" && one[1].more === 29 && one[1].id === stock[0].id && one[1].since === stock[29].at, JSON.stringify(one.map((r) => [r.kind, r.more])));
check("…the proposal work around it is untouched, and the order is newest first", one[0].id === after.id && one[0].more === 0 && one[2].id === before.id && one[2].more === 0 && one.every((r, i) => i === 0 || one[i - 1].at >= r.at));
const three = foldBursts(newest([ev("SETTINGS", 10), ev("SETTINGS", 12), ev("SETTINGS", 14)]));
check("three settings saved at sign-up stay three rows: fewer than four never fold", three.length === 3 && three.every((r) => r.more === 0));
check("…four fold", foldBursts(newest([ev("SETTINGS", 10), ev("SETTINGS", 12), ev("SETTINGS", 14), ev("SETTINGS", 16)])).length === 1);
const onProposal = foldBursts(newest(Array.from({ length: 6 }, (_, i) => ev("EDITED", 100 + i * 5, { proposalId: "p1" }))));
check("rows on a proposal, a lead or a client never fold — each is its own piece of work", onProposal.length === 6 && foldBursts(newest(Array.from({ length: 6 }, (_, i) => ev("CLIENT", 100 + i * 5, { clientId: `c${i}` })))).length === 6 && foldBursts(newest(Array.from({ length: 6 }, (_, i) => ev("CREATED", 100 + i * 5, { leadId: `l${i}` })))).length === 6);
check("…nor do an estimator's: six fences priced in a row are six estimates", foldBursts(newest(Array.from({ length: 6 }, (_, i) => ev("ESTIMATE", 100 + i * 5)))).length === 6 && foldBursts(newest(Array.from({ length: 6 }, (_, i) => ev("FENCE_PLAN", 100 + i * 5)))).length === 6);
const two = foldBursts(newest([...Array.from({ length: 5 }, (_, i) => ev("STOCK", 100 + i * 3)), ...Array.from({ length: 5 }, (_, i) => ev("STOCK", 101 + i * 3, { actorId: "u2" }))]));
check("two members at the same minute are two goes", two.length === 2 && two.every((r) => r.more === 4) && new Set(two.map((r) => r.actorId)).size === 2);
check("…and so are two companies, and two kinds", foldBursts(newest([...Array.from({ length: 4 }, (_, i) => ev("STOCK", 100 + i * 3)), ...Array.from({ length: 4 }, (_, i) => ev("STOCK", 101 + i * 3, { orgId: "o2" }))])).length === 2 && foldBursts(newest([...Array.from({ length: 4 }, (_, i) => ev("STOCK", 100 + i * 3)), ...Array.from({ length: 4 }, (_, i) => ev("INVENTORY_STOCK_POLICY", 101 + i * 3))])).length === 2);
const gap = foldBursts(newest([...Array.from({ length: 5 }, (_, i) => ev("STOCK", 100 + i * 10)), ...Array.from({ length: 5 }, (_, i) => ev("STOCK", 1000 + i * 10))]));
check("a pause of more than two minutes ends a go: two rows, five each", gap.length === 2 && gap[0].more === 4 && gap[1].more === 4);
const chain = foldBursts(newest(Array.from({ length: 10 }, (_, i) => ev("STOCK", 100 + i * 100))));
check("…while rows 100 seconds apart, each within two minutes of the next, are one go", chain.length === 1 && chain[0].more === 9);
const small = foldBursts(newest([ev("STOCK", 10), ev("JOB", 11), ev("STOCK", 12), ev("JOB", 13), ev("STOCK", 14)]));
check("a go too small to fold keeps every row, in order", small.length === 5 && small.every((r) => r.more === 0) && small.map((r) => r.kind).join(",") === "STOCK,JOB,STOCK,JOB,STOCK");
check("a row with nobody on it never folds; nothing in, nothing out", foldBursts(newest(Array.from({ length: 6 }, (_, i) => ev("STOCK", 100 + i, { actorId: null })))).length === 6 && foldBursts([]).length === 0);
const total = foldBursts(newest([after, ...stock, before, ...Array.from({ length: 3 }, (_, i) => ev("SETTINGS", 5000 + i))]));
check("no row is lost: the rows shown and the rows they stand for add up to the rows read", total.reduce((n, r) => n + 1 + r.more, 0) === 35);

// ── a new estimator must be filed ──
console.log("── every writer of the kind ESTIMATE is known");
const ROOT = join(__dirname, "../../../src");
const WRITERS: Record<string, number> = {
  "actions/ai.ts": 1, "actions/deckClientDesign.ts": 1, "actions/deckEstimator.ts": 1, "actions/designClientLink.ts": 1, "actions/designStudio.ts": 1,
  "actions/fenceEstimator.ts": 1, "actions/hvacEstimator.ts": 1, "actions/lawnEstimator.ts": 4, "actions/roofEstimator.ts": 2, "lib/assistant/hvac.ts": 1,
  "lib/deck/proposalWrite.ts": 1, "lib/estimate/convertCore.ts": 1, "lib/lawn/proposalWrite.ts": 2, "lib/paymentsPanel/server.ts": 3, "lib/proposalRow/server.ts": 5,
  "lib/roofInstantMeasure.ts": 1, "lib/roofSolarMeasure.ts": 1,
};
const found: Record<string, number> = {};
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.tsx?$/.test(name)) continue;
    const n = (readFileSync(p, "utf8").match(/kind: TRAIL_KINDS\.ESTIMATE\b/g) ?? []).length;
    if (n) found[p.slice(ROOT.length + 1)] = n;
  }
};
walk(ROOT);
const drift = [...new Set([...Object.keys(WRITERS), ...Object.keys(found)])].filter((f) => (WRITERS[f] ?? 0) !== (found[f] ?? 0));
check("the files that write an ESTIMATE row are the ones filed above — a new sentence is filed in lib/adminActivityTrail (ESTIMATE_SENTENCES), then listed here with its example", drift.length === 0, drift.map((f) => `${f}: ${found[f] ?? 0} now, ${WRITERS[f] ?? 0} filed`).join("; "));
check("Fence Studio still writes the layout's row with a new proposal, in the words the count reads", /kind: FENCE_PLAN_EVENT, summary: `Fence layout drawn for the proposal/.test(readFileSync(join(ROOT, "lib/fence/proposalWrite.ts"), "utf8")));

console.log(bad === 0 ? "\nAll admin activity trail checks passed." : `\n${bad} admin activity trail check(s) FAILED.`);
process.exit(bad === 0 ? 0 : 1);
