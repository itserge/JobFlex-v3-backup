// The Business Advisor, stage 21 — Spanish understood, answers in English; electrical trade notes (the founder's
// choices, 2026-11-27: "Understand Spanish, answer in English"; the next trade book is Electrical, a first draft).
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-spanish.check.ts

import fs from "node:fs";
import path from "node:path";
import { UNDERSTAND_SYSTEM, checkProposal, numberSaid, numbersIn, proposalSchema, shown } from "../../../src/lib/advisor/understand";
import { routeCase, decisionSystem, caseOf } from "../../../src/lib/advisor/decision";
import { IN_ENGLISH, snapshotSystem, inventedNumbers, numbersOf } from "../../../src/lib/advisor/snapshot";
import { reportSystem } from "../../../src/lib/advisor/report";
import { TRADE_BOOKS, booksFor } from "../../../src/lib/advisor/trade";
import { ADVISOR_NOT_YET, ADVISOR_STAGE, ADVISOR_TODAY } from "../../../src/lib/advisor/gate";

let n = 0;
const failed: string[] = [];
function ok(cond: unknown, what: string) {
  n++;
  if (cond) console.log(`  ✓ ${what}`);
  else {
    failed.push(what);
    console.log(`  ✗ ${what}`);
  }
}
const eq = (a: unknown, b: unknown, what: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${what} — got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);
const ROOT = path.resolve(__dirname, "../../..");
const code = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8").replace(/^[ \t]*\/\*[\s\S]*?\*\/[ \t]*$/gm, "").replace(/^\s*\/\/.*$/gm, "");

const STORY = "Hacemos techos y canaletas en Houston. Tenemos dos cuadrillas, unos doce trabajos al mes, entre 80 y 100 mil dólares cobrados al mes. Me preocupa el flujo de caja.";

