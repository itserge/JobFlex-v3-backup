// The Business Advisor, stage 4 (owner, 2026-11-23: the prompt's metric governance — "never equate revenue, booked
// jobs, invoices, payments, gross profit, net profit or cash flow"; "show 'unknown' rather than fake precision";
// lib/advisor/numbers, numbersServer): each number means one thing, says where it comes from and what it leaves
// out; unknown is never shown as zero; profit is not invented; the arithmetic is code.
//   NODE_PATH=.cache/shim/node_modules npx tsx qa/tests/logic/advisor-numbers.check.ts
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_WINDOW, LABEL_WORD, WINDOWS, WINDOW_LABEL, WIN_RATE_MIN, aging, cleanWindow, median, metrics, money, waitWords, type Metric, type NumbersRaw } from "../../../src/lib/advisor/numbers";

let fails = 0;
let n = 0;
function ok(cond: unknown, what: string) {
  n++;
  if (!cond) { fails++; console.error(`  ✗ ${what}`); }
}
const eq = (a: unknown, b: unknown, what: string) => ok(JSON.stringify(a) === JSON.stringify(b), `${what} — got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);

const ROOT = path.resolve(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const NOW = "2026-11-23T20:00:00.000Z";
const daysAgo = (d: number) => new Date(Date.parse(NOW) - d * 86_400_000).toISOString();

const raw = (over: Partial<NumbersRaw> = {}): NumbersRaw => ({
  asOf: NOW,
  windowDays: 90,
  ever: { proposalsSent: 40, invoices: 30, payments: 25, leads: 60, costs: 80 },
  accepted: { n: 6, beforeTax: 48_200, tax: 3_100.5 },
  changeOrders: { n: 0, beforeTax: 0 },
  invoiced: { n: 9, asked: 41_750 },
  collected: { n: 11, gross: 36_420.75, refunded: 0 },
  openInvoices: [],
  decided: { accepted: 6, declined: 9 },
  stillOpen: 4,
  replies: { leads: 20, minutes: [5, 12, 30, 45, 240], waiting: 15 },
  costs: { receipts: 9_300, crewPay: 12_000, project: 700, onReview: 0, jobsStarted: 8, jobsWithCost: 5 },
  ...over,
});
const of = (list: Metric[], id: Metric["id"]) => list.find((m) => m.id === id)!;
const NEVER = { proposalsSent: 0, invoices: 0, payments: 0, leads: 0, costs: 0 };

function main() {
  // ── the periods ──────────────────────────────────────────────────────────────
  {
    eq([...WINDOWS], [30, 90, 365], "three periods");
    eq(DEFAULT_WINDOW, 90, "90 days unless asked");
    eq([cleanWindow("30"), cleanWindow(365), cleanWindow("90")], [30, 365, 90], "a period from the address");
    for (const bad of [undefined, null, "", "7", "abc", "3650", 91, "30; drop table"]) eq(cleanWindow(bad), 90, `"${String(bad)}" is the default period`);
    eq(WINDOW_LABEL[365], "Last 12 months", "a year is called 12 months");
  }

  // ── money, the middle, and waiting times ─────────────────────────────────────
  {
    eq([money(0), money(48_200), money(36_420.75), money(1_234_567.4), money(99.5), money(12), money(-350)], ["$0", "$48,200", "$36,421", "$1,234,567", "$99.50", "$12", "−$350"], "whole dollars; cents only under $100; a minus sign for a negative");
    eq(money(0.1 + 0.2), "$0.30", "a float sum is exact to the cent first");
    eq([median([5, 12, 30, 45, 240]), median([10, 20]), median([7]), median([]), median([Number.NaN, -3])], [30, 15, 7, null, null], "the middle value; nothing from nothing; bad values dropped");
    eq([waitWords(0), waitWords(12), waitWords(59.6), waitWords(60), waitWords(200), waitWords(1440), waitWords(2160), waitWords(4320)], ["0 min", "12 min", "1 h", "1 h", "3 h 20 min", "1 day", "1.5 days", "3 days"], "waiting times a person reads at a glance");
  }

  // ── one meaning each ─────────────────────────────────────────────────────────
  {
    const m = metrics(raw());
    eq(m.map((x) => x.id), ["sold", "invoiced", "collected", "winRate", "replySpeed", "costs", "profit"], "seven numbers, in this order");
    eq([of(m, "sold").value, of(m, "sold").count, of(m, "sold").label], ["$48,200", "6 proposals accepted", "recorded"], "sold: the accepted proposals, before tax");
    ok(of(m, "sold").caveats.some((c) => /Sales tax of \$3,101 on those proposals is left out/.test(c)), "the tax is named and left out");
    ok(of(m, "sold").caveats.some((c) => /not money in the bank/.test(c)), "sold says it is not money in the bank");
    eq([of(m, "invoiced").value, of(m, "invoiced").count], ["$41,750", "9 invoices"], "invoiced: what was asked");
    ok(of(m, "invoiced").caveats.some((c) => /An invoice is a request/.test(c)), "invoiced says it is a request");
    eq([of(m, "collected").value, of(m, "collected").count, of(m, "collected").label], ["$36,421", "11 payments", "recorded"], "collected: the payments");
    // The three are never one number: no title, value or sentence adds them.
    const three = [of(m, "sold").value, of(m, "invoiced").value, of(m, "collected").value];
    eq(new Set(three).size, 3, "three different figures");
    ok(!m.some((x) => x.value === money(48_200 + 41_750) || x.value === money(48_200 + 36_420.75) || x.value === money(48_200 + 41_750 + 36_420.75)), "no figure is a sum of sold, invoiced and collected");
    ok(m.every((x) => x.what.length > 15 && x.from.length > 3), "every number says what it is and where it comes from");
    ok(m.filter((x) => x.id !== "profit").every((x) => / 90 days$/.test(x.from)), "and the period it covers");
    eq(metrics(raw({ windowDays: 365 }))[0].from, "Proposals accepted in the last 12 months", "the period follows the choice");
  }

  // ── refunds, change orders ───────────────────────────────────────────────────
  {
    const m = metrics(raw({ collected: { n: 11, gross: 36_420.75, refunded: 1_420.75 }, changeOrders: { n: 2, beforeTax: 3_500 } }));
    eq([of(m, "collected").value, of(m, "collected").label], ["$35,000", "calculated"], "refunds are taken off, and the number is then 'calculated'");
    ok(of(m, "collected").caveats[0].startsWith("Refunds of $1,421 are taken off. The Financials page shows the amount before refunds."), "it says so, and why the Financials page differs");
    eq(of(m, "sold").value, "$48,200", "change orders are NOT folded into sold");
    ok(of(m, "sold").caveats.some((c) => /2 approved change orders in this period added \$3,500\. That is not in the number above\./.test(c)), "they are named beside it");
    ok(of(metrics(raw({ changeOrders: { n: 1, beforeTax: -800 } })), "sold").caveats.some((c) => /1 approved change order in this period took off \$800/.test(c)), "a change order that lowers the price says 'took off'");
  }

  // ── unknown is not zero ──────────────────────────────────────────────────────
  {
    const none = metrics(raw({ ever: NEVER, accepted: { n: 0, beforeTax: 0, tax: 0 }, invoiced: { n: 0, asked: 0 }, collected: { n: 0, gross: 0, refunded: 0 }, decided: { accepted: 0, declined: 0 }, stillOpen: 0, replies: { leads: 0, minutes: [], waiting: 0 }, costs: { receipts: 0, crewPay: 0, project: 0, onReview: 0, jobsStarted: 0, jobsWithCost: 0 } }));
    ok(none.every((x) => x.value === null && x.label === "unknown"), "a company with no records: every number is Unknown, none is $0");
    ok(none.every((x) => x.caveats.length > 0), "and each says why");
    ok(/No proposal has been sent from JobFlex/.test(of(none, "sold").caveats[0]) && /No payment is recorded in JobFlex/.test(of(none, "collected").caveats[0]) && /No lead is recorded/.test(of(none, "replySpeed").caveats[0]) && /No cost has been entered/.test(of(none, "costs").caveats[0]), "in plain words");
    // Records exist, none in the period: that is a real zero.
    const quiet = metrics(raw({ accepted: { n: 0, beforeTax: 0, tax: 0 }, invoiced: { n: 0, asked: 0 }, collected: { n: 0, gross: 0, refunded: 0 } }));
    eq([of(quiet, "sold").value, of(quiet, "invoiced").value, of(quiet, "collected").value], ["$0", "$0", "$0"], "records exist but none in the period: a recorded $0");
    eq([of(quiet, "sold").count, of(quiet, "sold").label], ["0 proposals accepted", "recorded"], "said as a count too");
  }

  // ── win rate ─────────────────────────────────────────────────────────────────
  {
    const m = of(metrics(raw()), "winRate");
    eq([m.value, m.count, m.label], ["40%", "6 of 15 answered", "calculated"], "accepted ÷ answered");
    ok(m.caveats.some((c) => /4 proposals sent and still waiting for an answer\. They are not counted as lost\./.test(c)), "open proposals are not counted as lost");
    ok(!m.caveats.some((c) => /too few/.test(c)), `${WIN_RATE_MIN}+ answered: no 'too few' note`);
    const few = of(metrics(raw({ decided: { accepted: 2, declined: 1 }, stillOpen: 1 })), "winRate");
    eq(few.value, "67%", "a rate from three is still shown");
    ok(few.caveats.some((c) => /Only 3 got an answer\. That is too few to call a pattern \(I look for 10\)\./.test(c)), "but it says three is too few");
    ok(few.caveats.some((c) => /1 proposal sent and still waiting for an answer\. It is not counted as lost\./.test(c)), "singular");
    const noneDecided = of(metrics(raw({ decided: { accepted: 0, declined: 0 } })), "winRate");
    eq([noneDecided.value, noneDecided.label], [null, "unknown"], "nothing answered: Unknown, not 0%");
    eq(of(metrics(raw({ decided: { accepted: 0, declined: 5 } })), "winRate").value, "0%", "five declined and none accepted is a real 0%");
  }

  // ── reply speed ──────────────────────────────────────────────────────────────
  {
    const m = of(metrics(raw()), "replySpeed");
    eq([m.value, m.count, m.label], ["30 min", "middle of 5 replies", "calculated"], "the middle wait, not the average (one slow reply does not hide the rest)");
    ok(m.caveats[0] === "15 leads from this period have no reply recorded.", "the ones still waiting are said first");
    ok(m.caveats.some((c) => /outside JobFlex is not seen/.test(c)), "and that a reply outside JobFlex is not seen");
    const silent = of(metrics(raw({ replies: { leads: 8, minutes: [], waiting: 8 } })), "replySpeed");
    eq(silent.value, null, "no reply recorded at all: Unknown");
    ok(/8 leads came in and none has a reply recorded in JobFlex/.test(silent.caveats[0]), "it does not say the leads were ignored");
    eq(of(metrics(raw({ replies: { leads: 0, minutes: [], waiting: 0 } })), "replySpeed").caveats[0], "No lead came in during this period.", "no leads in the period");
  }

  // ── costs, and no profit ─────────────────────────────────────────────────────
  {
    const m = of(metrics(raw()), "costs");
    eq([m.value, m.count], ["$22,000", "receipts $9,300 · crew pay $12,000 · project expenses $700"], "costs recorded, by where they are kept");
    ok(m.caveats[0] === "Costs are recorded on 5 of 8 jobs started in this period.", "how much of the work they cover");
    ok(m.caveats.some((c) => /Overhead is not in it/.test(c)), "overhead is named as missing");
    ok(of(metrics(raw({ costs: { receipts: 100, crewPay: 0, project: 0, onReview: 450, jobsStarted: 1, jobsWithCost: 1 } })), "costs").caveats.some((c) => /Receipts of \$450 are waiting for review and are not counted yet/.test(c)), "receipts on review are named and not counted");
    for (const r of [raw(), raw({ costs: { receipts: 9_300, crewPay: 12_000, project: 700, onReview: 0, jobsStarted: 8, jobsWithCost: 8 } }), raw({ ever: NEVER })]) {
      const p = of(metrics(r), "profit");
      eq([p.value, p.label], [null, "unknown"], "profit is never a figure at this stage — not even when every job has a cost");
      ok(p.caveats.some((c) => /Sold minus costs is not profit/.test(c)), "and it says sold minus costs is not profit");
    }
    ok(!metrics(raw()).some((x) => x.value === money(48_200 - 22_000) || x.value === money(36_420.75 - 22_000)), "no figure anywhere is sold or collected minus costs");
  }

  // ── who owes you ─────────────────────────────────────────────────────────────
  {
    const a = aging({
      asOf: NOW,
      ever: raw().ever,
      openInvoices: [
        { amount: 1_000, dueDate: daysAgo(-10) }, // due in 10 days
        { amount: 250.5, dueDate: NOW }, // due today: not late yet
        { amount: 500, dueDate: daysAgo(1) },
        { amount: 700, dueDate: daysAgo(30) },
        { amount: 900, dueDate: daysAgo(31) },
        { amount: 1_100, dueDate: daysAgo(60) },
        { amount: 1_300, dueDate: daysAgo(61) },
        { amount: 1_500, dueDate: daysAgo(90) },
        { amount: 2_000, dueDate: daysAgo(91) },
        { amount: 300, dueDate: null },
        { amount: 75.25, dueDate: "not a date" },
      ],
    });
    eq(a.buckets.map((b) => [b.key, b.n, b.amount]), [["notDue", 2, 1250.5], ["d30", 2, 1200], ["d60", 2, 2000], ["d90", 2, 2800], ["over90", 1, 2000], ["noDate", 2, 375.25]], "each invoice in one bucket, by whole days past its due date");
    eq([a.total, a.n, a.late, a.known], [9625.75, 11, 8000, true], "the total is the sum of the buckets; 'late' leaves out not-due and no-date");
    eq(a.buckets.reduce((s, b) => s + b.n, 0), a.n, "no invoice counted twice or dropped");
    ok(/still shows here/.test(a.note) && /never invoiced is not counted/.test(a.note), "it says a payment outside JobFlex still shows, and that un-invoiced money is not counted");
    const empty = aging({ asOf: NOW, ever: raw().ever, openInvoices: [] });
    eq([empty.total, empty.n, empty.known], [0, 0, true], "invoices exist and all are paid: a known $0");
    const never = aging({ asOf: NOW, ever: NEVER, openInvoices: [] });
    eq(never.known, false, "no invoice ever made: unknown, not 'nobody owes you'");
    ok(/cannot see who owes you/.test(never.note), "said so");
  }

  // ── nothing promised, nothing judged ─────────────────────────────────────────
  {
    for (const r of [raw(), raw({ ever: NEVER }), raw({ collected: { n: 3, gross: 500, refunded: 600 } })]) {
      for (const m of metrics(r)) {
        ok(!/healthy|great|poor|bad|should|benchmark|industry|average contractor|typical(ly)? /i.test([m.what, ...m.caveats].join(" ")), `${m.id}: no judgement and no outside benchmark`);
        ok(m.label === "unknown" ? m.value === null : m.value !== null, `${m.id}: the label and the value agree`);
      }
    }
    eq(Object.values(LABEL_WORD), ["JobFlex-recorded", "Calculated", "Unknown"], "the three labels a person sees");
  }

  // ── the server side: this company only, read only, code not a model ──────────
  {
    const server = read("src/lib/advisor/numbersServer.ts");
    ok(/^import "server-only";/.test(server), "the reads are server-only");
    const code = server.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const reads = [...code.matchAll(/db\.(\w+)\.(findMany|count)\(\{ where: \{ ([^\n]+)/g)];
    ok(reads.length >= 20, `every read with a condition is seen by this check (${reads.length}; the two plain counts are checked below)`);
    for (const m of reads) ok(/^(\.\.\.by\b|job: by\b|project: by\b|status: \{ in: COUNTED \}, (jobId: \{ in: started \}, )?AND: \[ofOrg|status: "SUBMITTED", AND: \[ofOrg)/.test(m[3]) || /^by\b/.test(m[3]), `db.${m[1]}.${m[2]} is asked for this company only (${m[3].slice(0, 40)})`);
    ok(/db\.invoice\.count\(\{ where: by \}\)/.test(code) && /db\.lead\.count\(\{ where: by \}\)/.test(code), "the two plain counts carry the company's id");
    ok(/const by = \{ organizationId: org \};/.test(code) && /const ofOrg = \{ OR: \[\{ organizationId: org \}, \{ job: \{ organizationId: org \} \}\] \};/.test(code), "…which is the id the function was given");
    ok(!/db\.\w+\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/.test(code), "it writes nothing");
    ok(/livemode: true/.test(code), "test payments are left out");
    ok(/Math\.min\(p\.refundedAmount, p\.amount\)/.test(code), "a refund can never take off more than the payment");
    ok(/p\.total - p\.taxTotal/.test(code), "sold is the price before tax");
    ok(!/openai|anthropic|getOpenAI/i.test(server + read("src/lib/advisor/numbers.ts")), "no model touches a number");
    const view = read("src/components/v3/advisor/advisor-page.tsx");
    ok(/I never add them together, and none of them is profit/.test(view), "the page says the three are never added and none is profit");
    ok(/Counted by plain code, not by AI/.test(view), "and that the numbers are counted by code");
    ok(/m\.value \?\? "Unknown"/.test(view), "a missing value is printed as Unknown");
    ok(!/reduce\(|\s\+\s*view\.numbers|toFixed\(/.test(view), "the page does no arithmetic on money (a bar's width is the only division)");
  }

  console.log(fails ? `advisor-numbers: ${fails} of ${n} FAILED` : `advisor-numbers: ${n} checks ok`);
  process.exit(fails ? 1 : 0);
}

main();
