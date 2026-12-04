// The smart send (owner, 2026-11-28: "when I send a proposal and decide later to give a discount, make an option to
// send it updated … ready messages, professional … if it's a discount say hey, here is a discount for you … and when
// sending an invoice show a preview before" + "he needs to re-accept, the updated client").
//   · sendChange: what changed since the client last saw it — first / same / discount / updated;
//   · the ready messages: the one that fits is picked, with the real names and figures in;
//   · the proposal email: the discount mail says so (was, you save), an update asks them to accept it, a copy is a copy;
//   · the invoice email takes the office's words and keeps the bank details after them;
//   · the client's text and the client's page say what the email says.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/proposal-send-smart.check.ts
import "../_lib/_server-only";
import { sendChange, updateNote, type CurrentCopy, type SeenCopy } from "../../../src/lib/proposals/sendChange";
import { defaultUpdateMessage, howToPay, invoiceMessages, invoiceStageKind, messageParagraphs, proposalMessages } from "../../../src/lib/proposals/sendMessages";
import { buildInvoice, buildProposalSent, formatUSD } from "../../../src/lib/email/build/client";
import { clientProposalText } from "../../../src/lib/sms/clients";

let bad = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

const lines = [
  { name: "Tear-off and haul away", quantity: 24, unitPrice: 95, total: 2280 },
  { name: "Architectural shingles", quantity: 24, unitPrice: 420, total: 10080 },
];
const seen = (total: number, discountTotal = 0, rows = lines): SeenCopy => ({ total, discountTotal, lineItemsJson: JSON.stringify(rows), createdAt: new Date("2026-11-20T15:00:00Z") });
const now = (total: number, discountTotal = 0, rows = lines): CurrentCopy => ({ total, discountTotal, lineItems: rows });

// ── what changed ──
check("never sent → first", sendChange(null, now(12360), false).kind === "first");
check("sent, no snapshot kept (an older row) → same", sendChange(null, now(12360), true).kind === "same");
check("same total, same lines → same", sendChange(seen(12360), now(12360), true).kind === "same");
const off = sendChange(seen(12360), now(11860, 500), true);
check("total down → discount", off.kind === "discount" && off.off === 500 && off.was === 12360 && off.now === 11860, JSON.stringify(off));
check("a cent of float noise is not a discount", sendChange(seen(12360), now(12360.004), true).kind === "same");
check("total up → updated", sendChange(seen(12360), now(12900), true).kind === "updated");
const swapped = [lines[0], { ...lines[1], name: "Designer shingles" }];
check("a line renamed at the same total → updated", sendChange(seen(12360), now(12360, 0, swapped), true).kind === "updated");
check("the discount moved at the same total → updated", sendChange(seen(12360, 0), now(12360, 200), true).kind === "updated");
check("a broken snapshot reads as changed lines, never a crash", sendChange({ ...seen(12360), lineItemsJson: "{oops" }, now(12360), true).kind === "updated");

