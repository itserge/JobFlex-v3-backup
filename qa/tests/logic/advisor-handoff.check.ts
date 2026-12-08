// The Business Advisor, stage 18 — handing advice to the AI Operator (owner's prompt: "Advisor analyzes/recommends;
// Operator executes supported actions only through existing confirmation and permissions. If an action is requested
// from Advisor, offer a clear preview and handoff, never execute invisibly"; "A `Yes` in casual dialogue is not blanket
// authorization"; "structured task results … not autonomous unlogged agent-to-agent loops"). The founder's choices
// (2026-11-27): a look-up in the Operator's box, never an action; only where an Operator tool fits; noted, never marked.
//
// Run: NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-handoff.check.ts

import fs from "node:fs";
import path from "node:path";
import { HANDOFFS, HANDOFF_NOTE, handoffFor } from "../../../src/lib/advisor/handoff";
import { EMPTY_FOLLOW, EMPTY_WEEKLY, NO_MEASURES, applyFirst, applyFollow, applyHanded, cleanFollow, goalsOf, weeklyView, type Candidate } from "../../../src/lib/advisor/weekly";
import type { NumbersRaw } from "../../../src/lib/advisor/numbers";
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
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const code = (rel: string) => read(rel).replace(/^[ \t]*\/\*[\s\S]*?\*\/[ \t]*$/gm, "").replace(/^\s*\/\/.*$/gm, "");

const NOW = "2026-11-27T15:00:00.000Z";
const AT = "2026-11-25T18:00:00.000Z";
const cand = (k: number, basedOn: string[]): Candidate => ({ key: `r:${AT}:${k}`, source: "report", n: k, areaName: "Cash", title: `Advice ${k} about $38,000 and Olga Smith`, why: "Because.", firstStep: null, basedOn, madeAt: AT, ticked: false });
const NUMS: NumbersRaw = { asOf: NOW, windowDays: 90, ever: { proposalsSent: 0, invoices: 0, payments: 0, leads: 0, costs: 0 }, accepted: { n: 0, beforeTax: 0, tax: 0 }, changeOrders: { n: 0, beforeTax: 0 }, invoiced: { n: 0, asked: 0 }, collected: { n: 0, gross: 0, refunded: 0 }, openInvoices: [], decided: { accepted: 0, declined: 0 }, stillOpen: 0, replies: { leads: 0, minutes: [], waiting: 0 }, costs: { receipts: 0, crewPay: 0, project: 0, onReview: 0, jobsStarted: 0, jobsWithCost: 0 } };

