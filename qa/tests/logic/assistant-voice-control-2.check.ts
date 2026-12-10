// Voice control, part 2 — the pure part (owner, 2026-12-08: "full control to follow up leads … full voice control of
// CRM, control everything with voice"). A call or a message at its own time: how the time is read, refused and said,
// and the card that says "Set" until it goes. Who "Mike" or "me" is on the team. The desk's switches in one line.
// Which words bring the people group in. The new tools' cards — what each changes and who may — and the glue in the
// engine that keeps a planned time through the yes, read from the source.
//
//   npx --no-install tsx --tsconfig tsconfig.json qa/tests/logic/assistant-voice-control-2.check.ts
import "../_lib/_server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CALL_LATER_MAX_DAYS, LATER_TOOLS, laterAtOf, laterSetWords, laterWhen, whenSaid } from "../../../src/lib/assistant/later";
import { CALLING_CHIP, boardFrom } from "../../../src/lib/assistant/board";
import { isSetForLater, type AssistantFeed, type FeedAction, type FeedMessage } from "../../../src/lib/assistant/shared";
import { GROUP_ABOUT, fitGroups } from "../../../src/lib/assistant/route";
import { CATALOG } from "../../../src/lib/assistant/catalog.generated";
import { roleAllows } from "../../../src/lib/assistant/roles";
import { callReadback } from "../../../src/lib/aiDesk/askedCallShared";

let bad = 0;
const check = (name: string, ok: boolean, detail: unknown = "") => {
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail !== "" ? ` — ${JSON.stringify(detail)}` : ""}`);
};
const root = join(__dirname, "../../../");
const src = (rel: string) => readFileSync(join(root, rel), "utf8");
const noComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

const TZ = "America/Los_Angeles";
// Tuesday 2026-12-08, 12:00 PM Pacific.
const NOW = new Date("2026-12-08T20:00:00Z");

// ── a time, read ──
{
  const none = laterWhen({ date: null, time: null }, NOW, TZ, "call");
  check("no day and no time: now (no time is kept)", none.ok && none.at === null, none);
  const tomorrow10 = laterWhen({ date: "2026-12-09", time: "10:00" }, NOW, TZ, "call");
  check("a day and a time are the company's clock: tomorrow 10:00 AM Pacific", tomorrow10.ok && tomorrow10.at?.toISOString() === "2026-12-09T18:00:00.000Z", tomorrow10);
  const gone = laterWhen({ date: null, time: "09:00" }, NOW, TZ, "message");
  check("a time with no day that has gone by today is tomorrow's", gone.ok && gone.at?.toISOString() === "2026-12-09T17:00:00.000Z", gone);
  const today4 = laterWhen({ date: null, time: "16:00" }, NOW, TZ, "call");
  check("…and one still ahead is today's", today4.ok && today4.at?.toISOString() === "2026-12-09T00:00:00.000Z", today4);
  const noTime = laterWhen({ date: "2026-12-09", time: null }, NOW, TZ, "call");
  check("a day with no time is asked for its time, in words", !noTime.ok && noTime.say === "At what time should the desk call?", noTime);
  const night = laterWhen({ date: "2026-12-09", time: "21:00" }, NOW, TZ, "call");
  check("a call outside 8 AM–8 PM is refused with the hours", !night.ok && /between 8 AM and 8 PM/.test(night.say), night);
  const earlyText = laterWhen({ date: "2026-12-09", time: "06:30" }, NOW, TZ, "message");
  check("…a message is not held to the desk's hours (texting's own quiet hours hold a text, lib/sms)", earlyText.ok && earlyText.at !== null, earlyText);
  const far = laterWhen({ date: "2026-12-18", time: "10:00" }, NOW, TZ, "call");
  check(`a call more than ${CALL_LATER_MAX_DAYS} days out is refused`, !far.ok && /up to a week ahead/.test(far.say), far);
  const farText = laterWhen({ date: "2026-12-18", time: "10:00" }, NOW, TZ, "message");
  check("…a message may go further out (30 days)", farText.ok && farText.at !== null, farText);
  const tooFar = laterWhen({ date: "2027-01-20", time: "10:00" }, NOW, TZ, "message");
  check("…but not past 30", !tooFar.ok && /30 days/.test(tooFar.say), tooFar);
  const past = laterWhen({ date: "2026-12-07", time: "10:00" }, NOW, TZ, "call");
  check("a day gone by is said to have passed", !past.ok && /has already passed/.test(past.say), past);
  const soon = laterWhen({ date: "2026-12-08", time: "12:01" }, NOW, TZ, "call");
  check("a minute from now is now (nothing to set)", soon.ok && soon.at === null, soon);
  const junk = laterWhen({ date: "12/9", time: "10:00" }, NOW, TZ, "call");
  check("a day it cannot read is said so", !junk.ok && junk.say === "I couldn't read that day.", junk);
}

// ── a time, said ──
{
  check("today / tomorrow / a weekday", whenSaid(new Date("2026-12-09T00:00:00Z"), NOW, TZ) === "today at 4:00 PM" && whenSaid(new Date("2026-12-09T18:00:00Z"), NOW, TZ) === "tomorrow at 10:00 AM" && /^Thu, Dec 10 at 10:00 AM$/.test(whenSaid(new Date("2026-12-10T18:00:00Z"), NOW, TZ)), [whenSaid(new Date("2026-12-09T00:00:00Z"), NOW, TZ), whenSaid(new Date("2026-12-10T18:00:00Z"), NOW, TZ)]);
  const at = new Date("2026-12-09T18:00:00Z");
  const call = laterSetWords("desk_call", { name: "Dana Lee", ask: "x" }, at, NOW, TZ);
  check("a call set for later: who, when, that the result comes here, and how to call it off", call === `Set — the AI desk calls Dana Lee tomorrow at 10:00 AM. I'll tell you here how it went. Say "cancel the call to Dana" to call it off.`, call);
  const msg = laterSetWords("send_message", { name: "Mike Stone", channel: "email" }, at, NOW, TZ);
  check("a message set for later: which kind, who, when, how to call it off", msg === `Set — the email goes to Mike Stone tomorrow at 10:00 AM. Say "cancel the message to Mike" to call it off.`, msg);
  check("the read-back of a call set for later names the time where it said \"now\"", callReadback({ name: "Dana Lee", what: "lead", phone: "(206) 555-0142", ask: "We're on for Friday.", when: "tomorrow at 10:00 AM" }).startsWith("Have the AI desk call Dana Lee (lead) at (206) 555-0142 tomorrow at 10:00 AM — to:"));
  check("…and a call for now still says now", callReadback({ name: "Dana Lee", what: "lead", phone: "(206) 555-0142", ask: "" }).includes(" now — about the request they sent"));
  check("the time is read off a stored change only when it was set", laterAtOf({ at: "2026-12-09T18:00:00.000Z" }) === "2026-12-09T18:00:00.000Z" && laterAtOf({ at: null }) === null && laterAtOf({}) === null && laterAtOf(null) === null);
  check("only a call and a message can be set for later", LATER_TOOLS.length === 2 && LATER_TOOLS.includes("desk_call") && LATER_TOOLS.includes("send_message"));
}

