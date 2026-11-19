"use server";
// A MESSAGE TO A SUBCONTRACTOR, FROM JOBFLEX — the actions (2026-11-18; the sending is lib/projectMessage/server).
// The people who run projects (an estimator or a manager), on a plan with subcontractors.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEstimatorOrManager } from "@/lib/orgContext";
import { withFeature } from "@/lib/customPageAccess";
import { rateLimitShared } from "@/lib/rateLimit";
import { contractorChannels, messageContractor, setContractorTexts, type MessageResult } from "@/lib/projectMessage/server";
import { MESSAGE_MAX, type PersonChannels } from "@/lib/projectMessage/shared";

const ID = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/);
const HOUR = 60 * 60 * 1000;

/** What can reach this sub right now — asked when the window opens, so a channel that cannot go says why before
 *  anything is typed. */
export async function subChannels(contractorId: string): Promise<PersonChannels | null> {
  const { organizationId } = await withFeature(requireEstimatorOrManager(), "subcontractors");
  const id = ID.safeParse(contractorId);
  return id.success ? contractorChannels(organizationId, id.data) : null;
}

const messageInput = z.object({
  contractorId: ID,
  projectId: ID.nullable(),
  channel: z.enum(["email", "sms"]),
  subject: z.string().max(MESSAGE_MAX.subject).nullable().optional(),
  body: z.string().trim().min(1).max(MESSAGE_MAX.email),
});

export async function messageSub(raw: unknown): Promise<MessageResult> {
  const { organizationId, user } = await withFeature(requireEstimatorOrManager(), "subcontractors");
  const d = messageInput.safeParse(raw);
  if (!d.success) return { ok: false, error: "Write the message first." };
  // A person's own messages, not a campaign: sixty an hour for a company is far past any real use.
  const limit = await rateLimitShared(`sub-message:${organizationId}`, 60, HOUR);
  if (!limit.ok) return { ok: false, error: "That is a lot of messages at once — wait a few minutes." };
  const r = await messageContractor(organizationId, { id: user.id, name: user.name ?? null, email: user.email ?? null }, { ...d.data, subject: d.data.subject ?? null });
  if (r.ok && d.data.projectId) {
    revalidatePath(`/dashboard/projects/${d.data.projectId}`);
    revalidatePath(`/dashboard/projects/${d.data.projectId}/subs`);
  }
  return r;
}

/** The office records that the sub said yes to texts ("they told me it's OK"), or takes it back. Answers with the
 *  channels as they stand after. */
export async function setSubTexts(raw: unknown): Promise<{ ok: true; channels: PersonChannels | null } | { ok: false; error: string }> {
  const { organizationId, user } = await withFeature(requireEstimatorOrManager(), "subcontractors");
  const d = z.object({ contractorId: ID, yes: z.boolean(), projectId: ID.nullable() }).safeParse(raw);
  if (!d.success) return { ok: false, error: "That didn't go through." };
  const r = await setContractorTexts(organizationId, { id: user.id, name: user.name ?? null, email: user.email ?? null }, d.data.contractorId, d.data.yes, d.data.projectId);
  if (!r.ok) return r;
  return { ok: true, channels: await contractorChannels(organizationId, d.data.contractorId) };
}
