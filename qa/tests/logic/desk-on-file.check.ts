// THE DESK'S CALLS IN THE CRM — the words and the day's list (2026-11-25; lib/aiDesk/onFileShared, lib/crm/brief).
// The owner, after the AI desk audit: "how about AI desk, if it's getting connected with CRM, follow-up, check."
// What the check found: a caller the desk booked stayed "not called back"; a person who rang again became a second
// lead; a message never reached the Inbox. Here: what a lead gains when its caller rings again, whose name is said,
// the team's notice, and CRM Today — a lead with a visit on the calendar is not "nobody has reached them", and a
// message that still waits in the Inbox is listed once, never twice.
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/desk-on-file.check.ts
import { againNote, callerSaid, PROMISED_NOTE, realName } from "../../../src/lib/aiDesk/onFileShared";
import { buildDeskMessageAgain, deskMessageAgainLine } from "../../../src/lib/email/build/deskMessage";
import { buildToday, type BriefInput, type DeskMessageRow, type LeadRow } from "../../../src/lib/crm/brief";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === "" ? "" : ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
};

// ── whose name ──
check("a real name is a name", realName("Dana Lee") && realName("Al"));
check("the desk's stand-in, a blank and a phone number are not", !realName("Caller") && !realName("") && !realName(null) && !realName("+1 (425) 555-0100") && !realName("4255550100"));
check("the lead's own name wins", callerSaid("Dana Lee", "Sam") === "Dana Lee");
check("a lead named by its number takes the name given on the call", callerSaid("+14255550100", "Sam Ortiz") === "Sam Ortiz");
check("nobody named: Caller", callerSaid("Caller", "") === "Caller" && callerSaid(null, "Caller") === "Caller");

