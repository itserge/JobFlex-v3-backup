// WHAT CAME AND WHAT DIDN'T (2026-11-19 — owner, with a real project's card: "we did test to smart space closet and
// they returned their quote and price and it didn't appear here, so make it smart and show what comes, what's not").
// The pure half (lib/projectSubs/trail): how the ask reached a sub (the mail log's and the text log's rows, held and
// failed ways in the office's words), the company-time words of the trail, a reply on the right ask, the reply-by
// day in words, the row's colour and word, and the four steps — sent, opened, price, awarded.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/project-subs-trail.check.ts
import { attributeReplies, budgetChip, dueWords, emailReach, pillOf, priceHold, reachParts, replyWords, textReach, trailOf, whenWords, type TrailQuote } from "../../../src/lib/projectSubs/trail";
import { awardWarning, pagesForRead } from "../../../src/lib/subQuotes/shared";

let bad = 0;
const check = (name: string, ok: boolean, extra: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || extra === "" ? "" : ` — ${typeof extra === "string" ? extra : JSON.stringify(extra)}`}`);
};
const at = "2026-11-19T06:38:00.000Z";

// ── How the ask reached them ─────────────────────────────────────────────────────────────────────────────────────
check("the email: sent; a dev-outbox letter counts as sent", emailReach({ status: "sent", providerId: "smtp-1", createdAt: at })?.state === "sent" && emailReach({ status: "skipped", providerId: "dev-outbox:x.html", createdAt: at })?.state === "sent");
check("…failed, and held for the do-not-email list, each said why", emailReach({ status: "failed", createdAt: at })?.why === "the email did not go out" && JSON.stringify(emailReach({ status: "skipped", providerId: "mail-block:skipped", createdAt: at })) === JSON.stringify({ state: "held", why: "on the do-not-email list", at }));
check("…no row: nothing known", emailReach(null) === null && textReach(undefined) === null);
check("the text: delivered; on its way (sent, queued)", textReach({ status: "DELIVERED", createdAt: at })?.state === "delivered" && textReach({ status: "SENT", createdAt: at })?.state === "sent" && textReach({ status: "QUEUED", createdAt: at })?.state === "sent");
check("…held back, in the office's words: no yes to texts, the plan ended, today's limit, quiet hours", textReach({ status: "SKIPPED", error: "no-consent", createdAt: at })?.why === "no yes to texts yet" && textReach({ status: "SKIPPED", error: "plan-ended", createdAt: at })?.why === "texts paused, the plan has ended" && textReach({ status: "SKIPPED", error: "cap-number", createdAt: at })?.why === "today's text limit was reached" && textReach({ status: "HELD", createdAt: at })?.why === "goes out after quiet hours");
check("…failed and undelivered: did not go through", textReach({ status: "FAILED", error: "21211", createdAt: at })?.state === "failed" && textReach({ status: "UNDELIVERED", createdAt: at })?.why === "the text did not go through");
check("the reach in a few words: Email, Text delivered / Text held: no yes to texts yet", JSON.stringify(reachParts({ email: emailReach({ status: "sent", createdAt: at }), text: textReach({ status: "DELIVERED", createdAt: at }) }).map((p) => p.words)) === JSON.stringify(["Email", "Text delivered"]) && reachParts({ email: null, text: textReach({ status: "SKIPPED", error: "no-consent", createdAt: at }) })[0]?.words === "Text held: no yes to texts yet" && reachParts({ email: null, text: null }).length === 0);

// ── The company's own time ───────────────────────────────────────────────────────────────────────────────────────
// Los Angeles, not Vancouver: newer time-zone data keeps British Columbia on UTC−7 through the winter, so a Vancouver
// answer depends on the machine's data; Seattle's Pacific time does not.
check("the sub's text back at 14:46 UTC reads 'Nov 19, 6:46 AM' in the company's Pacific time, plain spaces", whenWords("2026-11-19T14:46:58.000Z", "America/Los_Angeles") === "Nov 19, 6:46 AM", whenWords("2026-11-19T14:46:58.000Z", "America/Los_Angeles"));
check("…a zone that does not read falls back to UTC; no time, nothing", whenWords("2026-11-19T14:46:58.000Z", "Not/AZone") === "Nov 19, 2:46 PM" && whenWords(null, "UTC") === null && whenWords("soon", "UTC") === null);
check("a text's words: one line, cut with … past the room", replyWords("  Amazing!\n\nWe would   love to help ") === "Amazing! We would love to help" && replyWords("x".repeat(300)).length === 280 && replyWords("x".repeat(300)).endsWith("…") && replyWords(null) === "");

// ── A reply on the right ask ─────────────────────────────────────────────────────────────────────────────────────
const asks = [
  { id: "q2", contractorId: "ss", sentAt: "2026-11-19T04:44:00.000Z" },
  { id: "q3", contractorId: "ss", sentAt: "2026-11-19T06:38:00.000Z" },
  { id: "n1", contractorId: "nw", sentAt: "2026-11-19T06:40:00.000Z" },
  { id: "q9", contractorId: "ss", sentAt: null },
];
const got = attributeReplies(asks, [
  { contractorId: "ss", at: "2026-11-19T06:46:58.000Z", words: "Amazing! We would love to help" },
  { contractorId: "ss", at: "2026-11-19T05:00:00.000Z", words: "about the footings" },
  { contractorId: "ss", at: "2026-11-19T07:30:00.000Z", words: "here is the price: $4,850" },
  { contractorId: "ss", at: "2026-11-18T23:00:00.000Z", words: "before anything was asked" },
]);
check("each text goes on the sub's latest ask before it: 06:46 and 07:30 on RFQ-1003, 05:00 on RFQ-1002", JSON.stringify(got.get("q3")?.map((x) => x.words)) === JSON.stringify(["here is the price: $4,850", "Amazing! We would love to help"]) && JSON.stringify(got.get("q2")?.map((x) => x.words)) === JSON.stringify(["about the footings"]), Object.fromEntries([...got].map(([k, v]) => [k, v.map((x) => x.words)])));
check("…a text before any ask lands nowhere; another sub's ask never takes it", ![...got.values()].flat().some((x) => x.words === "before anything was asked") && !got.has("n1") && !got.has("q9"));

// ── The reply-by day ─────────────────────────────────────────────────────────────────────────────────────────────
check("the reply-by day against today: 7 days left, due tomorrow, due today, 1 day late, 3 days late", dueWords("2026-11-26", "2026-11-19") === "7 days left" && dueWords("2026-11-20", "2026-11-19") === "due tomorrow" && dueWords("2026-11-19", "2026-11-19") === "due today" && dueWords("2026-11-18", "2026-11-19") === "1 day late" && dueWords("2026-11-16", "2026-11-19") === "3 days late" && dueWords(null, "2026-11-19") === null);

// ── The row's colour and word ────────────────────────────────────────────────────────────────────────────────────
const P = (status: string, amount: number | null = null, overdue = false) => pillOf({ status, amount, overdue });
check("waiting blue 'Not opened yet', opened amber 'Opened', overdue red", JSON.stringify(P("ASKED")) === JSON.stringify({ tone: "waiting", words: "Not opened yet" }) && JSON.stringify(P("VIEWED")) === JSON.stringify({ tone: "opened", words: "Opened" }) && P("VIEWED", null, true).tone === "late" && P("ASKED", null, true).words === "Overdue");
check("the price in green ('Price in', 'Estimate in' with no typed price), a revision violet", P("QUOTED", 4850).words === "Price in" && P("QUOTED").words === "Estimate in" && P("QUOTED").tone === "priced" && P("REVISION").tone === "revision");
check("awarded, the invoice, paid: won; declined, expired, withdrawn: closed", ["AWARDED", "INVOICED", "PAID"].every((s) => P(s, 1).tone === "won") && P("INVOICED").words === "Invoice in" && ["DECLINED", "EXPIRED", "CANCELLED"].every((s) => P(s).tone === "closed") && P("CANCELLED").words === "Withdrawn");

// ── The four steps ───────────────────────────────────────────────────────────────────────────────────────────────
const when = { sent: "Nov 19, 6:38 AM", viewed: "Nov 19, 6:51 AM", quoted: null, awarded: null, reminded: null };
const base: TrailQuote = { status: "ASKED", amount: null, dueBy: "2026-11-26", viewedAt: null, overdue: false, versions: 0, when };
const S = (q: Partial<TrailQuote>) => trailOf({ ...base, ...q }, "2026-11-19");
const states = (q: Partial<TrailQuote>) => S(q).map((s) => s.state).join(" ");
check("sent, not opened: Sent done; Opened waited on ('not yet'); the price 'not yet · 7 days left'", states({}) === "done now todo todo" && S({})[0].caption === "Nov 19, 6:38 AM" && S({})[1].caption === "not yet" && S({})[2].caption === "not yet · 7 days left", S({}));
check("SmartSpace on RFQ-1003 — opened, no price: Opened done at its time, the price waited on", states({ status: "VIEWED", viewedAt: "2026-11-19T14:51:00.000Z" }) === "done done now todo" && S({ status: "VIEWED", viewedAt: "x" })[1].caption === "Nov 19, 6:51 AM");
check("a price in: Price done with the dollars, Awarded 'your pick'", states({ status: "QUOTED", amount: 4850, versions: 1, viewedAt: "x" }) === "done done done now" && S({ status: "QUOTED", amount: 4850, versions: 1 })[2].caption === "$4,850" && S({ status: "QUOTED", amount: 4850, versions: 1 })[3].caption === "your pick");
check("…a price that came without the link opened (by email, or put on by the office): Opened greyed, never 'opened'", states({ status: "QUOTED", amount: 3900, versions: 1 }) === "done skip done now" && S({ status: "QUOTED", amount: 3900, versions: 1 })[1].caption === null);
check("…an estimate with no typed price: the Price step still waited on ('estimate in, price to confirm'), the award not yet", S({ status: "QUOTED", versions: 1 })[2].caption === "estimate in, price to confirm" && S({ status: "QUOTED", versions: 1 })[2].state === "now" && S({ status: "QUOTED", versions: 1 })[3].state === "todo");
check("a revision asked: the price waited on again ('$4,850 · revision asked')", S({ status: "REVISION", amount: 4850, versions: 1 })[2].caption === "$4,850 · revision asked" && S({ status: "REVISION" })[2].caption === "revision asked");
check("awarded: all four done", states({ status: "AWARDED", amount: 4850, versions: 1, viewedAt: "x", when: { ...when, awarded: "Nov 20, 9:00 AM" } }) === "done done done done" && S({ status: "AWARDED", amount: 4850, versions: 1, when: { ...when, awarded: "Nov 20, 9:00 AM" } })[3].caption === "Nov 20, 9:00 AM");
check("declined before opening: the rest skipped, the price says 'declined'; expired the same", states({ status: "DECLINED" }) === "done skip skip skip" && S({ status: "DECLINED" })[2].caption === "declined" && S({ status: "EXPIRED" })[2].caption === "expired");
check("overdue: the price 'not yet · 2 days late'", S({ status: "VIEWED", viewedAt: "x", overdue: true, dueBy: "2026-11-17" })[2].caption === "not yet · 2 days late");

// ── What holds the award (owner, 2026-11-19: "I got the quote … and I cannot award it") ──────────────────────────────
const doc = { name: "Prop-34219.pdf" };
const vRead = (over: Record<string, unknown>) => ({ id: "v1", amount: null, reviewStatus: "PENDING", readError: null, document: doc, read: null, ...over });
const total = (n: number | null) => ({ read: { total: { value: n } } });
check("their estimate in, no price, being read: 'reading'", JSON.stringify(priceHold({ amount: null, status: "QUOTED", versions: [vRead({})] })) === JSON.stringify({ kind: "reading", doc: "Prop-34219.pdf", versionId: "v1" }));
check("…the read failed once ('The PDF could not be opened.'): 'unread', type it — never 'Reading…' again", JSON.stringify(priceHold({ amount: null, status: "QUOTED", versions: [vRead({ readError: "The PDF could not be opened." })] })) === JSON.stringify({ kind: "unread", doc: "Prop-34219.pdf", versionId: "v1", why: "The PDF could not be opened." }) && priceHold({ amount: null, status: "QUOTED", versions: [vRead({ reviewStatus: "FAILED", readError: "x" })] })?.kind === "unread");
check("…read with a total: 'read', Use $4,850 in one click", JSON.stringify(priceHold({ amount: null, status: "QUOTED", versions: [vRead({ reviewStatus: "READ", read: total(4850) })] })) === JSON.stringify({ kind: "read", doc: "Prop-34219.pdf", versionId: "v1", total: 4850 }));
check("…read with no total in it: 'unread' (no total in it)", priceHold({ amount: null, status: "QUOTED", versions: [vRead({ reviewStatus: "READ", read: total(null) })] })?.kind === "unread" && (priceHold({ amount: null, status: "QUOTED", versions: [vRead({ reviewStatus: "READ", read: total(null) })] }) as { why: string | null }).why === "no total in it");
check("…nothing holds it: a price is on, no document, or not a quote in", priceHold({ amount: 4850, status: "QUOTED", versions: [vRead({})] }) === null && priceHold({ amount: null, status: "QUOTED", versions: [vRead({ document: null })] }) === null && priceHold({ amount: null, status: "ASKED", versions: [] }) === null && priceHold({ amount: null, status: "AWARDED", versions: [vRead({})] }) === null);
check("…the newest version with a document is the one that counts", priceHold({ amount: null, status: "QUOTED", versions: [vRead({ id: "v1", reviewStatus: "READ", read: total(4000) }), vRead({ id: "v2" })] })?.versionId === "v2");

check("…a read that says $0 (it found no pricing) is no total: 'unread', never 'Use $0'", priceHold({ amount: null, status: "QUOTED", versions: [vRead({ reviewStatus: "READ", read: total(0) })] })?.kind === "unread");

// ── The pages the reader is given (owner, 2026-11-19: a 39-page proposal, "Total Net Cost $7,246.83" near its end,
//    read as "no pricing — $0" because only its first 20 pages were read) ──────────────────────────────────────────
const proposal = Array.from({ length: 39 }, (_, i) => (i === 37 ? "Order Sub Total $6,366.83 Tear Out $880.00 Net Sub Total $7,246.83 Tax TBD $0.00 Total Net Cost $7,246.83" : i === 0 ? "Proposal for Amy Hawkins — Closet Works — 34219" : `Design page ${i + 1}: White Melamine 3/4" shelving, matte aluminum accessories. `.repeat(30)));
const all = pagesForRead(proposal, 1_000_000);
check("a long estimate that fits: every page, each under its number", all.kept.length === 39 && all.text.startsWith("--- page 1 ---\nProposal for Amy Hawkins") && all.text.includes("--- page 38 ---\nOrder Sub Total $6,366.83"));
const tight = pagesForRead(proposal, 9_000);
check("…too long for the reader's room: the first page and the page with the money (38 of 39) are always given, in page order", tight.kept.includes(1) && tight.kept.includes(38) && tight.text.includes("Total Net Cost $7,246.83") && tight.text.length <= 9_000 && [...tight.kept].sort((a, b) => a - b).join() === tight.kept.join(), tight.kept);
check("…pages with more money words come before plain design pages", pagesForRead(["intro", "plain", "Price $100 Total $100", "plain", "Deposit $50"], 70).kept.join() === "1,3", pagesForRead(["intro", "plain", "Price $100 Total $100", "plain", "Deposit $50"], 70).kept);

