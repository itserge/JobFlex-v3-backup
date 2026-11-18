// Subcontractors in three steps (2026-11-18, lib/projectSubs/flow): where the office stands — find, ask, pick — from
// the quotes and the list; the words each step wears; a stage's quotes in a line; a price that is "new" for two days;
// the text a person sends from their own phone to a sub with no email (the number made dialable, the words, the
// sms: link both phones take); how a sub can be reached; the trades offered first.
//   npx tsx qa/tests/logic/project-subs-flow.check.ts
import { COMMON_SUB_TRADES, FRESH_MS, flowWords, freshQuote, groupWords, ownText, phoneDigits, reachWords, smsHref, subsFlow, tradeChips, type FlowQuote } from "../../../src/lib/projectSubs/flow";
import { TRADE_TYPES } from "../../../src/lib/tradeTypes";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};

const NOW = Date.parse("2026-11-18T12:00:00Z");
const q = (status: string, amount: number | null = null, hoursAgo: number | null = null): FlowQuote => ({ status, amount, quotedAt: hoursAgo == null ? null : new Date(NOW - hoursAgo * 3_600_000).toISOString(), stageId: null });

// ── where the office stands ──
const empty = subsFlow([], 0, NOW);
check("nobody on the list, nobody asked: step 1, find", empty.step === 1 && empty.asked === 0 && empty.lowest === null);
check("subs on the list, nobody asked: step 2, ask", subsFlow([], 4, NOW).step === 2);
const asked = subsFlow([q("ASKED"), q("VIEWED"), q("DECLINED"), q("CANCELLED"), q("EXPIRED")], 0, NOW);
check("asked, no price yet: step 2 — the declined, cancelled and expired are not counted", asked.step === 2 && asked.asked === 2 && asked.waiting === 2 && asked.opened === 1 && asked.quoted === 0, asked);
const mixed = subsFlow([q("ASKED"), q("QUOTED", 23_500, 3), q("QUOTED", 21_900, 60), q("QUOTED", null, 1), q("REVISION", 30_000), q("AWARDED", 18_000)], 9, NOW);
check("prices in: step 3, the lowest named, the one with no figure not the lowest", mixed.step === 3 && mixed.quoted === 3 && mixed.lowest === 21_900 && mixed.waiting === 2 && mixed.picked === 1 && mixed.asked === 6, mixed);
check("two of the three came in within two days", mixed.fresh === 2);
check("a price is new for two days, and only while nobody is picked", freshQuote(q("QUOTED", 1, 47), NOW) && !freshQuote(q("QUOTED", 1, 49), NOW) && !freshQuote(q("AWARDED", 1, 1), NOW) && !freshQuote(q("QUOTED", 1, null), NOW) && FRESH_MS === 48 * 3_600_000);

// ── the words ──
const w0 = flowWords(empty);
check("an empty card says what it is for", /Find subs near the job, ask them for a price, pick the best/.test(w0.head) && w0.find === "Nobody on your list yet" && w0.ask === "Nobody asked yet" && w0.pick === "Prices come in here", w0);
const w1 = flowWords(asked);
check("asked: who opened it, who is awaited, and that a text and an email come", w1.ask === "2 asked · 1 opened it · waiting on 2" && /text and an email/.test(w1.pick) && w1.head === "2 asked · waiting on 2", w1);
const w2 = flowWords(mixed);
check("prices in: the count, the lowest, the picked", w2.pick === "3 quotes in · lowest $21,900 · 1 picked" && w2.find === "9 subs on your list" && w2.head === "6 asked · 3 quotes in · waiting on 2 · 1 picked", w2);
check("one sub, one quote: singular", flowWords(subsFlow([q("QUOTED", 4200, 1)], 1, NOW)).pick === "1 quote in · lowest $4,200" && flowWords(subsFlow([], 1, NOW)).find === "1 sub on your list");
check("a stage's quotes in a line", groupWords([q("ASKED"), q("QUOTED", 23_500, 3), q("VIEWED")]) === "3 asked · 1 quote in · lowest $23,500 · waiting on 2" && groupWords([q("DECLINED")]) === "", groupWords([q("ASKED"), q("QUOTED", 23_500, 3), q("VIEWED")]));

// ── a text from the office's own phone ──
check("a US number is made dialable", phoneDigits("(425) 555-0170") === "+14255550170" && phoneDigits("1-425-555-0170") === "+14255550170" && phoneDigits("+44 20 7946 0958") === "+442079460958");
check("what is not a phone number is nothing", phoneDigits("ext 12") === null && phoneDigits("") === null && phoneDigits(null) === null);
const words = ownText({ project: "Hollywood Hills", work: "Electrical", link: "https://jobflex.app/q/abc", dueBy: "Nov 25" });
check("the text says the work, the project, the day and the link", words === "Hi — could you give me a price for the electrical on Hollywood Hills? I need it by Nov 25. The details, the plans and a box for your price are here: https://jobflex.app/q/abc", words);
check("with no work named it still reads", /price for the work on Maple house\? The details/.test(ownText({ project: "Maple house", work: null, link: "x" })));
const href = smsHref("(425) 555-0170", words);
check("the link opens Messages on both phones with the words in it", !!href && href.startsWith("sms:+14255550170?&body=") && decodeURIComponent(href.split("body=")[1]) === words && smsHref("none", words) === null, href);
check("how a sub can be reached", reachWords({ phone: "(425) 555-0170", email: "a@b.co" }) === "email and phone" && reachWords({ email: " a@b.co " }) === "email" && reachWords({ phone: "425-555-0170" }) === "phone only" && reachWords({ phone: "x", email: "" }) === "no phone or email");

// ── the trades offered first ──
const chips = tradeChips(["Carpentry", null, "Electrical", "Carpentry", "Nonsense"], TRADE_TYPES);
check("the project's own trades lead, once each, then the common ones — only trades the finder knows", chips[0] === "Carpentry" && chips[1] === "Electrical" && chips.filter((c) => c === "Carpentry").length === 1 && !chips.includes("Nonsense") && chips.length === 12 && chips.every((c) => (TRADE_TYPES as readonly string[]).includes(c)), chips);
check("with no stages the common trades are offered, every one a real trade", tradeChips([], TRADE_TYPES)[0] === "Electrical" && COMMON_SUB_TRADES.every((t) => (TRADE_TYPES as readonly string[]).includes(t)));

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
