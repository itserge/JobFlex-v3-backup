"use server";
// PAYING A SUB BY CARD THROUGH JOBFLEX — the office's presses (2026-11-20; lib/subPay). Owners and managers, on a plan
// with Subcontractor payments (as every payment). Every answer comes back as words, never a throw: a thrown message
// is hidden in production, and these say what to do next.

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireManager } from "@/lib/orgContext";
import { withFeature } from "@/lib/customPageAccess";
import { requireFeatureOrThrow } from "@/lib/entitlements";
import { getOrgPlanById } from "@/lib/orgPlan";
import { appBaseUrl } from "@/lib/appUrl";
import { checkDeposits, depositsLinkOf, sendDepositsLink, startCardPayment } from "@/lib/subPay/server";

const ID = z.string().min(1).max(64);

type Done = { ok: true; words: string } | { ok: false; error: string };

async function office() {
  const ctx = await withFeature(requireManager(), "subcontractors");
  requireFeatureOrThrow(await getOrgPlanById(ctx.organizationId), "sub_payments");
  return ctx;
}

function said(err: unknown): string {
  return err instanceof Error ? err.message : "That didn't go through.";
}

/** "Pay $X by card": Stripe's card page for the invoice — the browser goes there. `phone`: pressed on the handheld
 *  page, so Stripe sends them back to that one. */
export async function paySubByCard(invoiceId: string, phone = false): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  try {
    const { organizationId, user } = await office();
    return await startCardPayment(organizationId, ID.parse(invoiceId), { userId: user.id, email: user.email ?? null }, await appBaseUrl(), phone === true);
  } catch (err) {
    return { ok: false, error: said(err) };
  }
}

/** "Email them the setup link". */
export async function emailSubDepositsLink(invoiceId: string): Promise<Done & { link?: string }> {
  try {
    const { organizationId, user } = await office();
    const r = await sendDepositsLink(organizationId, ID.parse(invoiceId), user.id, await appBaseUrl());
    revalidatePath("/dashboard/projects", "layout");
    return r.ok ? { ok: true, words: r.words, link: r.link } : { ok: false, error: r.error, link: r.link };
  } catch (err) {
    return { ok: false, error: said(err) };
  }
}

/** "Copy the link": the setup link itself, to text or send another way. */
export async function subDepositsLink(invoiceId: string): Promise<{ ok: true; link: string } | { ok: false; error: string }> {
  try {
    const { organizationId } = await office();
    return { ok: true, link: await depositsLinkOf(organizationId, ID.parse(invoiceId), await appBaseUrl()) };
  } catch (err) {
    return { ok: false, error: said(err) };
  }
}

/** "Check again": the sub's deposits read from Stripe now. */
export async function checkSubDeposits(invoiceId: string): Promise<Done> {
  try {
    const { organizationId } = await office();
    const words = await checkDeposits(organizationId, ID.parse(invoiceId));
    revalidatePath("/dashboard/projects", "layout");
    return { ok: true, words };
  } catch (err) {
    return { ok: false, error: said(err) };
  }
}