// ── the ready messages ──
const base = { clientName: "Jane Cooper", org: "Ridgeline Roofing", title: "Roof replacement", reaccept: false, copy: false };
const d = proposalMessages({ ...base, change: off });
const dm = d.messages.find((m) => m.id === d.suggested);
check("a discount picks the discount message", d.suggested === "discount", d.suggested);
check("…which says here is a discount for you, with the figures", !!dm && /here is a discount for you/.test(dm.body) && dm.body.includes("$500") && dm.body.includes("$11,860") && dm.body.includes("$12,360") && dm.body.startsWith("Hi Jane,"), dm?.body);
check("…and offers the plain update too", d.messages.some((m) => m.id === "updated"));
const again = proposalMessages({ ...base, change: off, reaccept: true }).messages.find((m) => m.id === "discount")!;
check("a client who accepted is asked to accept the updated one", /accept this updated one/.test(again.body), again.body);
const first = proposalMessages({ ...base, change: sendChange(null, now(12360), false), template: "Hi Jane, our own words." });
check("a first send with a company template picks the template", first.suggested === "template" && first.messages[0].body === "Hi Jane, our own words.");
check("a first send without one picks Professional", proposalMessages({ ...base, change: sendChange(null, now(12360), false) }).suggested === "standard");
check("sent again unchanged → friendly follow-up", proposalMessages({ ...base, change: sendChange(seen(12360), now(12360), true) }).suggested === "followup");
const copy = proposalMessages({ ...base, change: sendChange(seen(12360), now(12360), true), copy: true });
check("a signed copy → a copy for their records, no follow-up", copy.suggested === "copy" && !copy.messages.some((m) => m.id === "followup"));
check("no update → no default update words (the template stands)", defaultUpdateMessage({ ...base, change: sendChange(seen(12360), now(12360), true) }) === null);
check("an update with no words sent → the ready update words", /discount for you/.test(defaultUpdateMessage({ ...base, change: off }) ?? ""));
check("paragraphs: a blank line splits, a single break joins", JSON.stringify(messageParagraphs("Hi Jane,\n\nLine one\nline two.\n\n\nThanks")) === JSON.stringify(["Hi Jane,", "Line one line two.", "Thanks"]));
check("an empty box is no paragraphs", messageParagraphs("  \n ").length === 0 && messageParagraphs(null).length === 0);

check("Deposit → deposit message", invoiceStageKind("Deposit") === "deposit" && invoiceStageKind("30% down payment") === "deposit");
check("Final payment → job finished", invoiceStageKind("Final payment") === "final" && invoiceStageKind("On completion") === "final");
check("Remaining balance → plain", invoiceStageKind("Remaining balance") === "plain" && invoiceStageKind("Payment") === "plain");
check("Rough-in → next stage", invoiceStageKind("Rough-in") === "stage");
const inv = invoiceMessages({ clientName: "Jane Cooper", org: "Ridgeline Roofing", title: "Roof replacement", label: "Deposit", amount: 3708, method: "bank", dueDate: new Date("2026-12-05T12:00:00Z") });
const im = inv.messages.find((m) => m.id === inv.suggested)!;
check("a deposit invoice picks the deposit words, with the amount, the due day and how to pay", inv.suggested === "deposit" && im.body.includes("$3,708") && im.body.includes("Dec 5") && im.body.includes(howToPay("bank")), im.body);
check("the remaining balance picks Professional", invoiceMessages({ clientName: "Jane", org: "R", title: "T", label: "Remaining balance", amount: 10, method: "card" }).suggested === "standard");

// ── the proposal email ──
const org = { name: "Ridgeline Roofing", id: "org_1" };
const mail = (over: Partial<Parameters<typeof buildProposalSent>[0]>) =>
  buildProposalSent({ org, clientName: "Jane Cooper", title: "Roof replacement", lineItems: lines, taxRate: 0, taxTotal: 0, total: 11860, validUntil: null, href: "https://x.test/portal/q/abc", ...over });
const plain = mail({});
check("a first send reads as before", plain.subject === "Your proposal from Ridgeline Roofing" && plain.cta?.label === "Review & accept" && plain.kicker?.text === "Proposal");
const disc = mail({ discount: { label: "Thanksgiving discount", amount: 500 }, update: { kind: "discount", was: 12360, off: 500, reaccept: false } });
check("the discount mail's subject says how much off", disc.subject === "Good news: $500 off your proposal from Ridgeline Roofing", disc.subject);
check("…the kicker says updated · discount", disc.kicker?.text === "Updated · discount" && disc.kicker?.tone === "ok");
const rows = disc.box ?? [];
check("…the discount has its own row", rows.some((r) => r.type === "item" && r.name === "Thanksgiving discount" && r.amount === "−$500"));
check("…before, new total and you save", rows.some((r) => r.type === "field" && r.label === "Before" && r.value === "$12,360") && rows.some((r) => r.type === "anchor" && r.label === "New total" && r.value === "$11,860") && rows.some((r) => r.type === "cond" && r.label === "You save" && r.chip === "$500"));
check("…asks them to accept the update", disc.cta?.label === "Review & accept the update" && (disc.after ?? [])[0] === "It replaces the proposal we sent before.");
const reopen = mail({ update: { kind: "updated", was: 12360, off: 0, reaccept: true, acceptedOn: new Date("2026-11-21T15:00:00Z") } });
check("an update to an accepted proposal says it replaces the accepted one", reopen.subject === "Your updated proposal from Ridgeline Roofing" && /replaces the version you accepted on Nov 21/.test((reopen.after ?? [])[0] ?? ""), (reopen.after ?? [])[0]);
const signedCopy = mail({ copy: true });
check("a signed copy is a copy — nothing to accept", signedCopy.subject === "A copy of your proposal from Ridgeline Roofing" && signedCopy.cta?.label === "View your proposal");
check("the office's own words are the prose", mail({ prose: ["Hi Jane,", "Our words."] }).prose?.join("|") === "Hi Jane,|Our words.");