// ── the card of a change set for later ──
{
  const at = (secAgo: number) => new Date(NOW.getTime() - secAgo * 1000).toISOString();
  const readback = `Have the AI desk call Dana Lee (lead) at (206) 555-0142 tomorrow at 10:00 AM — to: "We're on for Friday.". It says it is an AI assistant on a recorded line.`;
  const setWords = `Set — the AI desk calls Dana Lee tomorrow at 10:00 AM. I'll tell you here how it went. Say "cancel the call to Dana" to call it off.`;
  const action = (status: FeedAction["status"], result: string | null, dueAt?: string): FeedAction => ({ id: "a-later", tool: "desk_call", status, readback, result, createdAt: at(60), facts: [], progress: null, link: null, ...(dueAt ? { dueAt } : {}) });
  const msg = (id: string, direction: "IN" | "OUT", body: string, secAgo: number, a: FeedAction | null = null): FeedMessage => ({ id, direction, body, createdAt: at(secAgo), action: a });
  const feedOf = (messages: FeedMessage[]): AssistantFeed => ({ messages, awaiting: null, waiting: [], at: NOW.getTime(), usage: { used: 0, limit: null }, lang: "en-US" as AssistantFeed["lang"] });
  const set = action("QUEUED", setWords, "2026-12-09T18:00:00.000Z");
  check("a change approved for its own time is \"set\"; one approved to go now is not", isSetForLater(set) && !isSetForLater(action("QUEUED", null)) && !isSetForLater(action("DONE", "x", "2026-12-09T18:00:00.000Z")));
  const card = boardFrom({ feed: feedOf([msg("m1", "IN", "have the desk call Dana tomorrow at 10", 60), msg("m2", "OUT", `${readback} Say yes to do it.`, 58, set), msg("m3", "IN", "yes", 50), msg("m4", "OUT", setWords, 48, set)]), now: NOW }).tasks[0];
  check("on the board it is Set — not \"Going out soon\", not \"Calling\" — and says when", card.state === "done" && card.chip === "Set" && card.text === setWords, { state: card.state, chip: card.chip, text: card.text });
  const going = "The AI desk is calling Dana Lee now. I'll tell you here how it went.";
  const ran = action("DONE", going, "2026-12-09T18:00:00.000Z");
  const asked = [msg("m1", "IN", "have the desk call Dana tomorrow at 10", 60), msg("m2", "OUT", `${readback} Say yes to do it.`, 58, ran), msg("m3", "IN", "yes", 50), msg("m4", "OUT", setWords, 48, ran)];
  // (the minute job places it and writes the call's own "calling now" on the same card: lib/assistant/runner)
  const placed = boardFrom({ feed: feedOf([...asked, msg("m5", "OUT", going, 5, ran)]), now: NOW }).tasks[0];
  check("once it is placed at its time, the card says Calling until the news comes", placed.chip === CALLING_CHIP && placed.text === going, { chip: placed.chip, text: placed.text });
  const noLine = boardFrom({ feed: feedOf(asked), now: NOW }).tasks[0];
  check("…and the \"Set\" line is never taken for the call's news", noLine.chip === CALLING_CHIP && noLine.text === going, { chip: noLine.chip, text: noLine.text });
  check("the minute job writes what a change set for later said on that change's own card", /const card = r\.proposed\?\.id \?\? \(r\.instant \|\| setForLater \? actionId : null\);/.test(src("src/lib/assistant/runner.ts")));
}