// ── Over or under the stage's budget (owner: "check if they check the budget if it exists. For over budgeting") ─────
check("a price over the stage's own budget line: '$350 over the $4,500 budget'", JSON.stringify(budgetChip({ amount: 4850, line: 4500, lineFrom: "stage" })) === JSON.stringify({ ok: false, words: "$350 over the $4,500 budget" }));
check("…under: '$650 under the $4,500 budget'; on it: 'right on'", budgetChip({ amount: 3850, line: 4500, lineFrom: "stage" })?.words === "$650 under the $4,500 budget" && budgetChip({ amount: 3850, line: 4500, lineFrom: "stage" })?.ok === true && budgetChip({ amount: 4500, line: 4500, lineFrom: "stage" })?.words === "right on the $4,500 budget");
check("…against a share of the Subcontractors budget it says so", budgetChip({ amount: 4850, line: 4500, lineFrom: "subs" })?.words === "$350 over the $4,500 share of the subs budget");
check("…no price, or no budget: nothing said", budgetChip({ amount: null, line: 4500, lineFrom: "stage" }) === null && budgetChip({ amount: 4850, line: null, lineFrom: null }) === null && budgetChip({ amount: 4850, line: 0, lineFrom: "stage" }) === null);
check("the award's warning names the stage's own budget", awardWarning(4850, 4500, "Drywall and paint", "budget") === "Awarding puts Drywall and paint $350 over its $4,500 budget (7.8%)." && awardWarning(4850, 4500, "Framing") === "Awarding puts Framing $350 over its $4,500 share (7.8%)." && awardWarning(4400, 4500, "Framing", "budget") === null);

console.log(`\n${bad ? `${bad} FAILED` : "all passed"}`);
process.exit(bad ? 1 : 0);
