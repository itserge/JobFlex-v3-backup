"use server";
// THE PROJECT'S BUILDING PLANS — the writes (2026-11-18; the rules are lib/projectPlans). Projects are estimators'
// and managers', on a plan with the project tools — the same guard as the project's other files
// (actions/projectClient, whose setProjectFileVisible and removeProjectFile a plan uses as it is: a plan IS a
// project file).

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEstimatorOrManager } from "@/lib/orgContext";
import { withFeature } from "@/lib/customPageAccess";
import { plansOf, recordPlan, type PlanRow } from "@/lib/projectPlans/server";
import { forgetPlan } from "@/lib/projectPlans/askServer";
import { removeFile } from "@/lib/projectClient/server";
import { db } from "@/lib/db";

function touched(projectId: string) {
  revalidatePath(`/dashboard/projects/${projectId}`);
  revalidatePath(`/mobile-project-detail-v2/${projectId}`);
}

const planInput = z.object({
  projectId: z.string().min(1).max(60),
  name: z.string().trim().min(1).max(200),
  url: z.string().min(1).max(2000),
  contentType: z.string().max(80).nullable(),
  bytes: z.number().finite().nonnegative().nullable(),
});

/** A plan that landed in the store becomes one of the project's files. Answers with the project's plans, newest
 *  first, so the card shows it at once. */
export async function addProjectPlan(raw: unknown): Promise<{ ok: true; id: string; plans: PlanRow[] } | { ok: false; error: string }> {
  const { organizationId, user } = await withFeature(requireEstimatorOrManager(), "project-tools");
  const input = planInput.safeParse(raw);
  if (!input.success) return { ok: false, error: "That file could not be recorded — try the upload again." };
  try {
    const row = await recordPlan(organizationId, input.data.projectId, input.data, user.id);
    touched(input.data.projectId);
    return { ok: true, id: row.id, plans: await plansOf(organizationId, input.data.projectId) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "That file could not be recorded." };
  }
}

/** The project's plans again — after one is removed, or shown to the client. */
export async function loadProjectPlans(projectId: string): Promise<PlanRow[]> {
  const { organizationId } = await withFeature(requireEstimatorOrManager(), "project-tools");
  return plansOf(organizationId, z.string().min(1).max(60).parse(projectId));
}

/** A plan off the project: the file, its row, and what "Ask the plan" kept for it (its index, its lists). Plans
 *  only — the project's other files are the Client's page card's (actions/projectClient removeProjectFile). */
export async function removeProjectPlan(fileId: string): Promise<PlanRow[]> {
  const { organizationId } = await withFeature(requireEstimatorOrManager(), "project-tools");
  const id = z.string().min(1).max(60).parse(fileId);
  const f = await db.projectFile.findFirst({ where: { id, organizationId, kind: "PLAN" }, select: { id: true } });
  if (!f) throw new Error("That plan is not on the project any more.");
  const r = await removeFile(organizationId, f.id);
  await forgetPlan(f.id);
  touched(r.projectId);
  return plansOf(organizationId, r.projectId);
}
