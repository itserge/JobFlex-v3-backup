import "server-only";
// THE AI DESK, BY VOICE (owner, 2026-12-08: "teach AI operator when you say to him use AI desk and call this and this
// lead or person … so that it would do it, because right now he cannot do it").
//
//   desk_call    "have the desk call Dana and tell her we're an hour late", "use the AI desk to call the lead John":
//                ONE call to ONE person the company has on file — a lead (lib/aiDesk/leadCalls) or a client
//                (lib/aiDesk/clientCalls) — from the desk's own number, with what to say or ask in the team's words.
//                Read back (who, the number, the words) and placed on a yes, like every message that leaves JobFlex:
//                a name the note-taker bent would otherwise ring a real person's phone. How the call went comes back
//                to the one who asked, on the same card (lib/aiDesk/askedCall).
//   desk_calls   "what calls did the desk make today", "did the desk reach John", "can the desk call right now":
//                the desk's own rows (the Phone page's), newest first, with whether it could dial this minute and
//                the minutes left.
//
// Everything that decides whether a call may be placed is the desk's own (the plan, the number, the minutes, 8 AM–8 PM
// company time, STOP, "don't call me", three calls a day) — asked BEFORE the read-back, so nobody says yes to a call
// that cannot go. Never a number that is nobody's record, and never a list: one person, one reason, one yes.
import { z } from "zod";
import { db } from "@/lib/db";
import type { ReadTool, WriteTool } from "@/lib/assistant/tools";
import { contactNamed } from "@/lib/assistant/contact";
import { clockWords, dayOf, dayRange, dayWords } from "@/lib/assistant/shared";
import { toE164 } from "@/lib/phone";
import { prettyPhone } from "@/lib/aiDesk/shared";
import { callLead, leadCallBlocker, leadCallReadiness } from "@/lib/aiDesk/leadCalls";
import { callClient, clientCallBlocker } from "@/lib/aiDesk/clientCalls";
import { ASK_MAX, callReadback, cleanAsk } from "@/lib/aiDesk/askedCallShared";
import { deskBalanceFor } from "@/lib/aiDesk/minutes";

const ID = z.string().min(1).max(64);

const callArgs = z.object({
  name: z.string().min(1).max(120).describe("the person's name as said"),
  who: z.enum(["client", "lead"]).nullable().describe("what they said the person is; null when they didn't say — both are searched"),
  id: ID.nullable().describe("the client's or the lead's id when a look-up in this conversation gave it; null otherwise"),
  ask: z.string().max(ASK_MAX).nullable().describe("what the desk should tell or ask them, in the team's words, one or two plain sentences; null only for a lead called about their own request"),
});
type CallArgs = z.infer<typeof callArgs>;
const callPayload = z.object({ what: z.enum(["client", "lead"]), id: ID, name: z.string(), ask: z.string() });

