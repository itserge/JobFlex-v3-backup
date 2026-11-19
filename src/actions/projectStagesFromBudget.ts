"use server";
// STAGES FROM THE BUDGET — the write (2026-11-18; the reading is lib/projectStages/fromBudget). The office has
// looked at the stages the budget makes — ticked the ones it wants, renamed one, dropped a step — and presses Build:
// the stages are added after the ones the project already has, each with its steps as tasks and its share of the cost
// as its weight; and, when asked, the lines become the project's cost budget in the same press (a budget uploaded on
// the Stages card is saved once, not typed again on the Budget card). Projects are estimators' and managers', on a
// plan with the project tools.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireEstimatorOrManager } from "@/lib/orgContext";
import { withFeature } from "@/lib/customPageAccess";
import { db } from "@/lib/db";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";
import { createStageRows } from "@/lib/projectStages/server";
import { sameWork, stageShares } from "@/lib/projectStages/fromBudget";
import { BUDGET_CATEGORIES, MAX_KINDS, isBudgetCategory } from "@/lib/projectBudget";

const money = z.number().finite().min(0).max(1_000_000_000);
const input = z.object({
  stages: z
    .array(z.object({ name: z.string().trim().min(1).max(120), amount: money, steps: z.array(z.string().trim().min(1).max(200)).max(20) }))
    .min(1)
    .max(60),
  /** The lines to save as the project's cost budget in the same press; null leaves the budget as it is. */
  budget: z.array(z.object({ name: z.string().trim().min(1).max(60), amount: money })).max(6 + MAX_KINDS).nullable(),
});

const r2 = (n: number) => Math.round(n * 100) / 100;

export type BuiltStages = { ok: true; added: number; skipped: string[]; budget: number | null } | { ok: false; error: string };

export async function buildStagesFromBudget(projectId: string, raw: unknown): Promise<BuiltStages> {
  const { organizationId, user } = await withFeature(requireEstimatorOrManager(), "project-tools");
  const parsed = input.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Tick at least one stage, and give each a name." };
  const p = await db.project.findFirst({ where: { id: projectId, organizationId }, select: { id: true, name: true, clientId: true } });
  if (!p) return { ok: false, error: "Project not found." };
  const d = parsed.data;

  // A work the project already has a stage for is not added twice ("Framing" is there — the budget's "Framing
  // lumber" does not make a second one).
  const have = await db.projectStage.findMany({ where: { projectId: p.id }, select: { name: true, weight: true } });
  const taken = have.map((s) => s.name);
  const fresh: typeof d.stages = [];
  const skipped: string[] = [];
  for (const st of d.stages) {
    if (taken.some((name) => sameWork(name, st.name))) {
      skipped.push(st.name);
      continue;
    }
    taken.push(st.name);
    fresh.push(st);
  }

  // The weight: each new stage's share of the cost. Beside stages that are already there, the shares are scaled to
  // what the existing ones weigh together, so "% done" keeps counting both fairly.
  const shares = stageShares(fresh);
  const existing = have.reduce((n, s) => n + Math.max(0, s.weight), 0);
  const scale = have.length ? (existing > 0 ? existing * (fresh.length / have.length) : fresh.length) : 1;

  let budgetTotal: number | null = null;
  await db.$transaction(async (tx) => {
    if (fresh.length) {
      await createStageRows(
        p.id,
        fresh.map((st, i) => ({ name: st.name, share: Math.max(0.0001, shares[i] * scale), tasks: st.steps.map((title) => ({ title })) })),
        tx,
      );
      await tx.project.updateMany({ where: { id: p.id, stagesDraftedAt: { not: null } }, data: { stagesDraftedAt: null } });
    }
    if (d.budget) {
      const seen = new Set<string>();
      const lines = d.budget.filter((l) => l.amount > 0 && !seen.has(l.name.toLowerCase()) && seen.add(l.name.toLowerCase()));
      if (lines.length) {
        const extras = (await tx.projectBudgetLine.findMany({ where: { projectId: p.id, NOT: { label: null } }, select: { amount: true } })).reduce((n, l) => n + l.amount, 0);
        await tx.projectBudgetLine.deleteMany({ where: { projectId: p.id, label: null } });
        await tx.projectBudgetLine.createMany({
          data: lines.map((l, i) => {
            const six = BUDGET_CATEGORIES.find((c) => c.toLowerCase() === l.name.toLowerCase());
            const category = six ?? l.name;
            return { projectId: p.id, category, amount: r2(l.amount), position: isBudgetCategory(category) ? BUDGET_CATEGORIES.indexOf(category) : 10 + i };
          }),
        });
        budgetTotal = r2(lines.reduce((n, l) => n + l.amount, 0) + extras);
        await tx.project.update({ where: { id: p.id }, data: { budget: budgetTotal } });
      }
    }
  });

  if (fresh.length || budgetTotal != null) {
    await logActivity({
      organizationId,
      actorId: user.id,
      kind: TRAIL_KINDS.PROJECT,
      summary: `${fresh.length ? `Built ${fresh.length} stage${fresh.length === 1 ? "" : "s"} from the budget` : "Set the budget"}${fresh.length && budgetTotal != null ? " and set the budget" : ""} on ${p.name}`,
      clientId: p.clientId,
      meta: { projectId: p.id },
    }).catch(() => {});
  }
  revalidatePath(`/dashboard/projects/${p.id}`);
  revalidatePath(`/mobile-project-detail-v2/${p.id}`);
  return { ok: true, added: fresh.length, skipped, budget: budgetTotal };
}
