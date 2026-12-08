"use server";
// QUICKBOOKS — the shop's door (2026-11-24, QuickBooks plan part 1): the setup questions' choices, saving the
// answers, and disconnect. Owner or manager; while the Intuit app is on its practice side, JobFlex staff only.
import { db } from "@/lib/db";
import { requireManager } from "@/lib/orgContext";
import { logActivity, TRAIL_KINDS } from "@/lib/activityLog";
import { clearQboConnection, qboConnectionView, qboOpenToUser, qboSetupChoices, saveQboSetup } from "@/lib/quickbooks/connection";
import { qboDayWords, qboStartDateOk, qboTodayIn, type QboChoices, type QboView } from "@/lib/quickbooks/shared";

async function door() {
  const ctx = await requireManager();
  if (!(await qboOpenToUser(ctx.user.id))) throw new Error("QuickBooks is not open to every shop yet.");
  return ctx;
}

export async function readQuickBooksChoices(): Promise<{ ok: true; choices: QboChoices; today: string } | { ok: false; error: string }> {
  try {
    const { organizationId } = await door();
    const org = await db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
    const r = await qboSetupChoices(organizationId);
    return r.ok ? { ...r, today: qboTodayIn(org?.timezone) } : r;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Try again." };
  }
}

export async function saveQuickBooksSetup(input: { itemId: string | null; incomeAccountId: string | null; startDate: string }): Promise<{ ok: true; view: QboView } | { ok: false; error: string }> {
  try {
    const { organizationId, user } = await door();
    const org = await db.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
    const startDate = String(input.startDate ?? "").slice(0, 10);
    if (!qboStartDateOk(startDate, qboTodayIn(org?.timezone))) return { ok: false, error: "Pick a start date within a year of today." };
    const itemId = input.itemId ? String(input.itemId).trim().slice(0, 40) : null;
    const incomeAccountId = input.incomeAccountId ? String(input.incomeAccountId).trim().slice(0, 40) : null;
    if (itemId !== null && !/^\d+$/.test(itemId)) return { ok: false, error: "Pick a product or service." };
    if (incomeAccountId !== null && !/^\d+$/.test(incomeAccountId)) return { ok: false, error: "Pick an income account." };
    const r = await saveQboSetup(organizationId, { itemId, incomeAccountId, startDate }, user.id);
    if (!r.ok) return r;
    await logActivity({
      organizationId,
      actorId: user.id,
      kind: TRAIL_KINDS.SETTINGS,
      summary: `QuickBooks: invoices from ${qboDayWords(r.setup.startDate)} on will go as “${r.setup.itemName}”${r.setup.incomeAccountName ? ` (${r.setup.incomeAccountName})` : ""}`,
      meta: { area: "quickbooks" },
    });
    return { ok: true, view: await qboConnectionView(organizationId, user.id) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Try again." };
  }
}

export async function disconnectQuickBooks(): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { organizationId, user } = await requireManager();
    const conn = await clearQboConnection(organizationId);
    await logActivity({ organizationId, actorId: user.id, kind: TRAIL_KINDS.SETTINGS, summary: `Disconnected QuickBooks${conn?.companyName ? ` (${conn.companyName})` : ""}`, meta: { area: "quickbooks" } });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Try again." };
  }
}
