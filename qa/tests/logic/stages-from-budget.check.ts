// Stages from the budget (2026-11-18, lib/projectStages/fromBudget): a budget's lines read as the work — which are
// steps of the work and which are money only (contingency, the fee, the loan, a kind of cost), the order a building
// goes up, the steps each stage is made of (Foundation → … backfill), two lines of one work made one stage, a work the
// book does not know kept where it stood; each stage's share of the cost; and the other way round — what the budget
// holds for a stage, read by the same book.
//   npx tsx qa/tests/logic/stages-from-budget.check.ts
import { KNOWN_WORKS, namesTheWork, readLine, sameWork, stageBudgets, stageShares, stagesFromBudget, workKey } from "../../../src/lib/projectStages/fromBudget";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};
const keyOf = (name: string) => {
  const r = readLine(name);
  return r.kind === "work" ? r.entry.key : r.kind;
};

// ── what a line is ──
const WORK: Array<[string, string]> = [
  ["Plans & engineering", "design"], ["Permits & impact fees", "permits"], ["Building permit fee", "permits"], ["Site prep & excavation", "site"], ["Foundation", "foundation"], ["Backfill", "foundation"],
  ["Concrete driveway", "flatwork"], ["Framing lumber", "framing"], ["Roof trusses", "framing"], ["Roofing", "roofing"], ["Gutters", "gutters"], ["Windows", "windows"], ["Garage door", "garage-door"],
  ["Siding", "siding"], ["Plumbing", "plumbing"], ["Plumbing fixtures", "plumbing"], ["Water heater", "plumbing"], ["Electrical", "electrical"], ["Light fixtures", "electrical"], ["HVAC", "hvac"],
  ["Insulation", "insulation"], ["Drywall", "drywall"], ["Interior doors & trim", "interior-trim"], ["Cabinets", "cabinets"], ["Countertops", "countertops"], ["Tile", "tile"], ["Floor tile", "tile"],
  ["Flooring", "flooring"], ["Interior paint", "painting"], ["Appliances", "fixtures"], ["Shower door", "fixtures"], ["Deck", "deck"], ["Landscaping & fence", "landscaping"], ["Final clean", "final"],
  ["Septic system", "septic"], ["Demo", "demolition"], ["Lighting allowance", "electrical"],
];
const wrong = WORK.filter(([name, key]) => keyOf(name) !== key).map(([name, key]) => `${name} → ${keyOf(name)} (wanted ${key})`);
check(`${WORK.length} common budget lines are read as their work`, wrong.length === 0, wrong);
const MONEY = ["Contingency (10%)", "Contractor fee", "Overhead & profit", "Builder's risk insurance", "Loan interest", "Sales tax", "Dumpster", "Labor", "Materials", "Subcontractors", "Other", "Land purchase"];
const notMoney = MONEY.filter((n) => readLine(n).kind !== "money");
check("the lines that are money only are told apart, each with its reason", notMoney.length === 0 && /reserve/.test((readLine("Contingency") as { why: string }).why) && /fee/.test((readLine("Contractor fee") as { why: string }).why), notMoney);
check("a permit and the plans are steps though they read like fees; a fee of the builder's is not", keyOf("Permit fees") === "permits" && keyOf("Architect fee") === "design" && readLine("Builder's fee").kind === "money");
check("a line the book does not know is still work", readLine("Solar array").kind === "unknown" && readLine("").kind === "unknown");

// ── the stages a budget makes ──
const budget = [
  { name: "Contingency 10%", amount: 31_000 },
  { name: "Roofing", amount: 16_400 },
  { name: "Framing lumber", amount: 42_000 },
  { name: "Foundation", amount: 20_000 },
  { name: "Solar array", amount: 18_000 },
  { name: "Framing labor", amount: 30_000 },
  { name: "Site prep & excavation", amount: 14_000 },
  { name: "Permits & impact fees", amount: 9_250 },
  { name: "Contractor fee", amount: 40_000 },
  { name: "Plumbing", amount: 21_000 },
];
const drafts = stagesFromBudget(budget);
const stages = drafts.filter((d) => d.stage);
check("the stages come in the order a building goes up, whatever the budget's order", stages.map((d) => d.name).join(" > ") === "Permits & impact fees > Site prep & excavation > Foundation > Solar array > Framing > Roofing > Plumbing", stages.map((d) => d.name).join(" > "));
const foundation = stages.find((d) => d.name === "Foundation")!;
check("Foundation carries its figure and its steps — backfill among them", foundation.amount === 20_000 && foundation.steps.length === 6 && foundation.steps.some((x) => /backfill/i.test(x)) && foundation.steps.some((x) => /footings/i.test(x)), foundation.steps);
const framing = stages.find((d) => d.name === "Framing")!;
check("two lines of one work are one stage, by the work's name, the figures added", !!framing && framing.amount === 72_000 && framing.lines.join("|") === "Framing lumber|Framing labor", framing);
const solar = stages.find((d) => d.name === "Solar array")!;
check("a work the book does not know keeps its place — after the line before it in the budget (Foundation here)", !!solar && !solar.known && stages.indexOf(solar) === stages.findIndex((d) => d.name === "Foundation") + 1, stages.map((d) => `${d.order} ${d.name}`));
const money = drafts.filter((d) => !d.stage);
check("the money-only lines are listed last, unticked, each with why", money.length === 2 && money.every((d) => !!d.why && d.steps.length === 0) && drafts.slice(-2).every((d) => !d.stage), money);
check("a work with no steps in the book takes a template's when one fits", stagesFromBudget([{ name: "Kitchen", amount: 40_000 }])[0].steps.length > 0 && stagesFromBudget([{ name: "Zzyzx", amount: 1 }])[0].steps.length === 0);
check("an empty name is no stage; a missing figure is zero", stagesFromBudget([{ name: "  ", amount: 5 }, { name: "Drywall", amount: Number.NaN }]).map((d) => `${d.name}:${d.amount}`).join() === "Drywall:0");

