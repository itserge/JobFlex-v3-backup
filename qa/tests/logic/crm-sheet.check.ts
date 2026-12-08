// The CRM sheet after the usability audit's brief 02 (2026-11-29; owner: "check if make sense and it is what we need
// to fix"). lib/crm/sheet: the place in the address (WORK-003 / WORK-008: Win back → Inbox → Back landed on Today),
// Overview's shortcut rows (WORK-012: "Open the shared inbox" counted every team chat and opened crew Messages;
// WORK-013: "in the kanban" opened the table), and the cards behind "N can't wait" (WORK-020).
//   NODE_PATH="" npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/crm-sheet.check.ts
import { CRM_TABS, INBOX_NEEDS_ANSWER, LEADS_BOARD, crmPlaceSearch, deskTabOf, overviewRows, phoneTabOf, readCrmPlace, readUrgentOnly, talkTile, urgentOnly, urgentOpen, urgentSearch } from "../../../src/lib/crm/sheet";
import { INBOX_FILTERS } from "../../../src/lib/inbox/shared";

let bad = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${!ok && detail ? ` — ${detail}` : ""}`);
};

console.log("── the place in the address");
{
  const fresh = readCrmPlace("");
  check("a fresh CRM opens on Today, nothing filtered", fresh.tab === "today" && fresh.cb.length === 0 && fresh.q === "ALL");
  check("a fresh place writes nothing into the address", crmPlaceSearch("", fresh) === "");
  const wb = crmPlaceSearch("", { tab: "winback", cb: [], q: "ALL" });
  check("Win back is written as ?tab=winback", wb === "?tab=winback", wb);
  check("…and read back, so Back from the Inbox lands on it", readCrmPlace(wb).tab === "winback");
  const book = crmPlaceSearch("", { tab: "customers", cb: ["SENT", "ACCEPTED"], q: "ALL" });
  const back = readCrmPlace(book);
  check("Customers with its status chips survives a client's record", back.tab === "customers" && back.cb.join(",") === "SENT,ACCEPTED", book);
  const queue = readCrmPlace(crmPlaceSearch("", { tab: "queue", cb: [], q: "DUE" }));
  check("the queue keeps Due now", queue.tab === "queue" && queue.q === "DUE");
  check("going back to Today clears the tab from the address", crmPlaceSearch("?tab=office", { tab: "today", cb: [], q: "ALL" }) === "");
  const kept = crmPlaceSearch("?imported=3&tab=office", { tab: "overview", cb: [], q: "ALL" });
  check("another parameter in the address is left as it is", new URLSearchParams(kept).get("imported") === "3" && new URLSearchParams(kept).get("tab") === "overview", kept);
  check("the Monday report's link still opens Office", readCrmPlace("?tab=office").tab === "office");
  const junk = readCrmPlace("?tab=%3Cscript%3E&cb=sent,DROP%20TABLE,PAID,PAID&q=everything");
  check("a mistyped or hostile link opens on Today with only real statuses", junk.tab === "today" && junk.cb.join(",") === "PAID" && junk.q === "ALL", JSON.stringify(junk));
  check("Inbox and Pipeline are pages, never a tab of the sheet", readCrmPlace("?tab=inbox").tab === "today" && readCrmPlace("?tab=pipeline").tab === "today");
}

console.log("── one address for the desk and the phone");
check("the phone's Book, Rules and Win back answer to the desk's names", phoneTabOf("customers") === "book" && phoneTabOf("workflows") === "rules" && phoneTabOf("winback") === "back" && phoneTabOf("today") === "today");
check("…and back again, every tab", CRM_TABS.every((t) => deskTabOf(phoneTabOf(t)) === t));
check("a key the phone doesn't have is Today", deskTabOf("nope") === "today");

console.log("── Overview: what needs you");
{
  const rows = overviewRows({ due: 2, active: 7, needsAnswer: 3, teamChats: 4 });
  const row = (k: string) => rows.find((r) => r.key === k);
  check("the order: queue · leads · clients to answer · team chats · rules", rows.map((r) => r.key).join(",") === "queue,leads,inbox,chats,rules");
  check("the leads row names the board and opens it", row("leads")?.nav === "/dashboard/leads?view=board" && LEADS_BOARD === row("leads")?.nav && /board/i.test(row("leads")?.hint ?? "") && !/kanban/i.test(row("leads")?.hint ?? ""));
  check("clients waiting for an answer open the client Inbox on that filter", row("inbox")?.nav === "/dashboard/inbox?f=needs" && row("inbox")?.title === "3 clients waiting for an answer" && /Inbox/.test(row("inbox")?.hint ?? ""));
  check("…and that filter is one the Inbox really has", INBOX_FILTERS.some((f) => INBOX_NEEDS_ANSWER.endsWith(`?f=${f.key}`) && f.label === "Needs answer"));
  check("team chats say they are the team's and open Messages", row("chats")?.nav === "/dashboard/messages" && row("chats")?.title === "4 team chats" && /Messages/.test(row("chats")?.hint ?? ""));
  check("no row says \"shared inbox\" any more", rows.every((r) => !/shared inbox/i.test(`${r.title} ${r.hint}`)));
  check("the two tab rows switch tabs, the three page rows leave", row("queue")?.go === "queue" && row("rules")?.go === "workflows" && [row("leads"), row("inbox"), row("chats")].every((r) => r?.go === null && !!r?.nav));
  check("one of each reads in the singular", overviewRows({ due: 1, active: 1, needsAnswer: 1, teamChats: 1 }).map((r) => r.title).slice(0, 4).join(" | ") === "1 follow-up overdue | 1 lead still in motion | 1 client waiting for an answer | 1 team chat");
  const quiet = overviewRows({ due: 0, active: 0, needsAnswer: 0, teamChats: 0 });
  check("nothing waiting → only the standing rules row", quiet.length === 1 && quiet[0].key === "rules");
  const basic = overviewRows({ due: 0, active: 2, needsAnswer: null, teamChats: 5 });
  check("a plan without the Inbox gets no client row — never a link to a page it doesn't have", !basic.some((r) => r.key === "inbox") && basic.some((r) => r.key === "chats"));
  const phone = overviewRows({ due: 0, active: 2, needsAnswer: 1, teamChats: 0 }, { board: false });
  check("the phone's leads row opens its list and promises no board", phone.find((r) => r.key === "leads")?.nav === "/dashboard/leads" && !/board/i.test(phone.find((r) => r.key === "leads")?.hint ?? ""));
  check("the fourth figure: clients to answer with the Inbox, the person's team chats without", talkTile({ needsAnswer: 3, teamChats: 9 }).label === "Clients to answer" && talkTile({ needsAnswer: 3, teamChats: 9 }).value === 3 && talkTile({ needsAnswer: null, teamChats: 9 }).label === "Team chats" && talkTile({ needsAnswer: null, teamChats: 9 }).value === 9);
  check("…zero clients to answer is still that figure, not the team's", talkTile({ needsAnswer: 0, teamChats: 9 }).value === 0);
}

console.log("── Today: the cards behind \"N can't wait\"");
{
  const cards = [
    { key: "money.overdue", tone: "danger", group: "money" },
    { key: "money.due-soon", tone: "warn", group: "money" },
    { key: "sales.call-back", tone: "danger", group: "sales" },
    { key: "clients.ask-review", tone: "info", group: "clients" },
    { key: "team.invites", tone: "danger", group: "team" },
  ];
  check("several: the count is the open ones that can't wait", urgentOpen(cards, new Set()) === 3);
  check("the short list is exactly the cards the count counts, in their order and groups", urgentOnly(cards).map((c) => `${c.group}:${c.key}`).join(",") === "money:money.overdue,sales:sales.call-back,team:team.invites");
  check("one ticked: the count drops, the card stays in the short list", urgentOpen(cards, new Set(["sales.call-back"])) === 2 && urgentOnly(cards).length === 3);
  check("one", urgentOpen(cards.slice(0, 2), new Set()) === 1 && urgentOnly(cards.slice(0, 2)).length === 1);
  check("zero: nothing on fire, nothing to narrow to", urgentOpen(cards.slice(1, 2), new Set()) === 0 && urgentOnly(cards.slice(1, 2)).length === 0);
  check("all ticked: zero", urgentOpen(cards, new Set(cards.map((c) => c.key))) === 0);
  check("the short list is asked for in the address and survives Back", readUrgentOnly(urgentSearch("?tab=today", true)) && urgentSearch("", true) === "?urgent=1");
  check("…a fresh CRM shows everything", !readUrgentOnly("") && !readUrgentOnly("?urgent=yes"));
  check("Show all takes it out and leaves the rest", urgentSearch("?tab=office&urgent=1", false) === "?tab=office" && urgentSearch("?urgent=1", false) === "");
  check("switching a tab keeps it; narrowing keeps the tab", readUrgentOnly(crmPlaceSearch("?urgent=1", { tab: "customers", cb: [], q: "ALL" })) && readCrmPlace(urgentSearch("?tab=customers", true)).tab === "customers");
}

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