const bank = buildInvoice({ org, clientName: "Jane Cooper", title: "Roof replacement", label: "Deposit", amount: 3708, dueDate: null, agreedTotal: 12360, paidToDate: 0, href: "https://x.test/p", method: "bank", bankInstructions: "Chase\nAcct 123\n\nRef: your name", message: ["Hi Jane,", "Thanks for choosing us."] });
check("the invoice takes the office's words, the bank details follow", JSON.stringify(bank.prose) === JSON.stringify(["Hi Jane,", "Thanks for choosing us.", "Chase · Acct 123", "Ref: your name"]), JSON.stringify(bank.prose));
const house = buildInvoice({ org, clientName: "Jane Cooper", title: "Roof replacement", label: "Deposit", amount: 3708, dueDate: null, agreedTotal: 12360, paidToDate: 0, href: "https://x.test/p", method: "card", message: [] });
check("no words → the house line, as before", (house.prose ?? [])[0]?.startsWith("Hi Jane — here is the invoice for deposit") === true, (house.prose ?? [])[0]);

// ── the client's text ──
const link = "https://www.jobflex.app/portal/q/abc";
check("the first text is unchanged", clientProposalText("Ridgeline Roofing", "Roof replacement", 12360, link) === `Ridgeline Roofing: your proposal "Roof replacement" ($12,360) is ready — review it here: ${link} Reply STOP to opt out.`, clientProposalText("Ridgeline Roofing", "Roof replacement", 12360, link));
check("the discount text says good news and how much off", /good news — \$500 off your proposal "Roof replacement"\. New total \$11,860 — review and accept it here/.test(clientProposalText("Ridgeline Roofing", "Roof replacement", 11860, link, { kind: "discount", off: 500 })), clientProposalText("Ridgeline Roofing", "Roof replacement", 11860, link, { kind: "discount", off: 500 }));
check("the update text says updated", /your updated proposal "Roof replacement"/.test(clientProposalText("Ridgeline Roofing", "Roof replacement", 12900, link, { kind: "updated", off: 0 })));

// ── the client's page ──
const meta = JSON.stringify({ change: { kind: "discount", was: 12360, now: 11860, off: 500 }, reopened: false });
const note = updateNote(meta, "VIEWED", formatUSD);
check("the page says updated — a discount for you, with the figures", note?.title === "Updated — a discount for you" && note.figures === "Was $12,360 · now $11,860 · you save $500", JSON.stringify(note));
check("…only while it waits for them", updateNote(meta, "ACCEPTED", formatUSD) === null && updateNote(meta, "DECLINED", formatUSD) === null);
check("a plain send says nothing", updateNote(JSON.stringify({ change: { kind: "same", was: 1, now: 1, off: 0 } }), "SENT", formatUSD) === null);
check("an old send with no meta, or junk, says nothing", updateNote(null, "SENT", formatUSD) === null && updateNote("{", "SENT", formatUSD) === null);
const upd = updateNote(JSON.stringify({ change: { kind: "updated", was: 12360, now: 12360, off: 0 } }), "SENT", formatUSD);
check("an update at the same total has no figures line", upd?.kind === "updated" && upd.figures === null);

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
