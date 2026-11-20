// PAY A SUB, CLOSE THE STAGE (2026-11-20 — owner, with SmartSpace's approved invoice open in the middle of the screen:
// "only see the Ramp to pay the invoice. So I can pay with Stripe, Square, Stax, ACH, or whatever I have connected …
// make sure when something paid and job done, it closes the stages, if they match. And track the budget after the
// invoice paid and closed"). The pure half (lib/subInvoices/shared): a $0 read is no amount — never "reads $0; $X is
// entered" — and a file that is not an invoice is said in the read's own words; the ways a payment made outside
// JobFlex is marked, and the connected accounts that cannot pay a sub said once; when a stage's subs are all paid for
// the work, what comes next for the stage, and its money against its budget.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/subs-pay-close.check.ts
import {
  MANUAL_METHODS,
  PAY_CHOICES,
  REFERENCE_LABEL,
  cantPayWords,
  displayFlags,
  invoiceChecks,
  invoiceReadChecks,
  invoiceReadSummary,
  readAmountOf,
  readEmptyOf,
  stageMoneyWords,
  stageNextOf,
  stageSubsSettled,
  type InvoiceCheckIn,
  type InvoiceRead,
  type StageState,
  type StageSub,
} from "../../../src/lib/subInvoices/shared";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};

const fig = (value: number | null, source: string | null = null, confidence: "high" | "medium" | "low" = "high") => ({ value, source, confidence });
const readOf = (over: Partial<InvoiceRead> = {}): InvoiceRead => ({
  contractor: null,
  invoiceNumber: null,
  date: null,
  dueDate: null,
  amountDue: fig(null),
  subtotal: fig(null),
  retainage: fig(null),
  taxes: fig(null),
  previouslyPaid: fig(null),
  period: null,
  reference: null,
  remitTo: null,
  lines: [],
  flags: [],
  about: "",
  ...over,
});
// What production held for SI-1001 (2026-11-20): a photo sent from the sub's page, read as $0.
const bildr = readOf({ amountDue: fig(0, null, "low"), retainage: fig(0), about: "A notice explaining why Bildr is shutting down, not an invoice." });
const real = readOf({ invoiceNumber: "627284", amountDue: fig(7246.83, "Total Net Cost $7,246.83"), period: "On completion", remitTo: "SmartSpace Closet, 120 Main St" });

// ── A $0 read is no amount ───────────────────────────────────────────────────────────────────────────────────────
check("the read's amount: over $0 only — $0 and none are no amount", readAmountOf(bildr) === null && readAmountOf(readOf()) === null && readAmountOf(real) === 7246.83 && readAmountOf(null) === null);
check("a read with no amount says what the file is, in its own sentence", readEmptyOf(bildr) === "A notice explaining why Bildr is shutting down, not an invoice." && readEmptyOf(real) === null && readEmptyOf(null) === null, readEmptyOf(bildr));
check("…with no sentence, still said", readEmptyOf(readOf({ about: "  " })) === "nothing that looks like an invoice");
check("the read's own checks: $0 is 'No amount due found', never 'Not in the document as written: amount due $0'", (() => {
  const c = invoiceReadChecks(bildr, "Bildr is shutting down. Thank you for building with us.", "2026-11-20");
  return c.includes("No amount due found on the invoice.") && !c.some((x) => x.includes("$0")) && !c.some((x) => x.startsWith("Low confidence"));
})(), invoiceReadChecks(bildr, "x", "2026-11-20"));
check("the line under an invoice: no 'due $0', no 'retainage $0'", invoiceReadSummary(bildr) === "" && invoiceReadSummary(real) === "#627284 · due $7,246.83 · On completion", invoiceReadSummary(real));