// ── who on the team ──
{
  const crm = src("src/lib/assistant/crm.ts");
  check("\"me\" is the one asking; a name is every word of it in a teammate's name; several are asked which; none lists the team", /\^\(\?:me\|myself\|i\|mine\|my self\)\$/.test(crm) && /words\.every\(\(x\) => n\.includes\(` \$\{x\}`\)\)/.test(crm) && /Which one\?/.test(crm) && /The team:/.test(crm));
  const assign = noComments(src("src/lib/leads/assign.ts"));
  check("a lead goes only to someone who works leads — not the crew, not an estimator", /!isWorkerRole\(role\) && !isEstimatorRole\(role\)/.test(assign));
  check("…a sales rep only takes one for themselves, and only one they may touch", /isSalesRole\(who\.role\)[\s\S]{0,120}if \(!self\)/.test(assign) && /salesCanTouchLead\(lead, who\.userId\)/.test(assign));
  check("…a Lead Center lead not accepted yet is refused", /contactsLocked\(lead\)/.test(assign));
  check("…it becomes theirs (assigned and claimed), and a new one leaves the shared pool", /assignedToId: toUserId, claimedById: toUserId/.test(assign) && /fresh \? \{ status: LeadStatus\.CLAIMED \}/.test(assign));
  check("…and the person it was given to is told by text and email, through their own settings — never the one who gave it", /textOffice\(who\.organizationId, "lead-assigned"[\s\S]{0,140}alsoUserIds: \[toUserId\], excludeUserIds: \[who\.userId\]/.test(assign) && /sendToUserByPref\(toUserId, "lead-assigned"/.test(assign));
  const status = noComments(src("src/lib/leads/status.ts"));
  const action = noComments(src("src/actions/leads.ts"));
  check("the Leads page and the Operator move a lead the one way (lib/leads/status)", /setLeadStatusAs\(\{ organizationId, userId: user\.id, role \}, id, status\)/.test(action) && /markLeadContacted/.test(status) && !/markLeadContacted/.test(action));
}

// ── the desk's switches ──
{
  const ds = src("src/lib/assistant/deskSettings.ts");
  check("the switches are the setup page's own: paused, who answers first, calling new leads, call backs", /paused: !p\.on/.test(ds) && /mode: p\.on \? "ANSWER" : "FORWARD"/.test(ds) && /callBacks: \{ on: p\.on \}/.test(ds) && /cleanLeadCalls\(\{ on: p\.on, afterMinutes: p\.minutes, hours: s\.leadCalls\.hours \}\)/.test(ds));
  check("…calling new leads is turned on only when the desk can dial — asked before the read-back and again on the yes", (ds.match(/leadCallReadiness\(/g) ?? []).length >= 2);
  check("…and the trail says it was by voice", /— by voice`/.test(ds));
  check("only owners and managers change them", roleAllows("OWNER", "desk.settings") && roleAllows("MANAGER", "desk.settings") && !roleAllows("SALES", "desk.settings") && !roleAllows("ESTIMATOR", "desk.settings") && !roleAllows("INSTALLER", "desk.settings") && /need: "desk\.settings"/.test(ds));
  check("\"is the desk on?\" is desk_calls' answer: its switches in one line", /desk: deskSetupWords\(setup\)/.test(src("src/lib/assistant/deskCalls.ts")));
}

// ── the cards ──
{
  const want: Record<string, { effect: string; kind: string }> = {
    add_note: { effect: "record", kind: "write" },
    lead_owner: { effect: "record", kind: "write" },
    lead_status: { effect: "record", kind: "write" },
    inbox_mark: { effect: "read", kind: "read" },
    smartbook: { effect: "message", kind: "write" },
    desk_switch: { effect: "record", kind: "write" },
    ask_text_ok: { effect: "message", kind: "write" },
  };
  for (const [name, w] of Object.entries(want)) check(`${name}: ${w.kind === "read" ? "done at once (it reaches nobody and is undone the same way)" : "read back, done on a yes"} · ${w.effect} · in the people group`, CATALOG[name]?.effect === w.effect && CATALOG[name]?.kind === w.kind && CATALOG[name]?.group === "people", CATALOG[name]);
  check("calls and messages still need their one yes — none of the new tools goes straight through", !/add_note|lead_owner|lead_status|smartbook|desk_switch|ask_text_ok|desk_call|send_message/.test(noComments(src("src/lib/assistant/direct.ts")).match(/DIRECT_TOOLS[^\n]*/)?.[0] ?? ""));
  check("the people group's line names what it now does", /a note on a lead or a client/.test(GROUP_ABOUT.people) && /give a lead to someone/.test(GROUP_ABOUT.people) && /the AI desk's switches/.test(GROUP_ABOUT.people) && /SmartBook/.test(GROUP_ABOUT.people) && /ask someone's OK to text them/.test(GROUP_ABOUT.people) && /\(now or at a time\)/.test(GROUP_ABOUT.people));
  check("cancelling covers a call or a message set for later", /or a message set for later/.test(GROUP_ABOUT.reminders));
}

// ── the words that bring the people group in ──
{
  for (const said of ["note on Dana: she wants composite", "give Dana's lead to Mike", "I'll take the Lee lead", "mark the Lee lead won", "close Olga's conversation", "mark John's message urgent", "have SmartBook offer Dana times", "pause the AI desk", "turn off call backs", "ask Dana if we can text her", "have the desk call Dana tomorrow at 10"])
    check(`"${said}" → people`, fitGroups(said).includes("people"), fitGroups(said));
  check("…and a plain schedule question does not", !fitGroups("what's on the schedule tomorrow?").includes("people"), fitGroups("what's on the schedule tomorrow?"));
}

// ── the glue ──
{
  const engine = noComments(src("src/lib/assistant/engine.ts"));
  check("a planned time is kept on the waiting change (a write that is neither a build nor a reminder)", /const setFor = !tool\.scheduled && !instant \? \(plan\.runAt \?\? null\) : null;/.test(engine) && /setFor \? \{ executeAfter: setFor \}/.test(engine));
  check("the yes queues it for that time, not now, and says it is set", /executeAfter: own\?\.executeAfter \?\? new Date\(due\.getTime\(\) \+ i \* 1000\)/.test(engine) && /laterSetWords\(own\.tool, payload, own\.executeAfter, now, actor\.timezone\)/.test(engine) && /resultJson: JSON\.stringify\(\{ say, later: true \}\)/.test(engine));
  check("the screens read the time off the change (dueAt)", /dueAt = laterAtOf\(args\)/.test(engine));
  const remind = noComments(src("src/lib/assistant/remind.ts"));
  check("\"what have I set for later\" lists them, and cancel_reminder calls one off — only what has not gone", /tool: \{ in: \[REMIND_TOOL, \.\.\.LATER_TOOLS\] \}, status: "QUEUED"/.test(remind) && (remind.match(/\[REMIND_TOOL, \.\.\.LATER_TOOLS\]/g) ?? []).length === 2 && /laterAtOf\(argsOf\(r\.argsJson\)\)/.test(remind));
  const inbox = noComments(src("src/lib/assistant/inbox.ts"));
  check("a text refused for want of their yes offers the one-tap question", /askable = canEmail && no\.includes\("hasn't agreed"\)/.test(inbox) && /one-tap question asking if you may text them/.test(src("src/lib/assistant/inbox.ts")));
  const page = src("src/app/(portal)/t/[token]/texts-yes.tsx");
  check("the person's page: nothing ticked for them, the button waits for their tick, SmartBook's words", /useState\(false\)/.test(page) && /disabled=\{!ok \|\| pending\}/.test(page) && /Message and data rates may apply\. Reply STOP to opt out\./.test(page));
  const ask = noComments(src("src/lib/sms/askConsent.ts"));
  check("…their yes is kept as SmartBook's email tap is, once, and STOP still wins", /recordTextConsent\(a\.org, a\.phone, \{ source: "email-tap"/.test(ask) && /state: "stopped"/.test(ask) && /if \(!stopped && a\.threadId\)/.test(ask));
  check("the lead page shows the team's notes in its trail", /data-lead-note/.test(src("src/components/v3/lead-detail-blueprint/lead-visits.tsx")) && /kind: "NOTE", actorId: \{ not: null \}/.test(src("src/app/dashboard/leads/[id]/page.tsx")));
}

console.log(bad ? `\n${bad} failed` : "\nall ok");
process.exit(bad ? 1 : 0);
