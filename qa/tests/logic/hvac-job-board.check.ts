// Synthetic check of "My HVAC jobs" — no browser, no database.
//   npx tsx --tsconfig tsconfig.json qa/tests/logic/hvac-job-board.check.ts
// The HVAC home lists each job at the step its records put it (lib/hvac/jobBoard): a saved estimate, its proposal,
// the job on the calendar, the money collected. The step and the three counters come from one place, so the list
// and the counters cannot disagree; "paid" is the money, not a status someone set.
import { boardRow, boardTotals, stepOf, STEP_WORDS, type BoardSource } from "../../../src/lib/hvac/jobBoard";

let failures = 0;
let passes = 0;
const ok = (name: string, cond: boolean, detail = "") => {
  if (cond) passes++;
  else failures++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
};

const est = (over: Partial<BoardSource> = {}): BoardSource => ({ estimateId: "e1", jobKind: "service", address: "742 Evergreen Terrace, Springfield, IL", title: "", createdAt: "2026-12-10T01:00:00.000Z", subtotal: 259, proposal: null, ...over });
const prop = (status: string, over: Partial<NonNullable<BoardSource["proposal"]>> = {}): BoardSource["proposal"] => ({ id: "p1", status, canceled: false, clientName: "Jamie Brooks", place: "Lake Stevens, WA", contract: 259, collected: 0, job: null, ...over });

// ── the step, in the order the work goes ──
ok("a saved estimate with no proposal is at Estimate", stepOf(est()) === "estimate");
ok("a draft proposal is not sent yet", stepOf(est({ proposal: prop("DRAFT") })) === "proposal");
ok("sent or opened: waiting for the customer", stepOf(est({ proposal: prop("SENT") })) === "sent" && stepOf(est({ proposal: prop("VIEWED") })) === "sent");
ok("accepted with no job on the calendar: to schedule", stepOf(est({ proposal: prop("ACCEPTED") })) === "sold");
ok("…a job without a day is still to schedule", stepOf(est({ proposal: prop("ACCEPTED", { job: { status: "SCHEDULED", startsAt: null } }) })) === "sold");
ok("…a job with a day is scheduled", stepOf(est({ proposal: prop("ACCEPTED", { job: { status: "SCHEDULED", startsAt: "2026-12-12T17:00:00.000Z" } }) })) === "scheduled");
ok("…a cancelled job puts it back to schedule", stepOf(est({ proposal: prop("ACCEPTED", { job: { status: "CANCELED", startsAt: "2026-12-12T17:00:00.000Z" } }) })) === "sold");
ok("the job finished: work done, money to collect", stepOf(est({ proposal: prop("COMPLETED") })) === "done" && stepOf(est({ proposal: prop("ACCEPTED", { job: { status: "COMPLETED", startsAt: "2026-12-12T17:00:00.000Z" } }) })) === "done");
ok("declined, expired or archived: closed, not sold", ["DECLINED", "EXPIRED", "ARCHIVED"].every((s) => stepOf(est({ proposal: prop(s) })) === "lost"));
ok("a sold job cancelled later is closed", stepOf(est({ proposal: prop("ACCEPTED", { canceled: true, collected: 100 }) })) === "lost");

// ── paid is the money ──
ok("$100 of $259 in is not paid", stepOf(est({ proposal: prop("COMPLETED", { collected: 100 }) })) === "done");
ok("all $259 in is paid, whatever the status says", stepOf(est({ proposal: prop("ACCEPTED", { collected: 259 }) })) === "paid" && stepOf(est({ proposal: prop("COMPLETED", { collected: 259 }) })) === "paid");
ok("…to the cent: $258.99 is not", stepOf(est({ proposal: prop("COMPLETED", { collected: 258.99 }) })) === "done");
ok("…and float dust does not un-pay it", stepOf(est({ proposal: prop("COMPLETED", { contract: 0.1 + 0.2, collected: 0.3 }) })) === "paid");
ok("money on a proposal nobody accepted does not make it paid", stepOf(est({ proposal: prop("SENT", { collected: 259 }) })) === "sent");
ok("a $0 contract is never 'paid' by having nothing to pay", stepOf(est({ proposal: prop("ACCEPTED", { contract: 0, collected: 0 }) })) === "sold");
ok("the status PAID alone is paid", stepOf(est({ proposal: prop("PAID", { collected: 0 }) })) === "paid");

// ── the row ──
{
  const e = boardRow(est({ title: "Furnace no heat" }));
  ok("an estimate's row: its title, the kind of work, before tax", e.who === "Furnace no heat" && e.kind === "Service / repair" && e.amount === 259 && e.amountNote === "before tax" && e.left === 0 && e.proposalId === null, JSON.stringify(e));
  ok("…no title: the address", boardRow(est()).who === "742 Evergreen Terrace, Springfield, IL");
  const s = boardRow(est({ subtotal: 259, proposal: prop("ACCEPTED", { contract: 275.19, collected: 100, job: { status: "SCHEDULED", startsAt: "2026-12-12T17:00:00.000Z" } }) }));
  ok("a sold job's row: the customer, the place, the contract with tax, what is left", s.who === "Jamie Brooks" && s.place === "Lake Stevens, WA" && s.amount === 275.19 && s.amountNote === "with tax" && s.left === 175.19 && s.scheduledFor === "2026-12-12T17:00:00.000Z" && s.stepWords === "Scheduled", JSON.stringify(s));
  ok("nothing is 'left' before the customer says yes", boardRow(est({ proposal: prop("SENT") })).left === 0 && boardRow(est({ proposal: prop("DRAFT") })).left === 0);
  ok("nothing is 'left' on a closed job", boardRow(est({ proposal: prop("ACCEPTED", { canceled: true, collected: 50 }) })).left === 0);
  ok("an unknown kind of work reads 'HVAC job'", boardRow(est({ jobKind: "something-else" })).kind === "HVAC job" && boardRow(est({ jobKind: null })).kind === "HVAC job");
  ok("each of the nine kinds reads by its own title", boardRow(est({ jobKind: "replace-system" })).kind === "Full system" && boardRow(est({ jobKind: "water-heater" })).kind === "Water heater");
  ok("every step has its words", (Object.keys(STEP_WORDS) as Array<keyof typeof STEP_WORDS>).every((k) => STEP_WORDS[k].length > 3));
}

// ── the three counters ──
{
  const rows = [
    boardRow(est()),                                                                       // open
    boardRow(est({ proposal: prop("SENT") })),                                             // open
    boardRow(est({ proposal: prop("ACCEPTED", { contract: 394, collected: 197 }) })),      // open, $197 left
    boardRow(est({ proposal: prop("COMPLETED", { contract: 13056, collected: 3916.8 }) })), // open, $9,139.20 left
    boardRow(est({ proposal: prop("COMPLETED", { contract: 259, collected: 259 }) })),     // paid
    boardRow(est({ proposal: prop("DECLINED") })),                                         // closed
  ];
  const t = boardTotals(rows);
  ok("open jobs: everything not paid and not closed", t.open === 4, String(t.open));
  ok("paid jobs", t.paid === 1, String(t.paid));
  ok("balance due adds up to the cent", t.left === 9336.2, String(t.left));
  ok("no jobs: three zeros", JSON.stringify(boardTotals([])) === JSON.stringify({ open: 0, paid: 0, left: 0 }));
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