const deskCall: WriteTool<CallArgs, z.infer<typeof callPayload>> = {
  kind: "write",
  name: "desk_call",
  need: "clients.write",
  card: {
    label: "AI desk call",
    purpose: "Have the AI desk phone one lead or client on file, from the company's desk number, and say or ask what the team wants — read back first, placed on a yes, and the result told to whoever asked.",
    when: "'Have the desk call Dana and tell her we're running an hour late', 'use the AI desk to call the lead John', 'call Mike and ask if Thursday at 2 still works', 'call him' about a lead or client just talked about: desk_call(name, who, id, ask). Put what to say or ask in `ask`, in their words — never a price or a date they didn't give. A lead may be called with no ask (the desk then calls about the request they sent, to set a visit); a client needs one. It can't ring a number that is not a lead's or a client's — add them first.",
    objects: ["client", "lead"],
    effect: "message",
    group: "people",
    version: 1,
    since: "2026-12-08",
    samples: [
      { say: "have the AI desk call Dana Lee and tell her we're running an hour late", args: { name: "Dana Lee", who: null, id: null, ask: "We're running about an hour late today." } },
      { say: "use the AI desk to call the lead John", args: { name: "John", who: "lead", id: null, ask: null } },
    ],
  },
  description:
    "Place ONE phone call by the company's AI desk to ONE person on file — a lead or a client — from the desk's own number. The desk says it is an AI assistant on a recorded line, makes sure it has the right person, says or asks what `ask` holds, writes down what they answer, and can put them through to the office. Read back first (who, the number, the words); it dials only on a yes. The result — reached, a message taken, a voicemail left, no answer — is told to the person who asked, here. It refuses, with the reason, when the desk is not set up, is out of minutes, it is outside 8 AM–8 PM company time, the person has no US/Canadian number on file, texted STOP, or asked not to be called.",
  params: callArgs,
  payload: callPayload,
  async plan({ actor, now }, a) {
    const got = await contactNamed(actor, { name: a.name, who: a.who, id: a.id }, { prefer: "open-lead" });
    if (!got.ok) return got;
    const c = got.c;
    const ask = cleanAsk(a.ask);
    if (c.what === "client" && !ask) return { ok: false, say: `What should the desk tell or ask ${c.name}? A call to a client needs a reason — say it and the desk will call.` };
    const blocked = c.what === "lead" ? await leadCallBlocker(actor.organizationId, c.id, actor.timezone, now) : await clientCallBlocker(actor.organizationId, c.id, actor.timezone, now);
    if (blocked) return { ok: false, say: `The AI desk can't call ${c.name} right now: ${blocked}${c.email ? ` I can email them instead — want me to?` : ""}` };
    const phone = toE164(c.phone ?? "");
    return { ok: true, payload: { what: c.what, id: c.id, name: c.name, ask }, readback: callReadback({ name: c.name, what: c.what, phone: phone ? prettyPhone(phone) : (c.phone ?? ""), ask }) };
  },
  async execute({ actor, actionId, now }, p) {
    const op = { userId: actor.userId, actionId: actionId ?? null };
    const r =
      p.what === "lead"
        ? await callLead(actor.organizationId, p.id, { by: actor.userId, auto: false, now, ask: p.ask || null, op })
        : await callClient(actor.organizationId, p.id, { by: actor.userId, ask: p.ask, now, op });
    // A call that was not placed is a change that FAILED (thrown: the card then says so) — never "Completed".
    if (!r.ok) throw new Error(`The AI desk didn't call ${p.name}: ${r.error}`);
    return { say: `The AI desk is calling ${p.name} now. I'll tell you here how it went.`, result: { calling: p.name, callSid: r.call.sid } };
  },
};

const secondsWords = (s: number | null) => (!s ? "" : s < 60 ? `${s} sec` : `${Math.floor(s / 60)} min${s % 60 >= 30 && s < 600 ? " 30" : ""}`);

