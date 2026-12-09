import "server-only";
// THE AI DESK'S SWITCHES, BY VOICE (owner, 2026-12-08: "full voice control of AI desk, full control"). The four
// switches on the AI desk's setup, said instead of tapped — through the same saved settings (lib/aiDesk/numbers) and
// with the same rules and trail lines as the setup page's own actions (actions/aiDesk):
//
//   desk          on / paused — paused, calls ring the company phone or take a message, and the desk calls nobody
//   answer_first  on = the desk answers every call; off = the company phone rings first and the desk takes the missed
//   lead_calls    the desk calls a new lead nobody reached in N minutes (5, 10, 15, 30 or 60) — only when it can dial
//   call_backs    the desk calls a caller back itself when they ask for a time; off = it takes a message
//
// Owners and managers only ("desk.settings"), read back and changed on a yes — it changes how every call is answered.
// Its hours and its words (the greeting, what it knows) stay on the setup page: they are read, not said.
import { z } from "zod";
import type { WriteTool } from "@/lib/assistant/tools";
import { readDeskSettings, saveDeskSettings } from "@/lib/aiDesk/numbers";
import { cleanLeadCalls, LEAD_CALL_DELAYS, type DeskSettings } from "@/lib/aiDesk/shared";
import { leadCallReadiness } from "@/lib/aiDesk/leadCalls";
import { leadCallHoursWords } from "@/lib/aiDesk/answerHours";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";

type Which = "desk" | "answer_first" | "lead_calls" | "call_backs";

/** The desk's switches as one line — what desk_calls says when asked "is the desk on". */
export function deskSetupWords(s: Pick<DeskSettings, "paused" | "mode" | "leadCalls" | "callBacks">): string {
  return [
    s.paused ? "paused (calls ring your phone or take a message)" : "on",
    s.mode === "ANSWER" ? "answers every call" : "your phone rings first, the desk takes the missed calls",
    s.leadCalls.on ? `calls new leads nobody reached in ${s.leadCalls.afterMinutes} minutes` : "doesn't call new leads",
    s.callBacks.on ? "calls callers back when they ask" : "takes a message when a caller asks for a call back",
  ].join(" · ");
}

/** Is the switch already where they asked for it. */
function isAlready(s: DeskSettings, which: Which, on: boolean, minutes: number | null): boolean {
  if (which === "desk") return s.paused === !on;
  if (which === "answer_first") return (s.mode === "ANSWER") === on;
  if (which === "call_backs") return s.callBacks.on === on;
  return s.leadCalls.on === on && (!on || minutes === null || s.leadCalls.afterMinutes === minutes);
}

function changeWords(which: Which, on: boolean, minutes: number): { readback: string; done: string; trail: string } {
  switch (which) {
    case "desk":
      return on
        ? { readback: "Turn the AI desk back on — it answers your calls again.", done: "The AI desk is back on.", trail: "Turned the AI desk back on" }
        : { readback: "Pause the AI desk — calls ring your phone or take a message, and the desk calls nobody, until you turn it back on.", done: "The AI desk is paused. Calls ring your phone or take a message until you turn it back on.", trail: "Paused the AI desk" };
    case "answer_first":
      return on
        ? { readback: "Have the AI desk answer every call.", done: "The AI desk answers every call now.", trail: "The AI desk answers every call" }
        : { readback: "Ring your company phone first — the AI desk takes only the calls nobody picks up.", done: "Your phone rings first now. The desk takes the calls nobody picks up.", trail: "Calls ring the company phone first; the AI desk takes what is missed" };
    case "call_backs":
      return on
        ? { readback: "Turn on call backs — when a caller asks to be called back at a time, the desk calls them then (8 AM–8 PM).", done: "Call backs are on.", trail: "The AI desk calls a caller back itself when they ask for a call back" }
        : { readback: "Turn off call backs — the desk promises no time and takes a message for your team.", done: "Call backs are off. The desk takes a message instead.", trail: "The AI desk no longer calls callers back itself — it takes a message for the team" };
    case "lead_calls":
      return on
        ? { readback: `Have the AI desk call every new lead nobody reached within ${minutes} minutes — one call each, inside its calling hours.`, done: `On. A new lead nobody reached in ${minutes} minutes gets one call from the desk.`, trail: `The AI desk calls new leads nobody reached within ${minutes} minutes` }
        : { readback: "Stop the AI desk calling new leads by itself.", done: "The desk no longer calls new leads by itself.", trail: "The AI desk no longer calls new leads by itself" };
  }
}