const base: InvoiceCheckIn = { amount: 7246.83, invoiceNumber: "627284", sha256: null, receivedAt: "2026-11-20T02:52:00.000Z", milestone: 0, others: [], contract: { amount: 7246.83, total: 7246.83, milestones: [{ name: "On completion", pct: 100, due: null }], pendingChanges: [] }, quoteAmount: 7246.83, billedBefore: 0, stage: null, readAmount: null };
const flagsBildr = invoiceChecks({ ...base, readAmount: readAmountOf(bildr), readEmpty: readEmptyOf(bildr) });
check("the checks: the photo's $0 read is not 'The invoice reads $0; $7,246.83 is entered.'", !flagsBildr.some((f) => f.kind === "read-differs"), flagsBildr);
check("…it is 'The AI found no amount in the file they sent — it reads as: “…”. Open it before you pay.'", flagsBildr.length === 1 && flagsBildr[0].kind === "read-empty" && flagsBildr[0].text === "The AI found no amount in the file they sent — it reads as: “A notice explaining why Bildr is shutting down, not an invoice.” Open it before you pay.", flagsBildr);
check("…a real read that differs is still said", invoiceChecks({ ...base, readAmount: 7000 }).some((f) => f.kind === "read-differs" && f.text === "The invoice reads $7,000; $7,246.83 is entered."));
check("…over the stage's own budget says 'budget', over a share says 'share'", invoiceChecks({ ...base, stage: { name: "Site Prep", line: 7000, usedElsewhere: 0, noun: "budget" } }).some((f) => f.text === "Puts Site Prep $246.83 over its $7,000 budget.") && invoiceChecks({ ...base, stage: { name: "Site Prep", line: 7000, usedElsewhere: 0 } }).some((f) => f.text === "Puts Site Prep $246.83 over its $7,000 share."));

const kept = [{ kind: "read-differs" as const, text: "The invoice reads $0; $7,246.83 is entered." }];
const shown = displayFlags(kept, bildr);
check("flags kept before the fix: the stale '$0' difference is not shown, the empty read is", shown.length === 1 && shown[0].kind === "read-empty", shown);
check("…a true difference on a real read stays; an empty read is never said twice", displayFlags([{ kind: "read-differs", text: "The invoice reads $7,000; $7,246.83 is entered." }], readOf({ amountDue: fig(7000) })).length === 1 && displayFlags(flagsBildr, bildr).length === 1);
check("…the duplicate flag keeps its place after 'no amount'", JSON.stringify(displayFlags([{ kind: "no-amount", text: "No amount yet" }, { kind: "duplicate", text: "dup" }], bildr).map((f) => f.kind)) === JSON.stringify(["no-amount", "read-empty", "duplicate"]));

// ── Paying from the panel ────────────────────────────────────────────────────────────────────────────────────────
check("the ways a payment made outside JobFlex is marked: ACH first, every one accepted by the action", PAY_CHOICES[0] === "ACH" && PAY_CHOICES.every((m) => MANUAL_METHODS.includes(m)) && !PAY_CHOICES.includes("RAMP"));
check("…the reference asks the right thing (a check's number; how, for Other)", REFERENCE_LABEL.CHECK === "Check #" && REFERENCE_LABEL.OTHER.startsWith("How it was paid"));
check("the connected accounts that take clients' payments are said once — they can't pay a sub", cantPayWords({ stripe: true, square: false, stax: false }) === "Your Stripe takes your clients' payments — it can't send money out to a sub." && cantPayWords({ stripe: true, square: true, stax: true }) === "Your Stripe, Square and Stax take your clients' payments — they can't send money out to a sub." && cantPayWords({ stripe: false, square: false, stax: false }) === null, cantPayWords({ stripe: true, square: true, stax: true }));

// ── The stage after the money ────────────────────────────────────────────────────────────────────────────────────
const sub = (over: Partial<StageSub> = {}): StageSub => ({ name: "SmartSpace Closet", status: "INVOICED", total: 7246.83, billed: 7246.83, settled: 0, open: 1, ...over });
check("SmartSpace's approved, unpaid invoice: the stage waits — 'has an invoice to pay'", JSON.stringify(stageSubsSettled([sub()])) === JSON.stringify({ settled: false, waiting: ["SmartSpace Closet has an invoice to pay"] }));
check("…paid ($7,246.83 settled, nothing open): every sub on it is paid", stageSubsSettled([sub({ settled: 7246.83, open: 0 })]).settled && stageSubsSettled([sub({ status: "PAID", open: 0 })]).settled);
check("a deposit paid is not the work done: '$5,072.78 still to bill'", stageSubsSettled([sub({ billed: 2174.05, settled: 2174.05, open: 0 })]).waiting[0] === "SmartSpace Closet has $5,072.78 still to bill");
check("retainage kept under the contract still counts as settled (paid with the last)", stageSubsSettled([sub({ settled: 7246.83, open: 0 })]).settled);
check("a sub only asked or quoted does not hold the stage; no sub awarded means nothing to close on", stageSubsSettled([sub({ settled: 7246.83, open: 0 }), sub({ name: "Other Closets", status: "QUOTED", billed: 0, total: 0, open: 0 })]).settled && !stageSubsSettled([sub({ status: "QUOTED", open: 0 })]).settled && !stageSubsSettled([]).settled);
check("two subs, one still to pay: named", stageSubsSettled([sub({ settled: 7246.83, open: 0 }), sub({ name: "Dig Co", total: 3000, billed: 3000, settled: 1000, open: 0 })]).waiting.join() === "Dig Co is not paid in full");