// ── what the lead gains ──
const at = new Date("2026-11-26T02:30:00Z"); // Nov 25, 6:30 PM in Seattle; Nov 25, 9:30 PM in New York
const note = againNote({ at, tz: "America/Los_Angeles", onFile: "Dana Lee", given: "Dana", words: "The crew left the gate open.  Please call." });
check("dated on the company's clock, with what was said", note === "Called again Nov 25 — message taken by the AI desk: The crew left the gate open. Please call.", note);
check("the day is the company's, not UTC's", againNote({ at, tz: "Asia/Tokyo", onFile: "Dana Lee", given: "", words: "x" }).startsWith("Called again Nov 26"), againNote({ at, tz: "Asia/Tokyo", onFile: "Dana Lee", given: "", words: "x" }));
check("someone else at the house called: said so", againNote({ at, tz: "America/Los_Angeles", onFile: "Dana Lee", given: "Sam Lee", words: "x" }) === "Called again Nov 25 (Sam Lee called) — message taken by the AI desk: x");
check("the same person by first name only is not someone else", !/called\)/.test(againNote({ at, tz: "America/Los_Angeles", onFile: "Dana Lee", given: "dana", words: "x" })));
check("no name given: nothing in brackets", !/\(/.test(againNote({ at, tz: "America/Los_Angeles", onFile: "Dana Lee", given: "Caller", words: "x" })));
check("an unreadable zone still dates it", /^Called again \w{3} \d+/.test(againNote({ at, tz: "Not/AZone", onFile: "Dana", given: "", words: "x" })));
const promised = againNote({ at, tz: "America/Los_Angeles", onFile: "Dana Lee", given: "", words: PROMISED_NOTE });
check("a promise nobody wrote down reads as one", promised === `Called again Nov 25. ${PROMISED_NOTE}` && /Please call them\.$/.test(promised), promised);

// ── the team's notice ──
const notice = { caller: "Dana Lee", phone: "(425) 555-0100", about: "The crew left the gate open.\nPlease call.", href: "https://www.jobflex.app/dashboard/leads/abc" };
const mail = buildDeskMessageAgain(notice);
check("the email says called again, and that it is the same lead", mail.subject === "Dana Lee called again and left a message" && /same lead, not a new one/.test((mail.prose ?? []).join(" ")), mail.subject);
check("it carries the number, the message and the way to the lead", JSON.stringify(mail.box).includes("(425) 555-0100") && JSON.stringify(mail.box).includes("gate open") && mail.cta?.href === notice.href);
const line = deskMessageAgainLine(notice);
check("the office text is one line with the number and the link", !/\n/.test(line) && line.includes("(425) 555-0100") && line.endsWith(notice.href) && /called again and left a message with the AI desk/.test(line), line);

// ── CRM Today ──
const NOW = new Date("2026-11-25T20:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const lead = (o: Partial<LeadRow> & { id: string }): LeadRow => ({ name: `Lead ${o.id}`, status: "NEW", projectType: "Closet", createdAt: hoursAgo(5), contactedAt: null, assignedToId: null, claimedById: null, assigneeName: null, ...o });
const input = (over: Partial<BriefInput> = {}): BriefInput => ({
  now: NOW, tz: "America/Los_Angeles", viewer: "office", userId: "u-owner",
  proposals: [], installments: [], payments: [], invoices: [], leads: [], followUps: [], changeOrders: [], calls: [], bookings: [], appointments: [], jobs: [], jobEvents: [], workDays: [], planVisits: [], reviews: [],
  receiptsToReview: 0, texts: [], members: [{ userId: "u-owner", name: "Alex Rivera", role: "OWNER" }, { userId: "u-sales", name: "Sam Lee", role: "SALES" }], workers: [], activity: [], clients: [], done: [],
  ...over,
});
const row = (t: ReturnType<typeof buildToday>, key: string) => t.checks.find((c) => c.key === key) ?? null;

let today = buildToday(input({ leads: [lead({ id: "a" }), lead({ id: "b" })] }));
check("two leads nobody reached: both not called back", row(today, "sales.call-back")?.count === 2, row(today, "sales.call-back")?.title);
today = buildToday(input({ leads: [lead({ id: "a" }), lead({ id: "b" })], leadVisits: [{ leadId: "b", startsAt: new Date(NOW.getTime() + 86_400_000), status: "SCHEDULED" }] }));
check("the one with a visit on the calendar is not 'nobody has reached them'", row(today, "sales.call-back")?.count === 1 && row(today, "sales.call-back")?.items.every((i) => i.label === "Lead a") === true, row(today, "sales.call-back")?.items);
today = buildToday(input({ leads: [lead({ id: "b" })], leadVisits: [{ leadId: "b", startsAt: new Date(NOW.getTime() + 86_400_000), status: "CANCELED" }] }));
check("a cancelled visit puts them back on the list", row(today, "sales.call-back")?.count === 1);
today = buildToday(input({ leads: [lead({ id: "b" })], leadVisits: [{ leadId: "b", startsAt: new Date(NOW.getTime() + 86_400_000), status: "SCHEDULED" }] }));
check("only booked callers: no 'not called back' row at all", row(today, "sales.call-back") === null);

const msg = (o: Partial<DeskMessageRow> & { id: string }): DeskMessageRow => ({ name: `Person ${o.id}`, leadId: null, clientId: null, lastAt: hoursAgo(3), preview: "Message taken by the AI desk: The crew left the gate open.", ...o });
today = buildToday(input({ deskMessages: [msg({ id: "t1", name: "Dana Lee", clientId: "c1" })] }));
const dm = row(today, "sales.desk-messages");
check("a client's message waiting in the Inbox is on the day's list", dm?.count === 1 && dm.title === "1 message the AI desk took, not answered", dm?.title);
check("it says who, what and how long ago — without the desk's own prefix", dm?.items[0].label === "Dana Lee" && /^The crew left the gate open\. · /.test(dm.items[0].sub ?? ""), dm?.items[0]);
check("a client's message opens the client; the row opens the Inbox", dm?.items[0].href === "/dashboard/client-detail?client=c1" && dm?.href === "/dashboard/inbox", [dm?.items[0].href, dm?.href]);
today = buildToday(input({ leads: [lead({ id: "a", createdAt: hoursAgo(0.2) })], deskMessages: [msg({ id: "t1", leadId: "a" })] }));
check("a new caller's message is the lead's own row — never listed twice (and not in its first hour)", row(today, "sales.desk-messages") === null && row(today, "sales.call-back") === null);
today = buildToday(input({ leads: [lead({ id: "a" })], deskMessages: [msg({ id: "t1", leadId: "a" })] }));
check("an hour in it is 'not called back', still once", row(today, "sales.desk-messages") === null && row(today, "sales.call-back")?.count === 1);
today = buildToday(input({ leads: [lead({ id: "a", status: "CONTACTED", contactedAt: hoursAgo(72) })], deskMessages: [msg({ id: "t1", leadId: "a", name: "Lead a" })] }));
check("a lead reached days ago who rang again and left a message: listed, and opens the lead", row(today, "sales.desk-messages")?.count === 1 && row(today, "sales.desk-messages")?.items[0].href === "/dashboard/leads/a");
today = buildToday(input({ deskMessages: [msg({ id: "t1", lastAt: hoursAgo(30) }), msg({ id: "t2" })] }));
check("a day old: the row turns red, oldest first", row(today, "sales.desk-messages")?.tone === "danger" && row(today, "sales.desk-messages")?.items[0].label === "Person t1", row(today, "sales.desk-messages")?.tone);
today = buildToday(input({ deskMessages: [msg({ id: "t2" })] }));
check("fresh: amber", row(today, "sales.desk-messages")?.tone === "warn");
today = buildToday(input({ viewer: "sales", userId: "u-sales", leads: [lead({ id: "mine", status: "CONTACTED", contactedAt: hoursAgo(72), claimedById: "u-sales" }), lead({ id: "theirs", status: "CONTACTED", contactedAt: hoursAgo(72), claimedById: "u-other" })], deskMessages: [msg({ id: "t1", leadId: "mine" }), msg({ id: "t2", leadId: "theirs" })] }));
check("a sales rep sees the messages on their own leads only", row(today, "sales.desk-messages")?.count === 1 && row(today, "sales.desk-messages")?.items[0].href === "/dashboard/leads/mine", row(today, "sales.desk-messages")?.items);
today = buildToday(input({ viewer: "estimator", deskMessages: [msg({ id: "t1" })] }));
check("an estimator's list has none of it", row(today, "sales.desk-messages") === null);

console.log(bad ? `\n${bad} FAILED` : "\nall ok");
process.exit(bad ? 1 : 0);
