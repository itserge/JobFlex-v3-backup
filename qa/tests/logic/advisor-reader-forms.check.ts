// The Business Advisor's reader — the FORM a model answers in is forgiven, never the words (the founder's first real
// try, 2026-11-27: he said "we do custom closets …" and was told "I could not pick a fact out of that"; the model's
// answer came back in a form the checks threw away before his words were looked at).
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-reader-forms.check.ts

import fs from "node:fs";
import path from "node:path";
import { DROP_WHYS, checkProposal, fieldIdOf, findQuote, proposalSchema, readProposal } from "../../../src/lib/advisor/understand";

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
const code = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// Spoken, the way a recording is written down — with its "uh".
const SAID = "Okay, my business is closets, we do custom closets, and uh we sell them, we advertise, and we order from manufacturers.";
const read = (raw: unknown, text = SAID) => {
  const p = proposalSchema.safeParse(raw);
  return p.success ? readProposal(text, p.data, "owner_voice") : null;
};
const values = (r: ReturnType<typeof read>) => Object.fromEntries((r?.fields ?? []).map((f) => [f.id, f.value]));

function main() {
  console.log("his sentence: the forms a real model slips into are taken as meant");
  {
    const r = read({ fields: [{ id: "trade", quote: "we do custom closets, and we sell them", list: "custom closets" }, { id: "lead_sources", quote: "we advertise", list: "advertising" }] });
    eq(values(r), { trades: { kind: "list", items: ["custom closets"] }, leadSources: { kind: "list", items: ["advertising"] } }, "a trade written as plain words, “trade” for “trades”, “lead_sources”, a quote copied without the “uh”");
    ok(/and uh we sell them/.test(r?.fields.find((f) => f.id === "trades")?.quote ?? ""), "the quote kept is the owner's own words, cut from their text — the “uh” included");
    eq(r?.dropped, [], "nothing dropped");
    eq(values(read({ fields: [{ id: "Trades", quote: "my business is closets", text: "closets" }] })), { trades: { kind: "list", items: ["closets"] } }, "a list written as text");
    eq(values(read({ fields: [{ id: "worry", quote: "We worry about cash", list: ["cash"] }] }, "We worry about cash.")), { worry: { kind: "text", text: "cash" } }, "a text written as a list");
  }

  console.log("the words are checked exactly as before");
  {
    const r = read({ fields: [{ id: "trades", quote: "we do custom closets", list: "cabinets, countertops" }, { id: "monthlySales", quote: "we sell them", min: "$60,000", max: "$60,000" }, { id: "suppliers", quote: "we order from manufacturers", list: ["manufacturers"] }, { id: "crews", quote: "two crews", n: 2 }, { id: "trades", quote: "custom closets", list: ["custom closets"] }, { id: "trades", quote: "custom closets", list: ["closets"] }] });
    eq(values(r), { trades: { kind: "list", items: ["custom closets"] } }, "a trade the words do not name, a figure nobody said, a field not on the list, a quote not in the text: none kept");
    eq(r?.dropped, [{ id: "trades", why: "value" }, { id: "monthlySales", why: "value" }, { id: null, why: "unknown" }, { id: "crews", why: "quote" }, { id: "trades", why: "repeat" }], "and each says why — the field's name and a reason, nothing else");
    ok(r?.dropped.every((d) => Object.keys(d).join() === "id,why" && (DROP_WHYS as readonly string[]).includes(d.why)), "a reason is one of five words; no model text, no owner text");
    eq(values(read({ fields: [{ id: "crews", quote: "we have two crews", n: 2 }] }, "We have, uh, two crews.")), { crews: { kind: "count", n: 2 } }, "an “uh” inside the owner's words does not lose a count");
    eq(values(read({ fields: [{ id: "crews", quote: "two crews", n: 2 }] }, "We do uh roofs.")), {}, "…and skipping “uh” lets nothing else through");
    eq(values(read({ fields: [{ id: "crews", quote: "a couple of crews", n: 2 }] }, "Two crews.")), {}, "a number never stands without its own quote");
    eq(values(read({ fields: [{ id: "trades", quote: "we build closets", list: ["custom closets"] }] })), { trades: { kind: "list", items: ["custom closets"] } }, "a reworded quote: a list item may stand on its own words when they are in the text one after another");
    eq(values(read({ fields: [{ id: "trades", quote: "we build closets", list: ["closet systems"] }] })), {}, "…and not when they are not");
  }

  console.log("numbers and yes/no as a model writes them");
  {
    const T = "We collected about $80,000 a month. We use subcontractors.";
    eq(values(read({ fields: [{ id: "monthlySales", quote: "about $80,000 a month", min: "$80,000", max: "80,000", approx: "true" }, { id: "subs", quote: "We use subcontractors", yes: "true" }] }, T)), { subs: { kind: "yesno", yes: true }, monthlySales: { kind: "money", min: 80000, max: 80000, approx: true } }, "“$80,000” and “true” in quotes");
    eq(values(read({ fields: [{ id: "monthlySales", quote: "about $80,000 a month", min: "", max: "lots" }] }, T)), {}, "a blank or a word where the number goes: nothing kept");
  }

  console.log("which field a model meant");
  {
    eq(["trades", "Trade", "TRADES", "lead_sources", "leadSource", "crew", "jobs_per_month", "monthly_sales", "avg_job", "goals", "worries", "employees", "subcontractors", "location"].map(fieldIdOf), ["trades", "trades", "trades", "leadSources", "leadSources", "crews", "jobsPerMonth", "monthlySales", "avgJob", "goal", "worry", "people", "subs", "area"], "names, plurals, underscores and a few plain words");
    eq(["netProfit", "healthScore", "admin", "", 42, null].map(fieldIdOf), [null, null, null, null, null, null], "nothing else is a field");
    eq(checkProposal("Our net profit is 22 thousand.", { fields: [{ id: "net_profit", quote: "net profit is 22 thousand", n: 22000 }] }), [], "still no profit, under any name");
  }

  console.log("the answer's shape");
  {
    const p = proposalSchema.safeParse({ fields: ["closets", 7, null, ["trades"], { id: "trades", quote: "custom closets", list: "custom closets" }] });
    ok(p.success && p.data.fields.length === 1, "entries that are not a field are left out, the field kept");
    ok(proposalSchema.safeParse({ fields: "all of them" }).success === false && proposalSchema.safeParse({ trades: ["custom closets"] }).success === false, "an answer that is not the agreed shape is still refused whole");
    eq(findQuote(SAID, "and we sell them"), "and uh we sell them", "findQuote: the owner's words, “uh” included");
  }

  console.log("what is kept with the reply");
  {
    const srv = code("src/lib/advisor/understandServer.ts");
    const act = code("src/actions/advisor.ts");
    ok(/why: "shape"/.test(srv) && /offered,/.test(srv) && /dropped: \[\.\.\.shape, \.\.\.read\.dropped\]/.test(srv), "the model's offer counted, and each field not kept given a reason (one not even a field: “shape”)");
    ok(/offered: read\.offered, dropped: read\.dropped/.test(act), "both kept with the Advisor's reply, beside the model's name and price");
    ok(!/content:|completion\.choices[^\n]*dropped|raw[^\n]*dropped/.test(srv.split("const offered")[1]?.split("\n").slice(0, 3).join("\n") ?? ""), "the reason list is built from names, not from the model's text");
  }

  console.log(failed.length ? `advisor-reader-forms: ${failed.length} of ${n} FAILED` : `advisor-reader-forms: ${n} checks ok`);
  process.exit(failed.length ? 1 : 0);
}

main();
