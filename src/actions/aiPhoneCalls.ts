"use server";
import { revalidatePath } from "next/cache";
import { requireSalesOrManager } from "@/lib/orgContext";
import { db } from "@/lib/db";
import { enforcePlanLimit } from "@/lib/limitsEngine";
import { logActivity } from "@/lib/activityLog";
import { requirePage } from "@/lib/customPageAccess";

// The Twilio-webhook internals (startInboundCall / attachRecording /
// attachTranscript / summarizeAndMaybeCreateLead) used to live here as "use
// server" exports — i.e. unauthenticated POST endpoints that took a
// caller-supplied organizationId and could inject leads into any tenant. They
// now live in src/lib/aiPhoneCalls.ts (a plain server module, not invokable as
// actions) and are called only from the signature-verified Twilio routes.
// This file keeps the one genuinely session-guarded action below.

export async function createLeadFromCall(callId: string) {
  const { organizationId, user } = await requireSalesOrManager();
  await requirePage(organizationId, "phone");
  const call = await db.aiPhoneCall.findUnique({ where: { id: callId } });
  if (!call || call.organizationId !== organizationId) throw new Error("Not found");
  if (call.leadId) return { leadId: call.leadId };

  // Manual staff action — gated. The webhook's automatic lead capture
  // (src/lib/aiPhoneCalls.ts) stays allow-but-count.
  await enforcePlanLimit(organizationId, "leads");

  const lead = await db.lead.create({
    data: {
      organizationId,
      name: call.fromNumber,
      phone: call.fromNumber,
      description: call.transcript?.slice(0, 1000) ?? null,
      source: "phone",
    },
  });
  await db.aiPhoneCall.update({
    where: { id: callId },
    data: { leadId: lead.id },
  });
  revalidatePath("/dashboard/phone");
  await logActivity({
    organizationId,
    actorId: user.id,
    kind: "CREATED",
    summary: `Created a lead from the phone call with ${call.fromNumber}`,
    leadId: lead.id,
    meta: { callId, source: "phone" },
  });
  return { leadId: lead.id };
}

/**
 * "Mark done" on a call's result card (2026-11-25, lib/aiDesk/callSteps): the team's next step on a call the AI desk
 * took — call them back, set a time — is done. The card says so and the reminders stop. It is the one way to tell
 * JobFlex about a call made from a phone of one's own. Returns the words the card's tag now shows.
 */
export async function markCallStepDone(callId: string): Promise<{ words: string }> {
  const { organizationId, user } = await requireSalesOrManager();
  await requirePage(organizationId, "phone");
  const { markStepDone } = await import("@/lib/aiDesk/callSteps");
  const r = await markStepDone(organizationId, String(callId ?? "").slice(0, 60), { id: user.id, name: user.name ?? null });
  if (!r.ok) throw new Error(r.error);
  revalidatePath("/dashboard/phone");
  return { words: r.words };
}

/**
 * "Mark as a test call" / "Not a test call" on the Calls page (2026-11-26, lib/aiDesk/callsReport). A test call is
 * tagged in the log and left out of Reports — and nothing else: its lead, its Inbox entry and the team's reminders
 * stay, so the whole chain can be tried from one's own phone (the owner's choice). A mark by hand wins over the
 * automatic one (a call from a team number).
 */
export async function markCallTest(callId: string, test: boolean): Promise<{ on: boolean; by: "hand" | "team" | null }> {
  const { organizationId } = await requireSalesOrManager();
  await requirePage(organizationId, "phone");
  const { setCallTest } = await import("@/lib/aiDesk/callsReportServer");
  const r = await setCallTest(organizationId, String(callId ?? "").slice(0, 60), test === true);
  if (!r) throw new Error("That call was not found.");
  revalidatePath("/dashboard/phone");
  revalidatePath("/dashboard/reports");
  return r;
}
