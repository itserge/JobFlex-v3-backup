import "server-only";
// REMINDERS TO YOURSELF (2026-11-05, the AI Operator's batch 1): "remind me at
// 3 to call the inspector". Nothing leaves JobFlex but a line to the person,
// so there is no yes to wait for: the reminder is a queued action with its own
// time (engine callTool, a `scheduled` tool), run by the minute job
// (lib/assistant/runner) when it is due — the line lands in the conversation,
// and in a text when the ask came by text (the runner's) or the person's phone
// is linked (sent here).
import { z } from "zod";
import { db } from "@/lib/db";
import type { ReadTool, WriteTool } from "@/lib/assistant/tools";
import { clockWords, dayWords, wallInstant } from "@/lib/assistant/shared";
import { linkOf } from "@/lib/assistant/phone";
import { sendAssistantText } from "@/lib/assistant/sms";
import { LATER_TOOLS, laterAtOf } from "@/lib/assistant/later";

export const REMIND_TOOL = "remind_me";
const ID = z.string().min(1).max(64);
const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const TIME = z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/, "HH:MM");
const MAX_AHEAD_MS = 90 * 86_400_000;

export function reminderWhen(at: Date, tz: string): string {
  return `${dayWords(at, tz)} at ${clockWords(at, tz)}`;
}

const remindMe: WriteTool<{ what: string; date: string; time: string }, { what: string; at: string }> = {
  kind: "write",
  name: REMIND_TOOL,
  need: "reminders",
  scheduled: true,
  card: {
    "label": "Reminder",
    "purpose": "A reminder to the person themselves, at a time — texted to their linked phone and shown in the Operator.",
    "when": "'Remind me tomorrow at 9 to call the inspector': remind_me, for the person themselves (a client's payment is payment_reminder). It needs no yes.",
    "objects": [
      "reminder"
    ],
    "effect": "record",
    "group": "reminders",
    "version": 1,
    "since": "2026-11-05",
    "samples": [
      {
        "say": "remind me tomorrow at 9 to call the inspector",
        "args": {
          "what": "call the inspector",
          "date": "2026-11-07",
          "time": "09:00"
        }
      }
    ]
  },
  description:
    "Set a reminder for the person themselves (never for a client or the crew): what, and when on the company's clock. Use for: remind me at 3 to call John, remind me tomorrow morning about the permit. A client's payment is payment_reminder.",
  params: z.object({ what: z.string().min(2).max(300).describe("what to remind them of, in their words"), date: DAY, time: TIME }),
  payload: z.object({ what: z.string(), at: z.string() }),
  async plan({ actor, now }, a) {
    const tz = actor.timezone;
    const at = wallInstant(a.date, a.time, tz);
    if (!at) return { ok: false, say: "I couldn't read that date or time." };
    if (at.getTime() <= now.getTime() + 30_000) return { ok: false, say: `${reminderWhen(at, tz)} has passed. When should I remind you?` };
    if (at.getTime() > now.getTime() + MAX_AHEAD_MS) return { ok: false, say: "I can set reminders up to 90 days out." };
    const what = a.what.trim();
    return { ok: true, payload: { what, at: at.toISOString() }, readback: `OK — I'll remind you ${reminderWhen(at, tz)}: ${what}.`, runAt: at };
  },
  async execute({ actor }, p) {
    const line = `Reminder: ${p.what}`;
    // A text to the linked phone when the ask came in the app or by voice; a text asked by text is the runner's.
    if (actor.channel !== "sms") {
      const link = await linkOf(actor.organizationId, actor.userId).catch(() => null);
      if (link?.active) await sendAssistantText(link.phone, line, "jobflex-assistant-reminder").catch(() => false);
    }
    return { say: line };
  },
};

