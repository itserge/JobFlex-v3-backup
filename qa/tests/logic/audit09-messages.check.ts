// Texting, the customer Inbox and the team chat after the usability audit's brief 09 (2026-11-30; owner: "Start brief 09").
//   1 — Inbox greyed out Text with a generic line for a number Clients had just texted: the shared reason (textBlock)
//       is now said in the Inbox with its fix; here, that each state has its own words.
//   2 — SmartBook's "Send me a test" promised a text AND an email whenever the person had both, even with texts off or
//       no texting number: lib/smartbook/settings smartBookTestWords names the channel the test really uses, and why.
//   3 — texts read a bare "not sent" or nothing at all: lib/inbox/shared textDetail says why / failed / held / no receipt /
//       delivered; textMissed counts the ones that never reached them; phonesWithMissedText stamps the thread list.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/audit09-messages.check.ts
import { phonesWithMissedText, textDetail, textMissed } from "../../../src/lib/inbox/shared";
import { smartBookTestWords } from "../../../src/lib/smartbook/settings";
import { textBlock } from "../../../src/lib/projectMessage/shared";

let bad = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && extra !== undefined ? `  ${JSON.stringify(extra)}` : ""}`);
}

console.log("── 3: what happened to each text");
{
  check("an incoming text says nothing", textDetail("IN", "RECEIVED", null) === null);
  check("not sent, no texting number", textDetail("OUT", "SKIPPED", "no-number") === "not sent — your company has no texting number");
  check("not sent, no consent", textDetail("OUT", "SKIPPED", "no-consent") === "not sent — they haven't agreed to texts");
  check("not sent, STOP", textDetail("OUT", "SKIPPED", "opted-out") === "not sent — they texted STOP");
  check("not sent, the month's allowance", textDetail("OUT", "SKIPPED", "allowance") === "not sent — the month's text allowance is used");
  check("not sent, the daily cap (cap-*)", textDetail("OUT", "SKIPPED", "cap-day") === "not sent — today's text limit was reached");
  check("not sent, a reason we don't know: still \"not sent\", never blank", textDetail("OUT", "SKIPPED", "something-new") === "not sent — held back");
  check("failed at the carrier, with the carrier's words", textDetail("OUT", "FAILED", "30007 Carrier violation") === "failed — 30007 Carrier violation");
  check("undelivered with no words: \"failed at the carrier\"", textDetail("OUT", "UNDELIVERED", null) === "failed at the carrier");
  const long = textDetail("OUT", "FAILED", "x".repeat(200)) ?? "";
  check("a long carrier error is cut to one line", long.length <= 90 && long.endsWith("…"), long.length);
  check("held for quiet hours", textDetail("OUT", "HELD", null) === "waiting for the morning (quiet hours)");
  check("sent but no receipt yet — not called delivered", textDetail("OUT", "SENT", null) === "sent · no delivery receipt yet");
  check("delivered", textDetail("OUT", "DELIVERED", null) === "delivered");
  check("textMissed: not sent and failed count", textMissed("not sent — they texted STOP") && textMissed("failed at the carrier"));
  check("textMissed: held, sent, delivered and incoming don't", !textMissed("waiting for the morning (quiet hours)") && !textMissed("sent · no delivery receipt yet") && !textMissed("delivered") && !textMissed(null));
}

console.log("── 3: the thread list's \"Text not sent\" stamp (newest text per phone)");
{
  const rows = [
    { to: "+15551110001", status: "SKIPPED" }, // A's newest: not sent
    { to: "+15551110001", status: "DELIVERED" },
    { to: "+15551110002", status: "MERGED" }, // B's newest is a merged row — passed over
    { to: "+15551110002", status: "DELIVERED" },
    { to: "(555) 111-0003", status: "SENT" }, // C: a later text went out — clears the older failure
    { to: "+15551110003", status: "FAILED" },
    { to: "+15551110004", status: "UNDELIVERED" },
    { to: "12", status: "FAILED" }, // not a phone
  ];
  const m = phonesWithMissedText(rows);
  check("A: newest not sent → stamped", m.has("5551110001"));
  check("B: a merged row is skipped, the delivered one counts → not stamped", !m.has("5551110002"));
  check("C: a later sent text clears an earlier failure (any spelling of the number)", !m.has("5551110003"));
  check("D: undelivered → stamped", m.has("5551110004"));
  check("a too-short number is ignored", m.size === 2, [...m]);
}

console.log("── 1: the Inbox's reason Text is greyed out, one per state");
{
  const w = (s: Parameters<typeof textBlock>[0]) => textBlock(s, "Dana");
  check("ok: nothing in the way", w("ok") === null);
  check("no phone: says so, no fix button", /no mobile number/.test(w("no-phone")?.words ?? "") && w("no-phone")?.fix === null);
  check("no number: the Texting page", w("no-number")?.fix === "settings" && /Texting page/.test(w("no-number")?.words ?? ""));
  check("no consent: says they haven't agreed", w("no-consent")?.fix === "consent" && /hasn't agreed/.test(w("no-consent")?.words ?? ""));
  check("not on the plan: the plan page", w("not-on-plan")?.fix === "plan");
  check("STOP: never offers a fix that would text them", w("opted-out")?.fix === null && /STOP/.test(w("opted-out")?.words ?? ""));
  const states = ["no-phone", "opted-out", "no-number", "not-on-plan", "no-consent", "off"] as const;
  check("every blocked state has its own words (no generic line)", new Set(states.map((s) => w(s)?.words)).size === states.length);
}

console.log("── 2: where SmartBook's test really goes");
{
  const base = { text: true, email: true, textingNumber: true, phone: "(555) 111-2222", myEmail: "me@example.com" };
  check("both: a text and an email", smartBookTestWords(base) === "The test plays you as a new lead: a text to (555) 111-2222 and an email to me@example.com. Nothing is booked.");
  const off = smartBookTestWords({ ...base, text: false });
  check("texts off: email only, and says texts are off — no promise of a text", off.includes("an email to me@example.com only") && off.includes("texts are off") && !off.includes("a text to"), off);
  const noNum = smartBookTestWords({ ...base, textingNumber: false });
  check("no texting number: email only, names the Texting page", noNum.includes("only") && noNum.includes("no texting number") && !noNum.includes("a text to"), noNum);
  const noPhone = smartBookTestWords({ ...base, phone: null });
  check("no verified mobile: email only, says verify it", noPhone.includes("only") && noPhone.includes("verify your mobile"), noPhone);
  const textOnly = smartBookTestWords({ ...base, email: false });
  check("email off: a text only, and says email is off", textOnly.includes("a text to (555) 111-2222") && textOnly.includes("email is off") && !textOnly.includes("an email to"), textOnly);
  const none = smartBookTestWords({ ...base, text: false, email: false });
  check("neither: the test can't go, and why both ways", none.startsWith("The test can't go yet") && none.includes("texts are off") && none.includes("email is off"), none);
}

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
