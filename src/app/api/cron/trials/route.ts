import { NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/cronAuth";
import { runCardlessTrialSweep } from "@/lib/cardlessTrial";
import { runCardTrialReminders } from "@/lib/trialEndingMail";
import { billEndedTries, releaseTrialTools, sendTryReminders, settleWaitingTries } from "@/lib/toolPlans/billing";
import { sweepSignupCardHolds } from "@/lib/signupCardHold";
import { runAdminTrialSweep } from "@/lib/adminTrial";

export const runtime = "nodejs";

// Hourly: the card-less trial's reminder emails (two days out, the last day)
// and the "ended" stamp — lib/cardlessTrial runCardlessTrialSweep. Idempotent:
// each email is sent once per trial, recorded on the trial's own row.
// And a trial that took a card: "two days left", once (lib/trialEndingMail, 2026-10-16).
export async function GET(req: Request) {
  if (!isCronAuthorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Only what a shop came for is billed (owner, 2026-11-21): the tools tried in the free days under the old rule come
  // off a trialing subscription, and off an unpaid first bill (a credit note) — first, so nothing below bills them and
  // the "two days left" letter names the bill as it now is.
  const trialTools = await releaseTrialTools().catch((err) => {
    console.warn("[cron/trials] releasing tried tools failed:", err instanceof Error ? err.message : err);
    return { failed: true };
  });
  const res = await runCardlessTrialSweep();
  const cardTrials = await runCardTrialReminders().catch((err) => {
    console.warn("[cron/trials] card-trial reminders failed:", err instanceof Error ? err.message : err);
    return { scanned: 0, sent: 0, failed: true };
  });
  // The new plans' free tries (lib/toolPlans/billing, 2026-11-10): a paying shop's try that ended and wasn't removed
  // goes on the bill (a try of the free days never does). …and a day before one ends, "free until tomorrow" to the
  // owner, once per try (email + the bell; part 3b).
  const toolReminders = await sendTryReminders().catch((err) => {
    console.warn("[cron/trials] tool try reminders failed:", err instanceof Error ? err.message : err);
    return { failed: true };
  });
  // A try of Text messaging waits for the company's number (owner, 2026-11-22): the approval itself starts its free
  // days; this is the net under it — and a try that waited out its time with no approved number is dropped, unbilled.
  const waitingTries = await settleWaitingTries().catch((err) => {
    console.warn("[cron/trials] waiting tries failed:", err instanceof Error ? err.message : err);
    return { failed: true };
  });
  const toolTries = await billEndedTries().catch((err) => {
    console.warn("[cron/trials] tool tries failed:", err instanceof Error ? err.message : err);
    return { failed: true };
  });
  // The sign-up's $1 card checks (lib/signupCardHold, 2026-11-11): a hold still open ten minutes on is cancelled, and a
  // declined sign-up's subscription that is still standing is ended.
  const cardHolds = await sweepSignupCardHolds().catch((err) => {
    console.warn("[cron/trials] card holds sweep failed:", err instanceof Error ? err.message : err);
    return { failed: true };
  });
  // An admin's trial without a card (lib/adminTrial, 2026-11-20): "two days left", "ends today", and on the date the
  // account goes back to where it was, with the "trial ended" letter. The six-hourly grant sweep runs the same end.
  const adminTrials = await runAdminTrialSweep().catch((err) => {
    console.warn("[cron/trials] admin trials sweep failed:", err instanceof Error ? err.message : err);
    return { failed: true };
  });
  return NextResponse.json({ ok: true, ...res, cardTrials, trialTools, toolReminders, waitingTries, toolTries, cardHolds, adminTrials });
}
