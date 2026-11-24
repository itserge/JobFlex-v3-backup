"use server";

// BUSINESS ADVISOR · THE EVIDENCE LIBRARY'S BUTTONS (2026-11-24, stage 8; Admin → Business Advisor → Evidence
// library). Add the researched candidates, add or correct a source, check its link, confirm it by hand, approve it,
// retire it. Each asks requirePlatformAdmin first and each is written to the Advisor's log. No model is asked
// anything, no company's record is touched, nothing is billed or sent.

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { logServerError } from "@/lib/server-events";
import { logAdvisorChange } from "@/lib/advisor/access";
import type { Source } from "@/lib/advisor/evidence";
import { approveSource, checkSource, confirmByHand, loadCandidates, retireSource, saveSource } from "@/lib/advisor/evidenceServer";
import { ADVISOR_ADMIN_HREF } from "@/lib/advisor/gate";

export type SourceResult = { ok: true; source: Source } | { ok: false; error: string };
export type LoadResult = { ok: true; added: number } | { ok: false; error: string };

const EVIDENCE_HREF = `${ADVISOR_ADMIN_HREF}/evidence`;
const GONE = "That source is not in the library.";

async function admin(): Promise<{ ok: true; by: string } | { ok: false; error: string }> {
  try {
    const a = await requirePlatformAdmin();
    return { ok: true, by: a.name?.trim() || a.email || "A platform admin" };
  } catch {
    return { ok: false, error: "Platform admins only. Sign in to the admin console again." };
  }
}

const refresh = () => {
  try {
    revalidatePath(EVIDENCE_HREF);
  } catch {
    /* outside a request: nothing to refresh */
  }
};
const fail = (err: unknown, what: string): { ok: false; error: string } => {
  logServerError(`advisor-evidence:${what}`, err, { kind: "action" });
  return { ok: false, error: `Could not ${what}. Try again.` };
};
const idOf = (v: unknown): string | null => (typeof v === "string" && v.length > 0 && v.length < 60 ? v : null);

/** Adds the researched candidates that are not in the library yet, as proposals. */
export async function loadAdvisorCandidates(): Promise<LoadResult> {
  const a = await admin();
  if (!a.ok) return a;
  try {
    const added = await loadCandidates(a.by);
    if (added) await logAdvisorChange(a.by, `Added ${added} researched ${added === 1 ? "source" : "sources"} to the evidence library as proposals`);
    refresh();
    return { ok: true, added };
  } catch (err) {
    return fail(err, "add the candidates");
  }
}

/** Adds a source (no id) or corrects one. A changed link or quotation goes back to Proposed, unchecked. */
export async function saveAdvisorSource(input: Record<string, unknown>, id: string | null): Promise<SourceResult> {
  const a = await admin();
  if (!a.ok) return a;
  try {
    const res = await saveSource(input, idOf(id), a.by);
    if (!res.ok) return res;
    await logAdvisorChange(a.by, `${id ? "Corrected" : "Added"} the source “${res.source.key}”`);
    refresh();
    return res;
  } catch (err) {
    return fail(err, "save the source");
  }
}

/** Fetches the source's page and looks for its quotation there. */
export async function checkAdvisorSource(id: string): Promise<SourceResult> {
  const a = await admin();
  if (!a.ok) return a;
  const sid = idOf(id);
  if (!sid) return { ok: false, error: GONE };
  try {
    const source = await checkSource(sid, a.by);
    if (!source) return { ok: false, error: GONE };
    refresh();
    return { ok: true, source };
  } catch (err) {
    return fail(err, "check the link");
  }
}

/** "I opened the link and the quotation is there." */
export async function confirmAdvisorSourceByHand(id: string): Promise<SourceResult> {
  const a = await admin();
  if (!a.ok) return a;
  const sid = idOf(id);
  if (!sid) return { ok: false, error: GONE };
  try {
    const source = await confirmByHand(sid, a.by);
    if (!source) return { ok: false, error: GONE };
    await logAdvisorChange(a.by, `Confirmed by hand that the quotation of “${source.key}” is on its page`);
    refresh();
    return { ok: true, source };
  } catch (err) {
    return fail(err, "keep the confirmation");
  }
}

/** Makes a source citable. Only one whose quotation was found on its page. */
export async function approveAdvisorSource(id: string): Promise<SourceResult> {
  const a = await admin();
  if (!a.ok) return a;
  const sid = idOf(id);
  if (!sid) return { ok: false, error: GONE };
  try {
    const res = await approveSource(sid, a.by);
    if (!res.ok) return res;
    await logAdvisorChange(a.by, `Approved the source “${res.source.key}”`);
    refresh();
    return res;
  } catch (err) {
    return fail(err, "approve the source");
  }
}

/** Takes a source out of use. It is kept, dated. */
export async function retireAdvisorSource(id: string): Promise<SourceResult> {
  const a = await admin();
  if (!a.ok) return a;
  const sid = idOf(id);
  if (!sid) return { ok: false, error: GONE };
  try {
    const source = await retireSource(sid);
    if (!source) return { ok: false, error: GONE };
    await logAdvisorChange(a.by, `Retired the source “${source.key}”`);
    refresh();
    return { ok: true, source };
  } catch (err) {
    return fail(err, "retire the source");
  }
}