const reminders: ReadTool<Record<string, never>> = {
  kind: "read",
  name: "reminders",
  need: "reminders",
  card: {
    "label": "Reminders",
    "purpose": "The person's own reminders still to come, and the calls and messages they set for a later time.",
    "when": "'What reminders do I have', 'what have I set for later', 'is the call to Dana still on': reminders; and before cancel_reminder, for the id.",
    "objects": [
      "reminder"
    ],
    "effect": "read",
    "group": "lookups",
    "version": 1,
    "since": "2026-11-05",
    "samples": [
      {
        "say": "what reminders do I have?",
        "args": {}
      }
    ]
  },
  description: "The person's own reminders still to come, with ids — and `later`: the AI desk calls and the texts or emails they set for a later time and approved (lib/assistant/later), with ids. Use for: what reminders do I have, what have I set for later; before cancel_reminder.",
  params: z.object({}).strict() as unknown as z.ZodType<Record<string, never>>,
  async run({ actor }) {
    const rows = await db.assistantAction.findMany({
      where: { organizationId: actor.organizationId, userId: actor.userId, tool: { in: [REMIND_TOOL, ...LATER_TOOLS] }, status: "QUEUED" },
      orderBy: { executeAfter: "asc" },
      take: 30,
      select: { id: true, tool: true, argsJson: true, executeAfter: true },
    });
    const argsOf = (json: string): Record<string, unknown> => {
      try {
        const v: unknown = JSON.parse(json);
        return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
      } catch {
        return {};
      }
    };
    const when = (r: (typeof rows)[number]) => (r.executeAfter ? reminderWhen(r.executeAfter, actor.timezone) : null);
    return {
      reminders: rows.filter((r) => r.tool === REMIND_TOOL).map((r) => ({ id: r.id, what: String(argsOf(r.argsJson).what ?? ""), when: when(r) })),
      // Only what was set for a time: a change approved to go now is in the queue for a moment too.
      later: rows
        .filter((r) => r.tool !== REMIND_TOOL && laterAtOf(argsOf(r.argsJson)))
        .map((r) => {
          const p = argsOf(r.argsJson);
          const name = String(p.name ?? "");
          const what = r.tool === "desk_call" ? `AI desk call to ${name}${p.ask ? ` — "${String(p.ask)}"` : ""}` : `${p.channel === "email" ? "Email" : "Text"} to ${name}: "${String(p.message ?? "").slice(0, 160)}"`;
          return { id: r.id, what, when: when(r) };
        }),
    };
  },
};

/** Calling off one's own reminder reaches nobody and is undone by setting it again, so it is a read-shaped tool: no
 *  read-back, no yes — the one write a read tool makes. */
const cancelReminder: ReadTool<{ reminderId: string }> = {
  kind: "read",
  name: "cancel_reminder",
  need: "reminders",
  card: {
    "label": "Cancel a reminder",
    "purpose": "Call off one of the person's own reminders, or a call or a message they set for a later time.",
    "when": "'Cancel the reminder about the inspector', 'cancel the call to Dana', 'don't send that text to Mike tomorrow': reminders first for its id, then cancel_reminder. Nothing to confirm — nothing has gone yet.",
    "objects": [
      "reminder"
    ],
    "effect": "read",
    "group": "reminders",
    "version": 1,
    "since": "2026-11-05",
    "samples": [
      {
        "say": "cancel my reminder about the inspector",
        "args": {
          "reminderId": "rem_1"
        }
      }
    ]
  },
  description: "Call off one of the person's own reminders, or an AI desk call or a text or email they set for a later time (the id from reminders, its `reminders` or its `later`). Nothing to confirm: nothing has gone yet.",
  params: z.object({ reminderId: ID }),
  async run({ actor }, a) {
    const r = await db.assistantAction.updateMany({
      where: { id: a.reminderId, organizationId: actor.organizationId, userId: actor.userId, tool: { in: [REMIND_TOOL, ...LATER_TOOLS] }, status: "QUEUED" },
      data: { status: "CANCELED" },
    });
    return r.count ? { cancelled: true, reminderId: a.reminderId } : { error: "That isn't set anymore — it already went, or it was called off." };
  },
};

export const REMIND_TOOLS = [remindMe, reminders, cancelReminder];
