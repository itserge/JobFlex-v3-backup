"use server";

// BUSINESS ADVISOR · THE TEST ROUND'S ONE BUTTON (2026-11-24, stage 13 part 2; Admin → Business Advisor → Test round
// & QA report). The founder's verdict on one test. Platform admins only; it writes only the round's own row and
// asks no AI, sends nothing and touches no company's records.

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/orgContext";
import { logServerError } from "@/lib/server-events";
import { ADVISOR_ADMIN_HREF } from "@/lib/advisor/gate";
import { markTest, type Round, type RoundStatus } from "@/lib/advisor/round";
import { readRound, writeRound } from "@/lib/advisor/roundServer";

export type RoundSaveResult = { ok: true; round: Round } | { ok: false; error: string };

/** Keeps the verdict on one test: passed, failed, not tried yet, or not for this round. */
export async function markAdvisorRoundTest(id: string, status: RoundStatus, note: string): Promise<RoundSaveResult> {
  let by: string;
  try {
    const a = await requirePlatformAdmin();
    by = a.name?.trim() || a.email || "A platform admin";
  } catch {
    return { ok: false, error: "Platform admins only. Sign in to the admin console again." };
  }
  try {
    const next = markTest(await readRound(), String(id), status, typeof note === "string" ? note : "", by, new Date());
    if (!next) return { ok: false, error: "That test cannot be marked that way." };
    await writeRound(next);
    try {
      revalidatePath(`${ADVISOR_ADMIN_HREF}/round`);
    } catch {
      /* outside a request: nothing to refresh */
    }
    return { ok: true, round: next };
  } catch (err) {
    logServerError("advisor:round", err, { kind: "action" });
    return { ok: false, error: "That did not save. Try again." };
  }
}