const deskCalls: ReadTool<{ which: "recent" | "today" | "placed" | "answered"; name: string | null }> = {
  kind: "read",
  name: "desk_calls",
  need: "clients.read",
  card: {
    label: "AI desk calls",
    purpose: "The AI desk's phone calls — the ones it placed and the ones it answered — with how each went, whether it can dial right now, and the minutes left.",
    when: "'What calls did the desk make today', 'did the desk reach John', 'any calls while I was out', 'can the desk call right now', 'how many desk minutes are left': desk_calls(which, name). Say how each call went from its own line; never invent what was said on a call.",
    objects: ["lead", "client"],
    effect: "read",
    group: "people",
    version: 1,
    since: "2026-12-08",
    samples: [
      { say: "what calls did the AI desk make today?", args: { which: "today", name: null } },
      { say: "did the desk reach John?", args: { which: "recent", name: "John" } },
    ],
  },
  description:
    "The AI desk's calls, newest first: when, whether the desk placed it or answered it, who with, how long, and the call's own one-line summary (booked a visit, took a message, voicemail, no answer). which = recent (the last calls of any day), today, placed (calls the desk made), answered (calls it picked up). With a name: only that person's calls. Also: whether the desk could place a call this minute (and what is missing if not) and the minutes left this month.",
  params: z.object({
    which: z.enum(["recent", "today", "placed", "answered"]).describe("recent = the last calls; today = today's; placed = calls the desk made; answered = calls it picked up"),
    name: z.string().max(120).nullable().describe("one person's name to see only their calls; null for all"),
  }),
  async run({ actor, now }, args) {
    const org = actor.organizationId;
    const tz = actor.timezone;
    const today = dayRange(dayOf(now, tz), tz);
    const [ready, balance, rows] = await Promise.all([
      leadCallReadiness(org).catch(() => ({ ok: false as const, why: "The AI desk couldn't be read just now." })),
      deskBalanceFor(org).catch(() => null),
      db.aiPhoneCall.findMany({
        where: {
          organizationId: org,
          ...(args.which === "placed" ? { direction: "OUTBOUND" } : args.which === "answered" ? { direction: "INBOUND" } : {}),
          ...(args.which === "today" && today ? { startedAt: { gte: today.from } } : {}),
        },
        orderBy: { startedAt: "desc" },
        take: args.name ? 80 : 12,
        select: { direction: true, fromNumber: true, toNumber: true, status: true, durationSeconds: true, summary: true, startedAt: true, lead: { select: { name: true } } },
      }),
    ]);
    // A call's row knows its lead; a call with a CLIENT is known by the number alone — so the clients are looked up
    // by it, in ONE query for the whole list (a list read aloud says "the desk called Olga Petrova", never ten
    // digits). Clients' numbers are kept as typed, so they are matched on the last four digits and then exactly.
    const otherOf = (r: (typeof rows)[number]) => (r.direction === "OUTBOUND" ? r.toNumber : r.fromNumber);
    const tails = [...new Set(rows.filter((r) => !r.lead).map((r) => toE164(otherOf(r))?.slice(-4)).filter((t): t is string => !!t))].slice(0, 20);
    const clients = new Map<string, string>();
    if (tails.length) {
      const known = await db.client.findMany({ where: { organizationId: org, deletedAt: null, OR: tails.map((t) => ({ phone: { contains: t } })) }, select: { name: true, phone: true }, take: 200 }).catch(() => []);
      for (const c of known) {
        const e = toE164(c.phone ?? "");
        if (e && !clients.has(e)) clients.set(e, c.name);
      }
    }
    const nameOf = (r: (typeof rows)[number]) => r.lead?.name ?? clients.get(toE164(otherOf(r)) ?? "") ?? null;
    const wanted = args.name?.trim().toLowerCase() ?? "";
    const mine = wanted ? rows.filter((r) => (nameOf(r) ?? "").toLowerCase().includes(wanted) || (r.summary ?? "").toLowerCase().includes(wanted)).slice(0, 8) : rows;
    const line = (r: (typeof rows)[number]) => {
      const out = r.direction === "OUTBOUND";
      const other = otherOf(r);
      const who = nameOf(r) ?? (other.startsWith("+") ? prettyPhone(other) : other);
      const how = r.status === "IN_PROGRESS" ? "on the line now" : r.status === "FAILED" ? "didn't connect" : secondsWords(r.durationSeconds);
      // (a summary is one sentence; a call nobody could summarize holds its transcript's opening — one line of it)
      const sum = (r.summary ?? "").replace(/\s+/g, " ").trim().slice(0, 220);
      return `${dayWords(r.startedAt, tz)}, ${clockWords(r.startedAt, tz)} · ${out ? "the desk called" : "call from"} ${who}${how ? ` · ${how}` : ""}${sum ? ` · ${sum}` : ""}`;
    };
    const todays = today ? rows.filter((r) => r.startedAt >= today.from) : [];
    return {
      canCallNow: ready.ok ? "yes" : `no — ${ready.why}`,
      minutesLeft: balance ? Math.floor(balance.remainingSeconds / 60) : null,
      ...(wanted ? {} : { today: { calls: todays.length, placed: todays.filter((r) => r.direction === "OUTBOUND").length, answered: todays.filter((r) => r.direction === "INBOUND").length } }),
      count: mine.length,
      calls: mine.map(line),
      ...(wanted && !mine.length ? { note: `No desk call with ${args.name} on record.` } : {}),
      page: "/dashboard/phone",
    };
  },
};

export const DESK_CALL_TOOLS = [deskCalls, deskCall] as const;
