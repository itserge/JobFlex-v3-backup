// Plain server module (NOT "use server") for the Twilio-webhook side of the AI
// phone system. These take a caller-supplied organizationId / callSid and write
// leads + call records, so they must NEVER be exposed as invokable server
// actions — the only legitimate caller is a Twilio webhook route that has first
// verified the X-Twilio-Signature. The session-guarded action createLeadFromCall
// stays in src/actions/aiPhoneCalls.ts.
import { db } from "@/lib/db";
import { getOpenAI, isOpenAIEnabled, samplingOptions, resolveOpenAIModel } from "@/lib/sdk/openai";

export async function startInboundCall(
  callSid: string,
  from: string,
  to: string,
  organizationId: string,
) {
  const existing = await db.aiPhoneCall.findUnique({ where: { callSid } });
  if (existing) return existing;
  return db.aiPhoneCall.create({
    data: {
      organizationId,
      direction: "INBOUND",
      fromNumber: from,
      toNumber: to,
      status: "IN_PROGRESS",
      callSid,
    },
  });
}

export async function attachRecording(callSid: string, url: string, durationSeconds: number) {
  const call = await db.aiPhoneCall.findUnique({ where: { callSid } });
  if (!call) return null;
  return db.aiPhoneCall.update({
    where: { callSid },
    data: {
      recordingUrl: url,
      durationSeconds,
      status: "COMPLETED",
      endedAt: new Date(),
    },
  });
}

/** `lead: false` — the call is already on a lead, or booked a visit, or took a message: its transcript makes none.
 *  `promised` — the desk told the caller they would be called and wrote nothing down (lib/aiDesk/callBackShared
 *  promisedCallBack): a lead is made whatever the summary thinks of the call, because someone is waiting on one.
 *  `wanted` — the caller asked about a visit and none was booked (2026-11-25, lib/aiDesk/callResult wantedNote, the
 *  line the lead opens with): a lead is made either way too — they were ready to book. */
export async function attachTranscript(callSid: string, transcript: string, opts: { lead?: boolean; promised?: boolean; wanted?: string | null } = {}) {
  const call = await db.aiPhoneCall.findUnique({ where: { callSid } });
  if (!call) return null;
  const updated = await db.aiPhoneCall.update({
    where: { callSid },
    data: { transcript },
  });
  // Kick off summarization in-line (best-effort). The live desk (lib/aiDesk) passes
  // lead:false when it already booked a visit or took a message for this call.
  try {
    await summarizeAndMaybeCreateLead(updated.id, opts.lead !== false, opts.promised === true, opts.wanted || null);
  } catch (err) {
    console.warn("[attachTranscript] summarize failed:", err);
  }
  return updated;
}

type CallSummary = {
  summary?: string;
  shouldCreateLead?: boolean;
  leadData?: {
    name?: string;
    email?: string;
    phone?: string;
    projectType?: string;
    description?: string;
  };
};

/** One sentence about the call and, when it reads as a job, the lead's details — null when the model is off or fails. */
async function summarize(transcript: string): Promise<CallSummary | null> {
  if (!isOpenAIEnabled()) return null;
  try {
    // The model this process can actually call, asked once per process and
    // remembered (lib/sdk/openai). OPENAI_MODEL's import-time snapshot answers
    // with whatever string the environment holds, and a string is not an
    // entitlement: a model the key's project has no access to fails every call
    // with 403 model_not_found. Resolved here instead, so one check covers the
    // process and the fallback is a working model rather than a dead one.
    const model = await resolveOpenAIModel();
    const client = getOpenAI();
    const completion = await client.chat.completions.create({
      model,
      ...(await samplingOptions(0.2)),
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            'You summarize contractor phone-call transcripts. Return JSON: {summary: string (one sentence), shouldCreateLead: boolean, leadData: {name?: string, email?: string, phone?: string, projectType?: string, description?: string}}. shouldCreateLead = true when the caller describes a project and provides enough context to contact them back.',
        },
        { role: "user", content: transcript.slice(0, 4000) },
      ],
    });
    return JSON.parse(completion.choices[0]?.message?.content ?? "{}") as CallSummary;
  } catch (err) {
    console.warn("[summarize] failed:", err);
    return null;
  }
}

async function summarizeAndMaybeCreateLead(callId: string, mayCreateLead = true, promised = false, wanted: string | null = null) {
  const call = await db.aiPhoneCall.findUnique({ where: { id: callId } });
  if (!call || !call.transcript) return;
  const parsed = await summarize(call.transcript);
  // No model, or no answer from it: the first 140 characters, as before.
  const summary = parsed ? (parsed.summary ?? null) : call.transcript.slice(0, 140) + (call.transcript.length > 140 ? "…" : "");
  await db.aiPhoneCall.update({ where: { id: callId }, data: { summary } });
  if (!mayCreateLead || call.leadId) return;
  const asJob = !!parsed?.shouldCreateLead && !!parsed.leadData;
  // The desk promised a call and nothing was written down (2026-11-23), or the caller asked about a visit and none
  // was booked (2026-11-25): the lead is made either way.
  if (!asJob && !promised && !wanted) return;
  const d = parsed?.leadData ?? {};
  const waiting = [wanted ?? "", promised ? "The AI desk told this caller they would be called back, and no message was written down. Please call them." : ""].filter(Boolean).join("\n");
  // Quota: intentionally ALLOW-BUT-COUNT — automatic lead capture from a
  // completed call is never blocked (the call itself was already gated at
  // the voice webhook); the Lead row still counts toward "leads" usage.
  const lead = await db.lead.create({
    data: {
      organizationId: call.organizationId,
      name: d.name ?? call.fromNumber,
      email: d.email ?? null,
      phone: d.phone ?? call.fromNumber,
      projectType: d.projectType ?? null,
      description: [waiting, d.description ?? (promised || wanted ? parsed?.summary : null)].filter(Boolean).join("\n") || null,
      source: "phone",
      aiCategory: d.projectType ?? null,
    },
  });
  await db.aiPhoneCall.update({
    where: { id: callId },
    data: { leadId: lead.id },
  });
  await db.activityEvent.create({
    data: {
      organizationId: call.organizationId,
      leadId: lead.id,
      kind: "CALL",
      summary: wanted ? `Lead made from a call that asked the AI desk about a visit (${call.fromNumber}) — none was booked` : promised && !asJob ? `Lead made from a call the AI desk promised a call back on (${call.fromNumber}) — nothing was written down` : `Auto-created lead from inbound call ${call.fromNumber}`,
    },
  });
  // The office is told, as for any new lead (2026-11-23) — until then such a lead only appeared in the list.
  await import("@/lib/notify").then((m) => m.notifyLeadCreated(lead.id)).catch((err) => console.warn("[summarize] lead notice failed:", err instanceof Error ? err.message : err));
}