// ── each stage's share of the cost ──
const shares = stageShares(stages);
check("the shares follow the figures and add to one", Math.abs(shares.reduce((a, b) => a + b, 0) - 1) < 1e-9 && shares[stages.indexOf(framing)] > shares[stages.indexOf(foundation)] && Math.abs(shares[stages.indexOf(framing)] - 72_000 / stages.reduce((n, d) => n + d.amount, 0)) < 1e-9, shares);
const noFigures = stageShares([{ amount: 0 }, { amount: 0 }, { amount: 0 }]);
check("a budget with no figures weighs the stages the same", noFigures.every((x) => Math.abs(x - 1 / 3) < 1e-9));
const oneBlank = stageShares([{ amount: 10_000 }, { amount: 0 }]);
check("a stage with no figure still counts for a little", oneBlank[1] > 0 && oneBlank[1] < 0.02 && Math.abs(oneBlank[0] + oneBlank[1] - 1) < 1e-9, oneBlank);

// ── what the budget holds for a stage ──
const lines = [
  { name: "Framing lumber", amount: 42_000, spent: 12_500 },
  { name: "Framing labor", amount: 30_000, spent: 0 },
  { name: "Foundation", amount: 20_000, spent: 21_250 },
  { name: "Materials", amount: 5_000, spent: 900 },
  { name: "Contingency", amount: 31_000, spent: 0 },
  { name: "Solar array", amount: 18_000, spent: 0 },
];
const held = stageBudgets([{ id: "s1", name: "Foundation" }, { id: "s2", name: "Framing and dry-in" }, { id: "s3", name: "Solar array" }, { id: "s4", name: "Painting" }, { id: "s5", name: "Framing punch" }], lines);
check("a stage finds its lines by the same book: Framing and dry-in takes both framing lines", held.get("s2")?.budget === 72_000 && held.get("s2")?.spent === 12_500 && held.get("s2")?.lines.length === 2, held.get("s2"));
check("Foundation shows its figure and what was spent on it", held.get("s1")?.budget === 20_000 && held.get("s1")?.spent === 21_250);
check("a work the book does not know is met by its own name", held.get("s3")?.budget === 18_000 && workKey("Solar  Array") === workKey("solar array"));
check("a stage with no line has nothing; the kinds of cost and the reserve belong to no stage", !held.has("s4") && [...held.values()].every((v) => !v.lines.includes("Materials") && !v.lines.includes("Contingency")));
check("two stages of one work do not both claim the same money", !held.has("s5"));
check("a stage renamed a little keeps its line: Solar finds Solar array, Kitchen finds Kitchen remodel", sameWork("Solar", "Solar array") && sameWork("Kitchen remodel", "Kitchen") && stageBudgets([{ id: "x", name: "Solar" }], lines).get("x")?.budget === 18_000);
check("but two different works the book does not know are not one", !sameWork("Solar array", "Pool") && !sameWork("Elevator", "Solar") && !sameWork("Framing", "Solar"));
check("the book's works meet by the book, whatever they are called", sameWork("Framing and dry-in", "Framing lumber") && sameWork("Sheetrock", "Drywall") && !sameWork("Roofing", "Framing"));

// ── is the budget by work at all ──
check("a budget by work names the work", namesTheWork(budget));
check("a budget by the kinds of cost does not", !namesTheWork([{ name: "Materials", amount: 10 }, { name: "Labor", amount: 10 }, { name: "Subcontractors", amount: 10 }, { name: "Permits & fees", amount: 5 }, { name: "Other", amount: 1 }]));
check("the book's works run in building order", KNOWN_WORKS.length >= 28 && KNOWN_WORKS[0].key === "design" && KNOWN_WORKS.findIndex((w) => w.key === "foundation") < KNOWN_WORKS.findIndex((w) => w.key === "framing") && KNOWN_WORKS.findIndex((w) => w.key === "drywall") < KNOWN_WORKS.findIndex((w) => w.key === "painting") && KNOWN_WORKS[KNOWN_WORKS.length - 1].key === "final");

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
