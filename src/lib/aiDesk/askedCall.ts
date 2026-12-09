import "server-only";
// A CALL THE TEAM ASKED THE DESK TO MAKE — telling the person who asked how it went (askedCallShared has the why).
// One line in their AI Operator, on the card of the change that placed the call (the board reads a line that names a
// change onto that change's card — lib/assistant/board). Every word is the code's and the call's own summary: nothing
// is asked of a model here. A failure to tell never costs the call anything.
import { db } from "@/lib/db";
import { callNewsWords, type AskedCallEnd, type AskedCallResult, type CallAsker } from "./askedCallShared";

/** What they asked the desk to pass on during this call — the message's own line on the lead's or the client's trail
 *  (leadCalls leadCallMessage · clientCalls clientCallMessage), which the call's summary later writes over. */
async function messageSaid(organizationId: string, on: { leadId?: string | null; clientId?: string | null }): Promise<string | null> {
  if (!on.leadId && !on.clientId) return null;
  const row = await db.activityEvent
    .findFirst({
      where: { organizationId, kind: "CALL", ...(on.leadId ? { leadId: on.leadId } : { clientId: on.clientId }), summary: { contains: "took a message from" }, createdAt: { gte: new Date(Date.now() - 30 * 60_000) } },
      orderBy: { createdAt: "desc" },
      select: { summary: true },
    })
    .catch(() => null);
  const at = row?.summary.indexOf(": ") ?? -1;
  return row && at > 0 ? row.summary.slice(at + 2).trim() || null : null;
}

export async function tellAsker(
  organizationId: string,
  op: CallAsker | null | undefined,
  input: { name: string; end: AskedCallEnd; result: AskedCallResult; callSid: string | null; error?: string | null; on?: { leadId?: string | null; clientId?: string | null } },
): Promise<void> {
  if (!op?.userId) return;
  try {
    const row = input.callSid && input.end === "done" ? await db.aiPhoneCall.findUnique({ where: { callSid: input.callSid }, select: { summary: true } }).catch(() => null) : null;
    const said = input.end === "done" && input.result === "message" && input.on ? await messageSaid(organizationId, input.on) : null;
    const body = callNewsWords({ name: input.name, end: input.end, result: input.result, summary: row?.summary ?? null, error: input.error ?? null, said });
    await db.assistantMessage.create({ data: { organizationId, userId: op.userId, channel: "app", direction: "OUT", body: body.slice(0, 4000), ...(op.actionId ? { actionId: op.actionId } : {}) } });
  } catch (err) {
    console.warn("[askedCall] the person who asked was not told:", err instanceof Error ? err.message : err);
  }
}