function main() {
  console.log("Spanish numbers, read the way the English ones are");
  {
    eq([numberSaid(80000, "ochenta mil"), numberSaid(2, "dos cuadrillas"), numberSaid(35, "treinta y cinco"), numberSaid(100000, "cien mil"), numberSaid(1500, "mil quinientos"), numberSaid(2000000, "dos millones"), numberSaid(16, "dieciséis")], [true, true, true, true, true, true, true], "words: ochenta mil, dos, treinta y cinco, cien mil, mil quinientos, dos millones, dieciséis (accents taken off)");
    eq([numberSaid(80000, "80 mil"), numberSaid(80_000_000, "80 mil"), numberSaid(80000, "80.000"), numberSaid(100000, "entre 80 y 100 mil")], [true, true, true, true], "digits: 80 mil (a thousand in Spanish, a million in contractor English — the owner confirms either), 80.000, and both ends of a range");
    eq(numbersIn("mil").exact, [], "a lone word “mil” is no number");
    ok(!numbersIn("we did it once").exact.includes(11), "“once” is left out: an everyday English word");
    eq([numberSaid(80000, "eighty thousand"), numberSaid(120, "a hundred and twenty"), numberSaid(80000, "80k")], [true, true, true], "English is read as before");
  }

  console.log("a story told in Spanish: kept in the owner's words, and checked the same way");
  {
    const proposal = proposalSchema.parse({ fields: [
      { id: "trades", quote: "techos y canaletas", list: ["techos", "canaletas"] },
      { id: "crews", quote: "dos cuadrillas", n: 2 },
      { id: "jobsPerMonth", quote: "unos doce trabajos al mes", min: 12, max: 12, approx: true },
      { id: "monthlySales", quote: "entre 80 y 100 mil dólares cobrados al mes", min: 80000, max: 100000, approx: true, meaning: "collected" },
      { id: "worry", quote: "Me preocupa el flujo de caja", text: "el flujo de caja" },
      { id: "avgJob", quote: "trabajos", min: 9000, max: 9000 },
      { id: "trades", quote: "roofing and gutters", list: ["Roofing"] },
    ] });
    const got = checkProposal(STORY, proposal);
    eq(got.map((f) => f.id), ["trades", "crews", "jobsPerMonth", "monthlySales", "worry"], "the facts the Spanish words say are kept; a figure they do not say (9,000 a job) is dropped");
    ok(JSON.stringify(got.find((f) => f.id === "trades")?.value) === JSON.stringify({ kind: "list", items: ["techos", "canaletas"] }), "the trades stay in the owner's words");
    eq(got.find((f) => f.id === "monthlySales")?.meaning, "collected", "“cobrados” says the money came in: collected");
    const translated = checkProposal(STORY, proposalSchema.parse({ fields: [{ id: "worry", quote: "Me preocupa el flujo de caja", text: "cash flow" }] }));
    eq(translated.length, 0, "a text translated away from the owner's words is not kept — the words must be there");
    ok(/English or Spanish, or both/.test(UNDERSTAND_SYSTEM) && /"mil\\" after a number is a thousand|"mil" after a number is a thousand/.test(UNDERSTAND_SYSTEM.replace(/\\"/g, '"')) && /never translated/.test(UNDERSTAND_SYSTEM), "the reader is told: either language, Spanish “mil”, and the owner's own words — never translated");
  }

  console.log("the answers are written in English — every check reads English");
  {
    ok(/Write every part of your answer in English/.test(IN_ENGLISH), "the rule");
    ok(snapshotSystem("understand").startsWith(IN_ENGLISH) && decisionSystem(caseOf("noCash")).startsWith(IN_ENGLISH) && reportSystem("understand").startsWith(IN_ENGLISH), "the advice, an answer and the health report are each told it first");
    // What is saved for a detail said in Spanish is code's own words for its value — the same as for English.
    const sales = checkProposal(STORY, proposalSchema.parse({ fields: [{ id: "monthlySales", quote: "entre 80 y 100 mil dólares cobrados al mes", min: 80000, max: 100000, approx: true, meaning: "collected" }] }))[0];
    const saved = shown(sales, {});
    ok(/\$80K/.test(saved) && /\$100K/.test(saved), `a figure said in Spanish is saved in code's own money words — got “${saved}”`);
    const allowed = numbersOf([{ id: "t.monthlySales", label: "told", name: "Monthly sales", text: saved }]);
    eq(inventedNumbers("You told me you collect $80,000 to $100,000 a month.", allowed), [], "a figure told in Spanish may be said in English advice");
    eq(inventedNumbers("Raise your prices by $25,000 a month.", allowed), ["$25,000"], "and a figure nobody told is still caught");
  }

  console.log("a question asked in Spanish finds its kind");
  {
    eq(["¿Cuánto gano de verdad?", "No tengo dinero aunque tengo mucho trabajo", "¿Debo contratar otra cuadrilla?", "¿Gasto más en publicidad?", "Perdí dinero en la cocina de los Pérez", "¿Puedo crecer el negocio al doble?"].map((q) => routeCase(q).id), ["realProfit", "noCash", "thirdCrew", "doubleAds", "overBudget", "grow"], "profit, cash, a crew, advertising, a job over budget, growth");
    eq(routeCase("Should I hire a third crew?").id, "thirdCrew", "English as before");
  }

  console.log("a trade said in Spanish finds its notes — and electrical has a book");
  {
    eq(["techos y canaletas", "remodelación de cocinas y baños", "aire acondicionado", "terrazas", "cercas", "jardinería y césped", "pintura", "concreto", "plomería", "electricidad residencial"].map((t) => booksFor(t).map((b) => b.id).join("+")), ["roofing+gutters", "remodel", "hvac", "decks", "fences", "lawn", "painting", "concrete", "plumbing", "electrical"], "every book hears its trade in Spanish");
    const el = TRADE_BOOKS.find((b) => b.id === "electrical")!;
    ok(el && el.from === "draft" && el.notes.length === 5 && el.trade === "Electrical", "Electrical: a first draft of five notes, until the founder or an expert reviews it");
    ok(el.notes.every((x) => !/\$|\d+%|\b\d{2,}\b/.test(x.text)), "no note carries a figure");
    eq(booksFor("Electrical").map((b) => b.id), ["electrical"], "JobFlex's own trade name finds it");
  }

  console.log("recordings, and the page");
  {
    const hear = code("src/lib/advisor/hearServer.ts");
    ok(/text = await ask\(model\);/.test(hear) && !/language: "en" \}\)/.test(hear) && /ask\(FALLBACK_MODEL, "en"\)/.test(hear), "a recording is written down in the language spoken; only a reply in another alphabet is tried again in English");
    ok(ADVISOR_STAGE.now >= 21 && ADVISOR_TODAY.some((l) => /understands Spanish as well as English/.test(l) && /written in English/.test(l)) && ADVISOR_TODAY.some((l) => /plumbing and electrical/.test(l)) && ADVISOR_NOT_YET.some((l) => /plumbing and electrical are first drafts/.test(l)) && ADVISOR_NOT_YET.some((l) => /Spanish is understood, not written/.test(l)), "stage 21; what works today and what does not say so");
  }

  console.log(failed.length ? `advisor-spanish: ${failed.length} of ${n} FAILED` : `advisor-spanish: ${n} checks ok`);
  process.exit(failed.length ? 1 : 0);
}

main();