function main() {
  console.log("the fixed list: a look-up the Operator answers, written by code");
  {
    eq(HANDOFFS.map((h) => [h.id, h.request, h.tool]), [["owed", "Who owes me money?", "today"], ["proposals", "Which proposals aren't signed yet?", "open_proposals"], ["leads", "Who's waiting for an answer?", "inbox"], ["sources", "Which lead source is best?", "lead_sources"]], "four hand-offs, each a question with the Operator tool that answers it");
    ok(HANDOFFS.every((h) => /\?$/.test(h.request) && !/\b(send|remind|text|email|call|pay|charge|delete|book|schedule|move|award)\b/i.test(h.request)), "each is a question — never an action word: nothing goes out from a hand-off");
    const operator = fs.readdirSync(path.join(ROOT, "src/lib/assistant")).filter((f) => f.endsWith(".ts")).map((f) => read(`src/lib/assistant/${f}`)).join("\n");
    for (const h of HANDOFFS) {
      const at = operator.indexOf(`name: "${h.tool}"`);
      ok(at > 0 && /kind: "read"/.test(operator.slice(Math.max(0, at - 200), at + 50)), `the Operator has “${h.tool}”, and it is a read tool — looking up changes nothing`);
    }
  }

  console.log("which advice gets one: by the facts it stood on");
  {
    eq([handoffFor(["n.owed"])?.id, handoffFor(["u.owed"])?.id ?? null, handoffFor(["n.winRate"])?.id, handoffFor(["r.proposals"])?.id, handoffFor(["n.replySpeed"])?.id, handoffFor(["t.q.reply"])?.id, handoffFor(["r.leads"])?.id, handoffFor(["t.leadSources"])?.id], ["owed", null, "proposals", "proposals", "leads", "leads", "leads", "sources"], "late money, proposals, leads and where they come from — and no look-up of money JobFlex holds no invoices for");
    eq([handoffFor(["u.costs", "u.jobCost"]), handoffFor(["t.crews", "t.worry"]), handoffFor([])], [null, null, null], "advice no Operator look-up fits (costs, crews, a worry) gets no button");
    eq(handoffFor(["r.leads", "n.owed"])?.id, "owed", "two fit: the first in the list — money owed first");
  }

  console.log("noted, never marked");
  {
    const k = cand(1, ["n.owed"]).key;
    ok(!applyHanded(EMPTY_FOLLOW, "x:1", NOW).ok, "only a real piece of advice");
    const h = applyHanded(EMPTY_FOLLOW, k, NOW);
    ok(h.ok && h.record.handed?.[k] === NOW && Object.keys(h.record.items).length === 0, "handing over notes when — and makes no mark");
    const marked = h.ok ? applyFollow(h.record, k, "doing", { who: null, now: NOW, measures: NO_MEASURES }) : null;
    ok(marked?.ok && marked.record.handed?.[k] === NOW && marked.record.items[k].state === "doing", "a mark made after keeps the note (and the note never made the mark)");
    const firstd = h.ok ? applyFirst(h.record, k, true, null, NOW, NO_MEASURES) : null;
    ok(firstd?.ok && firstd.record.handed?.[k] === NOW, "Do this first keeps the note too");
    const back = h.ok ? applyFollow(h.record, k, "open", { who: null, now: NOW, measures: NO_MEASURES }) : null;
    ok(back?.ok && back.record.handed?.[k] === NOW, "…and so does taking a mark off");
    eq(cleanFollow({ items: {}, handed: { [k]: NOW, "bad:key": NOW, [cand(2, []).key]: "not a date" } }).handed, { [k]: NOW }, "read back strictly");
    ok(!("handed" in cleanFollow({ items: {} })), "nothing handed: no note at all");
  }

  console.log("in the weekly review");
  {
    const cands = [cand(1, ["n.owed"]), cand(2, ["u.costs"]), cand(3, ["n.replySpeed"])];
    const h = applyHanded(EMPTY_FOLLOW, cands[0].key, NOW);
    const v = weeklyView({ now: NOW, tz: null, candidates: cands, follow: h.ok ? h.record : EMPTY_FOLLOW, weekly: EMPTY_WEEKLY, facts: [], adviceFacts: null, adviceMadeAt: null, nums: NUMS, goals: goalsOf(null, null, null, []), told: [], uncertain: 0 });
    const by = (k: string) => [...v.decide, ...v.wait].find((x) => x.key === k)!;
    eq(by(cands[0].key).handoff, { request: "Who owes me money?", handedAt: NOW }, "late money: its question, and when it was handed over");
    eq(by(cands[1].key).handoff, null, "costs: no hand-off");
    eq(by(cands[2].key).handoff, { request: "Who's waiting for an answer?", handedAt: null }, "leads waiting: its question, not handed yet");
    ok(by(cands[0].key).state === "open" && by(cands[0].key).stateWord === "Suggested", "handed over, still the owner's to mark");
    ok(by(cands[0].key).title.includes("Olga") && !/Olga|\$|\d/.test(by(cands[0].key).handoff!.request), "the advice names Olga and $38,000 — the question carries neither: no name or figure from the advice goes to the Operator");
  }

  console.log("the server side and the page");
  {
    const action = code("src/actions/advisor.ts");
    const fn = action.slice(action.indexOf("export async function handAdvisorItem("), action.indexOf("export async function firstAdvisorFollow("));
    ok(/const g = await gate\(\);\s*if \(!g\.ok\) return g;/.test(fn) && /!item \|\| !handoffFor\(item\.basedOn\)/.test(fn) && /writeFollow\(g\.org, next\.record\)/.test(fn), "the lock first; only advice an Operator look-up fits; only the note is written");
    ok(!/writeProgress|applyFollow|db\.|openAssistant|from "@\/lib\/assistant/.test(fn), "it marks nothing, opens nothing on the server, and calls no Operator code");
    const advisorCode = [...fs.readdirSync(path.join(ROOT, "src/lib/advisor")).map((f) => `src/lib/advisor/${f}`), "src/actions/advisor.ts"].map(code).join("\n");
    ok(!/from "@\/lib\/assistant/.test(advisorCode), "the Advisor never imports the Operator's engine or tools — no agent-to-agent calls");
    const ui = code("src/components/v3/advisor/advisor-weekly.tsx");
    ok(/import \{ openAssistant \} from "@\/components\/v3\/assistant\/events";/.test(ui) && /openAssistant\(opener, request\);\s*run\(\(\) => handAdvisorItem\(key\)\);/.test(ui), "the page opens the Operator through its own door, with the question, on the press itself — then notes it");
    ok(/Asks the AI Operator: <b>“\{x\.handoff\.request\}”<\/b>/.test(ui) && /\{HANDOFF_NOTE\}/.test(ui) && /Hand to AI Operator/.test(ui) && /x\.handoff && x\.state !== "done" && x\.state !== "no"/.test(ui), "the question is shown in words beside the button (on a phone, to ask it there); not on advice done or turned down");
    ok(/Nothing is sent or changed until you send it/.test(HANDOFF_NOTE) && /asks your Yes first/.test(HANDOFF_NOTE), "the page says nothing happens until the owner sends it, and the Operator asks its own Yes");
    ok(ADVISOR_STAGE.now >= 18 && ADVISOR_TODAY.some((l) => /Hand to AI Operator/.test(l) && /your own mark stays as it was/.test(l)) && ADVISOR_NOT_YET.some((l) => /The Advisor never acts itself/.test(l) && /On a phone the Operator opens on its own page/.test(l)), "stage 18; what works today and what does not say so");
  }

  console.log(failed.length ? `advisor-handoff: ${failed.length} of ${n} FAILED` : `advisor-handoff: ${n} checks ok`);
  process.exit(failed.length ? 1 : 0);
}

main();