const args = z.object({
  which: z.enum(["desk", "answer_first", "lead_calls", "call_backs"]).describe("desk = the desk itself (on / paused); answer_first = the desk answers every call (on) or the company phone rings first (off); lead_calls = the desk calls new leads nobody reached; call_backs = the desk calls a caller back when they ask"),
  on: z.boolean().describe("true = turn on (for desk: on, not paused); false = turn off (for desk: pause it)"),
  minutes: z.number().int().nullable().describe("lead_calls only: how long a new lead waits for a person first — 5, 10, 15, 30 or 60 minutes; null = keep as it is"),
});
type Args = z.infer<typeof args>;
const payload = z.object({ which: z.enum(["desk", "answer_first", "lead_calls", "call_backs"]), on: z.boolean(), minutes: z.number().int() });

const deskSwitch: WriteTool<Args, z.infer<typeof payload>> = {
  kind: "write",
  name: "desk_switch",
  need: "desk.settings",
  card: {
    label: "AI desk switch",
    purpose: "Turn the AI desk's own switches on or off by voice: pause it or turn it back on, who answers first, calling new leads, calling callers back.",
    when: "'Pause the AI desk', 'turn the desk back on', 'have the desk answer every call', 'let my phone ring first', 'have the desk call new leads after 10 minutes', 'stop the desk calling new leads', 'turn off call backs': desk_switch(which, on, minutes). Whether it is on now: desk_calls. Its hours and its words are on the AI desk page.",
    // (the desk's switches decide how every call with a lead or a client goes)
    objects: ["lead", "client"],
    effect: "record",
    group: "people",
    version: 1,
    since: "2026-12-09",
    samples: [
      { say: "pause the AI desk", args: { which: "desk", on: false, minutes: null } },
      { say: "have the desk call new leads after 10 minutes", args: { which: "lead_calls", on: true, minutes: 10 } },
    ],
  },
  description:
    "Change one of the AI desk's switches, as its setup page does: desk (on, or paused — paused, calls ring the company phone or take a message and the desk calls nobody); answer_first (on: the desk answers every call; off: the company phone rings first and the desk takes the missed ones); lead_calls (the desk calls a new lead nobody reached within 5, 10, 15, 30 or 60 minutes — only turned on when the desk can dial); call_backs (the desk calls a caller back at the time they ask; off: it takes a message). Read back, changed on a yes. Owners and managers only. Not the desk's hours or its words — those are on the AI desk page.",
  params: args,
  payload,
  async plan({ actor }, a) {
    const s = await readDeskSettings(actor.organizationId);
    const minutes = a.minutes ?? s.leadCalls.afterMinutes;
    if (a.which === "lead_calls" && a.on && !(LEAD_CALL_DELAYS as readonly number[]).includes(minutes)) return { ok: false, say: `The desk can wait ${LEAD_CALL_DELAYS.slice(0, -1).join(", ")} or ${LEAD_CALL_DELAYS[LEAD_CALL_DELAYS.length - 1]} minutes before it calls a new lead. Which?` };
    if (isAlready(s, a.which, a.on, a.which === "lead_calls" ? a.minutes : null)) return { ok: false, say: `Already so — the AI desk ${deskSetupWords(s)}.` };
    if (a.which === "lead_calls" && a.on) {
      const ready = await leadCallReadiness(actor.organizationId);
      if (!ready.ok) return { ok: false, say: `The desk can't call new leads yet: ${ready.why}` };
    }
    const w = changeWords(a.which, a.on, minutes);
    return { ok: true, payload: { which: a.which, on: a.on, minutes }, readback: w.readback };
  },
  async execute({ actor }, p) {
    const org = actor.organizationId;
    const s = await readDeskSettings(org);
    let next: DeskSettings = s;
    if (p.which === "desk") next = { ...s, paused: !p.on };
    else if (p.which === "answer_first") next = { ...s, mode: p.on ? "ANSWER" : "FORWARD" };
    else if (p.which === "call_backs") next = { ...s, callBacks: { on: p.on } };
    else {
      if (p.on) {
        const ready = await leadCallReadiness(org);
        if (!ready.ok) throw new Error(`The desk can't call new leads yet: ${ready.why}`);
      }
      next = { ...s, leadCalls: cleanLeadCalls({ on: p.on, afterMinutes: p.minutes, hours: s.leadCalls.hours }) };
    }
    await saveDeskSettings(org, next);
    const w = changeWords(p.which, p.on, p.minutes);
    const hours = p.which === "lead_calls" && p.on ? leadCallHoursWords(next.leadCalls.hours) : null;
    await logActivity({ organizationId: org, actorId: actor.userId, kind: TRAIL_KINDS.SETTINGS, summary: `${w.trail}${hours ? ` (${hours.hours}, ${hours.days})` : ""} — by voice` });
    return { say: `${w.done}${hours ? ` It calls ${hours.hours}, ${hours.days}.` : ""}` };
  },
};

export const DESK_SETTINGS_TOOLS = [deskSwitch] as const;