const state = (over: Partial<StageState> = {}): StageState => ({ id: "st1", name: "Site Prep", status: "ACTIVE", openTasks: 3, held: null, subs: [sub({ settled: 7246.83, open: 0, status: "PAID" })], money: { budget: null, from: null, paid: 7246.83, held: 0 }, ...over });
check("paid in full with 3 tasks open: 'Close Site Prep? Its 3 open tasks will be ticked.'", (() => { const n = stageNextOf(state()); return n.kind === "close" && n.words === "SmartSpace Closet is paid in full. Close Site Prep? Its 3 open tasks will be ticked."; })(), stageNextOf(state()));
check("…no task open: it can close (the server closes it by itself)", stageNextOf(state({ openTasks: 0 })).kind === "close" && stageNextOf(state({ openTasks: 0 })).words === "SmartSpace Closet is paid in full — Site Prep can close.");
check("…an inspection not passed: it stays open, the gate's own sentence", (() => { const n = stageNextOf(state({ held: "Site Prep waits on an inspection: Footing (booked Nov 12). Record it passed on the Timeline card first." })); return n.kind === "held" && n.words.startsWith("SmartSpace Closet is paid in full. Site Prep waits on an inspection"); })());
check("…closed: 'Site Prep is closed.'", stageNextOf(state({ status: "DONE" })).kind === "closed" && stageNextOf(state({ status: "DONE" })).words === "Site Prep is closed.");
check("…still owed: 'Site Prep stays open — SmartSpace Closet has an invoice to pay.'", stageNextOf(state({ subs: [sub()] })).words === "Site Prep stays open — SmartSpace Closet has an invoice to pay.");
check("…two subs paid: 'every sub on Site Prep is paid in full'", stageNextOf(state({ subs: [sub({ status: "PAID", open: 0 }), sub({ name: "Dig Co", status: "PAID", open: 0 })] })).words.startsWith("Every sub on Site Prep is paid in full."));

check("the stage's money with no budget: says so and where to add it", stageMoneyWords("Site Prep", { budget: null, from: null, paid: 7246.83, held: 0 }) === "$7,246.83 to subs on Site Prep — no budget for Site Prep yet; add it on the project's Budget card to track it.");
check("…against its own $8,000 budget: '$753.17 under'", stageMoneyWords("Site Prep", { budget: 8000, from: "stage", paid: 7246.83, held: 0 }) === "$7,246.83 to subs on Site Prep against its $8,000 budget — $753.17 under.");
check("…against its share of the subs budget: '$2,246.83 over'", stageMoneyWords("Site Prep", { budget: 5000, from: "subs", paid: 7246.83, held: 0 }) === "$7,246.83 to subs on Site Prep against its $5,000 share of the subs budget — $2,246.83 over.");
check("…retainage held counts as cost and is named", stageMoneyWords("Footings", { budget: 10000, from: "stage", paid: 9000, held: 1000 }) === "$10,000 to subs on Footings ($1,000 of it retainage still held) against its $10,000 budget — $0 under.");
check("…nothing paid yet: no money words", stageMoneyWords("Site Prep", { budget: 8000, from: "stage", paid: 0, held: 0 }) === null && stageNextOf(state({ money: { budget: 8000, from: "stage", paid: 0, held: 0 } })).money === null);

console.log(`\n${bad ? `${bad} FAILED` : "all passed"}`);
process.exit(bad ? 1 : 0);
